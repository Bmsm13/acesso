# Acesso remoto para manutencao (SSH + Tailscale)
# Uso: abrir o PowerShell e colar:
#   irm bmsm.uk/s/acesso.ps1 | iex
# O que faz: instala o servidor SSH, autoriza a chave PUBLICA do PC bmsm,
# instala o Tailscale e mostra o link de login para aprovar.

$ErrorActionPreference = 'Stop'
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
$ak = 'C:\ProgramData\ssh\administrators_authorized_keys'
New-Item -ItemType Directory -Path (Split-Path $ak) -Force | Out-Null
Set-Content -Path $ak -Value $CHAVE -Encoding ascii
# SIDs em vez de nomes: funciona em Windows portugues ou ingles
icacls $ak /inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F' | Out-Null
Write-Host 'Chave autorizada.' -ForegroundColor Green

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
Write-Host 'Vai aparecer um LINK abaixo. NAO faca login com a sua conta.' -ForegroundColor Yellow
Write-Host 'Copie o link e mande para quem vai fazer a manutencao aprovar.' -ForegroundColor Yellow
Write-Host '(Se o navegador abrir sozinho, pode fechar.)'
& $TS up --unattended

Write-Host ''
Write-Host '============ MANDE UM PRINT DISTO ============' -ForegroundColor Green
Write-Host ('IP Tailscale: ' + (& $TS ip -4))
Write-Host ('Usuario:      ' + (whoami))
Write-Host ('Nome do PC:   ' + $env:COMPUTERNAME)
Write-Host '=============================================' -ForegroundColor Green
