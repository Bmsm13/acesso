# Acesso remoto para manutencao (SSH + Tailscale)
# Uso: abrir o PowerShell e colar:
#   irm bmsm.uk/s/acesso.ps1 | iex
# O que faz: instala o servidor SSH, autoriza a chave PUBLICA do PC bmsm,
# instala o Tailscale e mostra o link de login para aprovar.

$ErrorActionPreference = 'Stop'
$TESTE = $env:ACESSO_TESTE -eq '1'   # usado so pelo teste automatico no GitHub: pula Tailscale e aviso
$URL   = 'https://raw.githubusercontent.com/Bmsm13/acesso/main/acesso.ps1'
$CHAVE = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBUavSCfRU3ctZ8Dzk0mVE/JccplZnOJz8s3+UGEnkHg bmsm@pc'

# --- precisa de administrador: se nao for, abre outra janela como admin ---
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
    Write-Host 'Pedindo permissao de administrador... clique em SIM.' -ForegroundColor Yellow
    Start-Process powershell -Verb RunAs -ArgumentList "-NoExit -ExecutionPolicy Bypass -Command `"irm $URL | iex`""
    return
}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'   # barra de progresso deixa o download 10x mais lento

function Passo($t) { Write-Host ''; Write-Host "===== $t =====" -ForegroundColor Cyan }
function Falha($t) { Write-Host "ERRO: $t" -ForegroundColor Red; Write-Host 'Tire um print desta janela e mande.'; throw $t }

# ---------------------------------------------------------------- 1
Passo '1/4  Instalando o servidor SSH'
if (Get-Service sshd -ErrorAction SilentlyContinue) {
    Write-Host 'SSH ja instalado.'
} else {
    # 1o: instalador direto da Microsoft no GitHub (rapido, ~5 MB)
    try {
        Write-Host 'Baixando o instalador do SSH (GitHub da Microsoft)...'
        $a = (Invoke-RestMethod https://api.github.com/repos/PowerShell/Win32-OpenSSH/releases/latest).assets |
             Where-Object name -like 'OpenSSH-Win64-*.msi' | Select-Object -First 1
        $msi = "$env:TEMP\openssh.msi"
        Invoke-WebRequest $a.browser_download_url -OutFile $msi -UseBasicParsing
        Write-Host 'Instalando...'
        Start-Process msiexec -ArgumentList "/i `"$msi`" /qn" -Wait
    } catch { Write-Host "Instalador direto falhou: $_" -ForegroundColor Yellow }
    # 2o: winget
    if (-not (Get-Service sshd -ErrorAction SilentlyContinue) -and (Get-Command winget -ErrorAction SilentlyContinue)) {
        Write-Host 'Tentando pelo winget...'
        winget install --id Microsoft.OpenSSH.Preview -e --silent --accept-source-agreements --accept-package-agreements
    }
    # 3o (ultimo recurso, lento): Windows Update
    if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) {
        Write-Host 'Tentando pelo Windows Update (pode demorar)...'
        try { Add-WindowsCapability -Online -Name 'OpenSSH.Server~~~~0.0.1.0' | Out-Null } catch {}
    }
}
if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) { Falha 'o SSH nao instalou.' }
Set-Service sshd -StartupType Automatic
Start-Service sshd
if (-not (Get-NetFirewallRule -Name OpenSSH-Server-In-TCP -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -Name OpenSSH-Server-In-TCP -DisplayName 'OpenSSH Server' -Direction Inbound -Protocol TCP -LocalPort 22 -Action Allow | Out-Null
}
New-Item -Path HKLM:\SOFTWARE\OpenSSH -Force | Out-Null
New-ItemProperty -Path HKLM:\SOFTWARE\OpenSSH -Name DefaultShell -Value 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -PropertyType String -Force | Out-Null
Write-Host 'SSH ligado.' -ForegroundColor Green

# ---------------------------------------------------------------- 2
Passo '2/4  Autorizando a chave do PC bmsm'
# Usuario que esta usando o PC (pode ser diferente do admin que aprovou o UAC)
$logado = (Get-CimInstance Win32_ComputerSystem).UserName      # DOMINIO\usuario
if (-not $logado) { $logado = (whoami) }
$nomeLogado = $logado.Split('\')[-1]
$ehAdmin = $null
try {
    $sidAdmins = 'S-1-5-32-544'
    $ehAdmin = [bool](Get-LocalGroupMember -SID $sidAdmins -ErrorAction Stop | Where-Object { $_.Name.Split('\')[-1] -eq $nomeLogado })
} catch {}

# a) administradores: arquivo unico
$ak = 'C:\ProgramData\ssh\administrators_authorized_keys'
New-Item -ItemType Directory -Path (Split-Path $ak) -Force | Out-Null
Set-Content -Path $ak -Value $CHAVE -Encoding ascii
# SIDs em vez de nomes: funciona em Windows portugues ou ingles
icacls $ak /inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F' | Out-Null

# b) usuario comum: ~\.ssh\authorized_keys do usuario logado
try {
    $sid = (New-Object Security.Principal.NTAccount($logado)).Translate([Security.Principal.SecurityIdentifier]).Value
    $perfil = (Get-CimInstance Win32_UserProfile | Where-Object SID -eq $sid).LocalPath
    if ($perfil) {
        $dir = Join-Path $perfil '.ssh'; $uk = Join-Path $dir 'authorized_keys'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        $atual = if (Test-Path $uk) { Get-Content $uk } else { @() }
        if ($atual -notcontains $CHAVE) { Add-Content -Path $uk -Value $CHAVE -Encoding ascii }
        icacls $uk /inheritance:r /grant "*${sid}:F" /grant '*S-1-5-18:F' /grant '*S-1-5-32-544:F' | Out-Null
    }
} catch { Write-Host "Aviso: nao gravei a chave no perfil do usuario: $_" -ForegroundColor Yellow }
Write-Host "Chave autorizada para $logado (administrador: $ehAdmin)." -ForegroundColor Green

# Informacoes do PC para a manutencao (nada pessoal: sem arquivos, senhas ou historico)
function Info {
    $i = [ordered]@{}
    function T($nome, [scriptblock]$b) { try { $v = & $b; if ($v) { $i[$nome] = "$v" } } catch {} }
    T 'Usuario'      { $logado }
    T 'Administrador'{ if ($ehAdmin -eq $null) { '?' } elseif ($ehAdmin) { 'sim' } else { 'NAO' } }
    $cs = Get-CimInstance Win32_ComputerSystem; $bios = Get-CimInstance Win32_BIOS; $os = Get-CimInstance Win32_OperatingSystem
    T 'Modelo'       { "$($cs.Manufacturer) $($cs.Model)".Trim() }
    T 'Serie'        { $bios.SerialNumber }
    T 'Windows'      { $v = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'; "$($os.Caption -replace 'Microsoft ','') $($v.DisplayVersion) (build $($v.CurrentBuild).$($v.UBR))" }
    T 'Ultima atualizacao' { (Get-HotFix | Where-Object InstalledOn | Sort-Object InstalledOn -Descending | Select-Object -First 1).InstalledOn.ToString('dd/MM/yyyy') }
    T 'Processador'  { ((Get-CimInstance Win32_Processor | Select-Object -First 1).Name -replace '\s+',' ').Trim() }
    T 'RAM'          { '{0:N0} GB' -f ($cs.TotalPhysicalMemory / 1GB) }
    T 'Disco C'      { $d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"; '{0:N0} GB livres de {1:N0} GB ({2:N0}%)' -f ($d.FreeSpace/1GB), ($d.Size/1GB), (100*$d.FreeSpace/$d.Size) }
    T 'Tipo de disco'{ (Get-PhysicalDisk | Select-Object -First 1 | ForEach-Object { "$($_.MediaType) $($_.FriendlyName)" }) }
    T 'Antivirus'    { (Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | ForEach-Object {
                         $on = (([int]$_.productState -shr 12) -band 0xF) -eq 1
                         "$($_.displayName) ($(if ($on) {'ligado'} else {'DESLIGADO'}))" }) -join ', ' }
    T 'Bateria'      { if (-not (Get-CimInstance Win32_Battery)) { return }   # desktop/VM: powercfg falha e deixa codigo de erro
                       $r = "$env:TEMP\bateria.html"; powercfg /batteryreport /output $r | Out-Null
                       $h = Get-Content $r -Raw; Remove-Item $r -EA 0
                       $num = { param($rot) [double](([regex]"$rot</span></td><td>([\d\.,]+)").Match($h).Groups[1].Value -replace '[\.,]','') }
                       $p = & $num 'DESIGN CAPACITY'; $f = & $num 'FULL CHARGE CAPACITY'
                       $c = ([regex]'CYCLE COUNT</span></td><td>\s*(\d+)').Match($h).Groups[1].Value
                       if ($p -gt 0) { '{0:N0}% da capacidade original, {1} ciclos' -f (100*$f/$p), $c } }
    T 'Ligado ha'    { $u = (Get-Date) - $os.LastBootUpTime; if ($u.Days -ge 1) { "$($u.Days) dias" } else { "$($u.Hours) h" } }
    $i
}
if ($TESTE) {
    Passo 'TESTE: informacoes coletadas'
    Info | Format-Table -AutoSize | Out-String -Width 200 | Write-Host
    return
}

# ---------------------------------------------------------------- 3
Passo '3/4  Instalando o Tailscale'
$TS = 'C:\Program Files\Tailscale\tailscale.exe'
if (Test-Path $TS) {
    Write-Host 'Tailscale ja instalado.'
} else {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        winget install --id Tailscale.Tailscale -e --silent --accept-source-agreements --accept-package-agreements
    }
    if (-not (Test-Path $TS)) {
        Write-Host 'Baixando o instalador direto do Tailscale...'
        $msi = "$env:TEMP\tailscale.msi"
        Invoke-WebRequest https://pkgs.tailscale.com/stable/tailscale-setup-latest-amd64.msi -OutFile $msi -UseBasicParsing
        Start-Process msiexec -ArgumentList "/i `"$msi`" /qn" -Wait
    }
}
if (-not (Test-Path $TS)) { Falha 'o Tailscale nao instalou.' }

# ---------------------------------------------------------------- 4
Passo '4/4  Conectando o Tailscale'
$AVISO = 'https://bmsm.uk/aviso'
$pc = $env:COMPUTERNAME; $usr = $logado
function Avisar($dados) {
    try { Invoke-RestMethod -Method Post -Uri $AVISO -ContentType 'application/json' -Body ($dados | ConvertTo-Json -Compress) | Out-Null; return $true }
    catch { Write-Host "Nao consegui avisar automaticamente: $_" -ForegroundColor Yellow; return $false }
}
function Estado { try { & $TS status --json 2>$null | Out-String | ConvertFrom-Json } catch { $null } }

$st = Estado
if (-not $st -or $st.BackendState -ne 'Running') {
    # 1o jeito, sem site: pede aprovacao com um codigo secreto e espera. Aprovado (painel ou botao no
    # Telegram), o bmsm.uk entrega uma chave do Tailscale de UM uso, so com tag:cliente, e o PC entra sozinho.
    $codigo = -join ((1..32) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
    $pedido = Avisar @{ tipo = 'pedido'; pc = $pc; usuario = $usr; codigo = $codigo }
    if ($pedido) {
        Write-Host 'Pedido de acesso ENVIADO. Aguardando a aprovacao (ate 15 minutos)...' -ForegroundColor Green
        Write-Host '(Quem faz a manutencao aprova no painel ou no Telegram. Nao precisa fazer nada aqui.)'
        $fim = (Get-Date).AddMinutes(15); $chave = $null; $n = 0
        while ((Get-Date) -lt $fim) {
            Start-Sleep -Seconds 3
            try { $r = Invoke-RestMethod $AVISO -Headers @{ 'x-pedido' = $codigo } -TimeoutSec 15 } catch { continue }
            if ($r.estado -eq 'aprovado' -and $r.chave) { $chave = $r.chave; break }
            if ($r.estado -eq 'recusado') { Falha 'o pedido de acesso foi recusado.' }
            if ((++$n % 10) -eq 0) { Write-Host ("  aguardando... {0:N0} min" -f ((Get-Date) - $fim.AddMinutes(-15)).TotalMinutes) -ForegroundColor DarkGray }
        }
        if (-not $chave) {
            Avisar @{ tipo = 'erro'; pc = $pc; usuario = $usr; msg = 'pedido de acesso nao foi aprovado em 15 min' } | Out-Null
            Falha 'o acesso nao foi aprovado em 15 minutos. Rode o comando de novo.'
        }
        Write-Host 'Aprovado! Entrando na rede...' -ForegroundColor Green
        & $TS up --unattended --reset --advertise-tags=tag:cliente "--authkey=$chave" 2>&1 | Out-Host
        $chave = $null
        for ($i = 0; $i -lt 30; $i++) { Start-Sleep -Seconds 2; $st = Estado; if ($st -and $st.BackendState -eq 'Running') { break } }
        if (-not $st -or $st.BackendState -ne 'Running') { Falha 'aprovado, mas o Tailscale nao conectou. Rode o comando de novo.' }
    } else {
        # 2o jeito (se o bmsm.uk nao respondeu): o link de login do Tailscale, como antes
        $up = Start-Process -FilePath $TS -ArgumentList 'up','--unattended','--reset','--advertise-tags=tag:cliente' -WindowStyle Hidden -PassThru
        $enviado = ''
        $fim = (Get-Date).AddMinutes(15)
        while ((Get-Date) -lt $fim) {
            Start-Sleep -Seconds 2
            $st = Estado
            if ($st -and $st.BackendState -eq 'Running') { break }
            if ($st -and $st.AuthURL -and $st.AuthURL -ne $enviado) {
                $enviado = $st.AuthURL
                Write-Host ''
                if (Avisar @{ tipo = 'login'; pc = $pc; usuario = $usr; link = $enviado }) {
                    Write-Host 'Pedido de acesso ENVIADO. Agora e so aguardar a aprovacao...' -ForegroundColor Green
                } else {
                    Write-Host 'Mande este link para quem vai fazer a manutencao:' -ForegroundColor Yellow
                }
                Write-Host $enviado
                Write-Host '(NAO faca login com a sua conta. Se o navegador abrir sozinho, pode fechar.)'
            }
        }
        if (-not $st -or $st.BackendState -ne 'Running') {
            Avisar @{ tipo = 'erro'; pc = $pc; usuario = $usr; msg = 'Tailscale nao foi aprovado em 15 min' } | Out-Null
            Falha 'o acesso nao foi aprovado em 15 minutos. Rode o comando de novo.'
        }
    }
} else {
    Write-Host 'Tailscale ja estava conectado.'
}

$ip = (& $TS ip -4 | Select-Object -First 1)

$dados = Info
# identidade do servidor SSH deste PC: o painel registra antes de conectar e o SSH nao pergunta "are you sure"
$hostKey = ''
try { $hostKey = (Get-Content 'C:\ProgramData\ssh\ssh_host_ed25519_key.pub' -ErrorAction Stop | Select-Object -First 1).Trim() } catch {}
Avisar @{ tipo = 'pronto'; pc = $pc; usuario = $logado; ip = "$ip"; info = $dados; hostkey = $hostKey } | Out-Null

Write-Host ''
Write-Host '================ PRONTO ================' -ForegroundColor Green
Write-Host ('IP Tailscale: ' + $ip)
Write-Host ('Usuario:      ' + $logado)
Write-Host ('Nome do PC:   ' + $pc)
if ($env:KIT_DENTRO) { Write-Host 'Acesso liberado. Volte ao menu do kit.' } else { Write-Host 'Pode fechar esta janela.' }
Write-Host '========================================' -ForegroundColor Green
