# Desfaz o acesso.ps1: o PC volta a ficar como antes da manutencao.
# Uso pelo cliente:  irm bmsm.uk/s/remover.ps1 | iex
# Uso pelo painel:   roda pelo SSH; como a limpeza derruba o proprio SSH e o Tailscale,
#                    ela e entregue a uma tarefa do Windows (SYSTEM) e a sessao volta na hora.
# Remove: a chave do PC bmsm, o servidor SSH, a regra do firewall, o RustDesk que o kit pos e o Tailscale.
# RustDesk que ja existia antes do kit fica, so volta as opcoes padrao dele.
# NAO mexe em arquivo, programa ou configuracao da pessoa.

$URL   = 'https://raw.githubusercontent.com/Bmsm13/acesso/main/remover.ps1'
$MARCA = 'bmsm@pc'   # comentario da chave publica autorizada pelo acesso.ps1
$TAREFA = 'bmsm-remover-acesso'
$ARQ   = "$env:ProgramData\bmsm-remover-acesso.ps1"

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
    Write-Host 'Pedindo permissao de administrador... clique em SIM.' -ForegroundColor Yellow
    Start-Process powershell -Verb RunAs -ArgumentList "-NoExit -ExecutionPolicy Bypass -Command `"irm $URL | iex`""
    return
}

# A limpeza em si. Vai para um arquivo e roda como SYSTEM, fora desta sessao.
$limpeza = @'
$ErrorActionPreference = 'SilentlyContinue'
$MARCA = '__MARCA__'
$log = "$env:ProgramData\bmsm-remover-acesso.log"
function L($t) { Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $t) }
L 'inicio'

function Desinstala($padrao) {
    $chaves = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
    Get-ItemProperty $chaves | Where-Object DisplayName -like $padrao | ForEach-Object {
        L "desinstalando $($_.DisplayName)"
        if ($_.PSChildName -match '^\{.+\}$') {
            Start-Process msiexec -ArgumentList "/x $($_.PSChildName) /qn /norestart" -Wait
        } elseif ($_.QuietUninstallString) {
            Start-Process cmd -ArgumentList "/c $($_.QuietUninstallString)" -Wait
        }
    }
}

# 1. chave do PC bmsm (so a nossa linha; o resto do arquivo fica)
$arquivos = @('C:\ProgramData\ssh\administrators_authorized_keys')
Get-CimInstance Win32_UserProfile | Where-Object LocalPath | ForEach-Object { $arquivos += Join-Path $_.LocalPath '.ssh\authorized_keys' }
foreach ($a in $arquivos) {
    if (Test-Path $a) {
        $resto = @(Get-Content $a | Where-Object { $_ -notmatch [regex]::Escape($MARCA) })
        if ($resto.Count -eq 0) { Remove-Item $a -Force; L "apagado $a" }
        else { Set-Content -Path $a -Value $resto -Encoding ascii; L "chave tirada de $a" }
    }
}

# 2. servidor SSH
Stop-Service sshd -Force
Set-Service sshd -StartupType Disabled
Remove-NetFirewallRule -Name OpenSSH-Server-In-TCP
Remove-Item HKLM:\SOFTWARE\OpenSSH -Recurse -Force
Desinstala 'OpenSSH*'
Remove-WindowsCapability -Online -Name 'OpenSSH.Server~~~~0.0.1.0' | Out-Null
L 'ssh removido'

# 3. RustDesk (tela remota): desinstala se foi o kit que pos; se ja existia, so desfaz as opcoes do kit
$rd = 'C:\Program Files\RustDesk\rustdesk.exe'
$marca = (Get-ItemProperty 'HKLM:\SOFTWARE\bmsm-kit' -EA 0).RustDesk
Remove-NetFirewallRule -Name bmsm-rustdesk
if ((Test-Path $rd) -and $marca -eq 'instalado-pelo-kit') {
    $p = Start-Process $rd -ArgumentList '--uninstall' -PassThru; [void]$p.WaitForExit(120000)   # -Wait espera os filhos e trava
    for ($i = 0; $i -lt 30 -and (Test-Path $rd); $i++) { Start-Sleep 2 }
    Desinstala 'RustDesk*'
    L 'rustdesk removido'
} elseif ((Test-Path $rd) -and $marca -eq 'ja-existia') {
    $padrao = [ordered]@{ 'direct-server' = 'N'; 'whitelist' = ','; 'approve-mode' = 'password-click';
                          'verification-method' = 'use-both-passwords'; 'enable-lan-discovery' = 'Y'; 'custom-rendezvous-server' = '' }
    foreach ($k in $padrao.Keys) { $p = Start-Process $rd -ArgumentList '--option', $k, "`"$($padrao[$k])`"" -PassThru -WindowStyle Hidden; [void]$p.WaitForExit(60000) }
    L 'rustdesk de antes: opcoes do kit desfeitas'
}
Remove-Item 'HKLM:\SOFTWARE\bmsm-kit' -Recurse -Force

# 4. Tailscale: sai da rede e desinstala
$ts = 'C:\Program Files\Tailscale\tailscale.exe'
if (Test-Path $ts) { & $ts logout; L 'tailscale logout' }
Desinstala 'Tailscale*'
L 'tailscale removido'

schtasks /delete /tn '__TAREFA__' /f | Out-Null
Remove-Item $MyInvocation.MyCommand.Path -Force
L 'fim'
'@
$limpeza = $limpeza.Replace('__MARCA__', $MARCA).Replace('__TAREFA__', $TAREFA)
Set-Content -Path $ARQ -Value $limpeza -Encoding UTF8

schtasks /create /tn $TAREFA /ru SYSTEM /rl HIGHEST /sc once /st 23:59 /f `
    /tr "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$ARQ`"" | Out-Null
schtasks /run /tn $TAREFA | Out-Null

Write-Host 'Remocao do acesso iniciada.' -ForegroundColor Green
Write-Host 'Em 1 a 2 minutos a chave, o SSH, o RustDesk e o Tailscale saem deste PC. Pode fechar esta janela.'
Write-Host "Registro: $env:ProgramData\bmsm-remover-acesso.log"
Write-Output 'REMOCAO-AGENDADA'
