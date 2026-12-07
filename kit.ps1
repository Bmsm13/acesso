# Kit de manutencao (menu)
# Uso: abrir o PowerShell e colar:
#   irm bmsm.uk/s/kit.ps1 | iex
# Junta num menu so: acesso remoto, WinUtil, diagnostico, limpeza, licenca e reparos.
# Nada aqui contorna licenca: o item de licenca so mostra o estado e instala chave legitima.

$ErrorActionPreference = 'Continue'
$TESTE = $env:KIT_TESTE -eq '1'   # teste automatico no GitHub: roda diagnostico + licenca e sai
$URL   = 'https://raw.githubusercontent.com/Bmsm13/acesso/main/kit.ps1'
$URL_ACESSO = 'https://raw.githubusercontent.com/Bmsm13/acesso/main/acesso.ps1'

# --- precisa de administrador: se nao for, abre outra janela como admin ---
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin -and -not $TESTE) {
    Write-Host 'Pedindo permissao de administrador... clique em SIM.' -ForegroundColor Yellow
    Start-Process powershell -Verb RunAs -ArgumentList "-NoExit -ExecutionPolicy Bypass -Command `"irm $URL | iex`""
    return
}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'

function Passo($t) { Write-Host ''; Write-Host "===== $t =====" -ForegroundColor Cyan }
function Ok($t)    { Write-Host $t -ForegroundColor Green }
function Aviso($t) { Write-Host $t -ForegroundColor Yellow }
function Sim($pergunta) { (Read-Host "$pergunta [s/N]") -match '^[sS]' }
function Pausa { if (-not $TESTE) { Write-Host ''; Read-Host 'Enter para voltar ao menu' | Out-Null } }
function LivreC { $d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"; [math]::Round($d.FreeSpace / 1GB, 2) }

# Roda um script da internet aqui mesmo, num escopo isolado: return/throw dele nao derrubam o menu.
# Nao abre powershell novo: em alguns PCs o antivirus/ASR bloqueia powershell abrindo powershell
# com download ("Este comando nao pode ser executado devido ao erro: Acesso negado").
function RodaAqui($url) {
    try { $codigo = Invoke-RestMethod $url -UseBasicParsing }
    catch { Aviso "Nao consegui baixar $url : $($_.Exception.Message)"; return }
    try { & ([scriptblock]::Create($codigo)) }
    catch { Aviso "Parou com erro: $($_.Exception.Message)" }
}

# Tenta numa janela propria; se o Windows negar, roda nesta mesma janela
function JanelaNova($url) {
    try { Start-Process powershell -ErrorAction Stop -ArgumentList "-NoExit -ExecutionPolicy Bypass -Command `"irm $url | iex`"" }
    catch { Aviso 'O Windows nao deixou abrir outra janela; rodando aqui mesmo (feche o painel para voltar ao menu).'; RodaAqui $url }
}

# ---------------------------------------------------------------- 1
function Acesso {
    Passo 'Acesso remoto (SSH + Tailscale)'
    RodaAqui $URL_ACESSO
    Pausa
}

# ---------------------------------------------------------------- 2
function WinUtil {
    Passo 'WinUtil (Chris Titus Tech)'
    Write-Host 'Abre o painel oficial, baixado na hora de christitus.com/win.'
    Aviso 'Dica: antes de mexer na aba Tweaks, crie um ponto de restauracao (item 6 > 5).'
    JanelaNova 'https://christitus.com/win'
    Pausa
}

# ---------------------------------------------------------------- 3
function Diagnostico {
    Passo 'Diagnostico do PC'
    $r = New-Object System.Collections.Generic.List[string]
    function L($nome, [scriptblock]$b) {
        try { $v = & $b } catch { $v = "(erro: $($_.Exception.Message))" }
        if ($v) { $linha = '{0,-22} {1}' -f $nome, (($v | Out-String).Trim()); $r.Add($linha); Write-Host $linha }
    }
    $cs = Get-CimInstance Win32_ComputerSystem; $os = Get-CimInstance Win32_OperatingSystem; $bios = Get-CimInstance Win32_BIOS

    L 'PC'            { "$env:COMPUTERNAME  ($($cs.UserName))" }
    L 'Modelo'        { "$($cs.Manufacturer) $($cs.Model)  serie $($bios.SerialNumber)".Trim() }
    L 'Windows'       { $v = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'; "$($os.Caption -replace 'Microsoft ','') $($v.DisplayVersion) (build $($v.CurrentBuild).$($v.UBR))" }
    L 'Ultima atualiz.' { (Get-HotFix | Where-Object InstalledOn | Sort-Object InstalledOn -Descending | Select-Object -First 1).InstalledOn.ToString('dd/MM/yyyy') }
    L 'Ligado ha'     { $u = (Get-Date) - $os.LastBootUpTime; '{0} dias {1} h' -f $u.Days, $u.Hours }
    L 'Processador'   { ((Get-CimInstance Win32_Processor | Select-Object -First 1).Name -replace '\s+',' ').Trim() }
    L 'RAM'           { $tot = $os.TotalVisibleMemorySize / 1MB; $liv = $os.FreePhysicalMemory / 1MB
                        '{0:N1} GB, {1:N1} GB em uso ({2:N0}%)' -f $tot, ($tot - $liv), (100 * ($tot - $liv) / $tot) }
    L 'Pentes de RAM' { (Get-CimInstance Win32_PhysicalMemory | ForEach-Object { '{0} GB {1} MHz' -f ($_.Capacity / 1GB), $_.Speed }) -join ' + ' }
    Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
        $d = $_
        L "Disco $($d.DeviceID)" { $p = 100 * $d.FreeSpace / $d.Size
            $t = '{0:N0} GB livres de {1:N0} GB ({2:N0}%)' -f ($d.FreeSpace / 1GB), ($d.Size / 1GB), $p
            if ($p -lt 10) { "$t  <-- POUCO ESPACO" } else { $t } }
    }
    Get-PhysicalDisk | ForEach-Object {
        $pd = $_
        L "Saude $($pd.FriendlyName)" {
            $c = $pd | Get-StorageReliabilityCounter -ErrorAction SilentlyContinue
            $x = "$($pd.MediaType), $($pd.HealthStatus)"
            if ($c.Wear -ne $null)        { $x += ", desgaste $($c.Wear)%" }
            if ($c.Temperature)           { $x += ", $($c.Temperature) C" }
            if ($c.ReadErrorsUncorrected) { $x += ", $($c.ReadErrorsUncorrected) erros de leitura" }
            if ($c.PowerOnHours)          { $x += ", $($c.PowerOnHours) h ligado" }
            if ($pd.HealthStatus -ne 'Healthy') { "$x  <-- VERIFICAR" } else { $x } }
    }
    L 'Bateria' { if (-not (Get-CimInstance Win32_Battery)) { return 'sem bateria (desktop)' }
                  $f = "$env:TEMP\bateria.html"; powercfg /batteryreport /output $f | Out-Null
                  $h = Get-Content $f -Raw; Remove-Item $f -EA 0
                  $num = { param($rot) [double](([regex]"$rot</span></td><td>([\d\.,]+)").Match($h).Groups[1].Value -replace '[\.,]','') }
                  $p = & $num 'DESIGN CAPACITY'; $c = & $num 'FULL CHARGE CAPACITY'
                  $ci = ([regex]'CYCLE COUNT</span></td><td>\s*(\d+)').Match($h).Groups[1].Value
                  if ($p -gt 0) { '{0:N0}% da capacidade original, {1} ciclos' -f (100 * $c / $p), $ci } }
    L 'Antivirus'     { (Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | ForEach-Object {
                          $on = (([int]$_.productState -shr 12) -band 0xF) -eq 1
                          "$($_.displayName) ($(if ($on) {'ligado'} else {'DESLIGADO'}))" }) -join ', ' }
    L 'Ativacao'      { (LicencaWindows).Estado }

    Write-Host ''; Write-Host 'Programas que iniciam com o Windows:' -ForegroundColor Cyan
    $ini = Get-CimInstance Win32_StartupCommand | Sort-Object Name | ForEach-Object { '  {0,-35} {1}' -f $_.Name, $_.User }
    $ini | ForEach-Object { Write-Host $_ }
    $r.Add(''); $r.Add('Iniciam com o Windows:'); $ini | ForEach-Object { $r.Add($_) }

    Write-Host ''; Write-Host 'Os 8 processos que mais usam RAM:' -ForegroundColor Cyan
    $top = Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 |
           ForEach-Object { '  {0,-35} {1,8:N0} MB' -f $_.ProcessName, ($_.WorkingSet64 / 1MB) }
    $top | ForEach-Object { Write-Host $_ }
    $r.Add(''); $r.Add('Mais RAM:'); $top | ForEach-Object { $r.Add($_) }

    if (-not $TESTE -and (Sim 'Salvar este relatorio na Area de Trabalho?')) {
        $f = Join-Path ([Environment]::GetFolderPath('Desktop')) ("diagnostico-{0}-{1:yyyy-MM-dd}.txt" -f $env:COMPUTERNAME, (Get-Date))
        $r | Set-Content -Path $f -Encoding UTF8
        Ok "Salvo em $f"
    }
    Pausa
}

# ---------------------------------------------------------------- 4
function Limpeza {
    Passo 'Limpeza segura'
    Write-Host 'Apaga so o que o Windows recria sozinho:'
    Write-Host '  - arquivos temporarios (do Windows e de cada usuario)'
    Write-Host '  - downloads antigos do Windows Update'
    Write-Host '  - cache da Otimizacao de Entrega'
    Write-Host '  - miniaturas e relatorios de erro'
    if (-not (Sim 'Continuar?')) { return }
    $antes = LivreC

    function Esvazia($pasta) {
        if (Test-Path $pasta) { Get-ChildItem $pasta -Force -ErrorAction SilentlyContinue |
            Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }   # arquivo em uso fica, e tudo bem
    }
    Write-Host 'Temporarios...'
    Esvazia "$env:SystemRoot\Temp"
    Get-CimInstance Win32_UserProfile | Where-Object { -not $_.Special -and $_.LocalPath } | ForEach-Object {
        Esvazia (Join-Path $_.LocalPath 'AppData\Local\Temp')
        Get-ChildItem (Join-Path $_.LocalPath 'AppData\Local\Microsoft\Windows\Explorer') -Filter 'thumbcache_*.db' -ErrorAction SilentlyContinue |
            Remove-Item -Force -ErrorAction SilentlyContinue
    }
    Write-Host 'Windows Update...'
    Stop-Service wuauserv, bits -Force -ErrorAction SilentlyContinue
    Esvazia "$env:SystemRoot\SoftwareDistribution\Download"
    Start-Service bits, wuauserv -ErrorAction SilentlyContinue
    Write-Host 'Otimizacao de Entrega...'
    try { Delete-DeliveryOptimizationCache -Force -ErrorAction Stop } catch {}
    Write-Host 'Relatorios de erro...'
    Esvazia "$env:ProgramData\Microsoft\Windows\WER\ReportArchive"
    Esvazia "$env:ProgramData\Microsoft\Windows\WER\ReportQueue"

    # A lixeira e do usuario: so com confirmacao separada
    if (Sim 'Esvaziar tambem a LIXEIRA? (o que esta la some de vez)') {
        Clear-RecycleBin -Force -ErrorAction SilentlyContinue
    }
    $depois = LivreC
    Ok ('Pronto. Liberado: {0:N2} GB  (C: agora com {1:N1} GB livres)' -f ($depois - $antes), $depois)
    Aviso 'Limpeza mais funda (versoes antigas do Windows): Configuracoes > Sistema > Armazenamento > Arquivos temporarios.'
    Pausa
}

# ---------------------------------------------------------------- 5
function LicencaWindows {
    $nomes = @{ 0 = 'NAO ativado'; 1 = 'Ativado'; 2 = 'Periodo de carencia (OOB)'; 3 = 'Carencia (hardware mudou)';
                4 = 'Carencia (nao original)'; 5 = 'Notificacao (NAO ativado)'; 6 = 'Carencia estendida' }
    $p = Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationID='55c92734-d682-4d71-983e-d6ec3f16059f' AND PartialProductKey IS NOT NULL" |
         Select-Object -First 1
    $oem = (Get-CimInstance SoftwareLicensingService).OA3xOriginalProductKey
    [pscustomobject]@{
        Estado  = if ($p) { $nomes[[int]$p.LicenseStatus] } else { 'sem chave instalada' }
        Edicao  = $p.Name
        Canal   = if ($p.Description -match 'channel') { ($p.Description -split ',')[1].Trim() } else { $p.Description }
        Final   = $p.PartialProductKey
        ChaveOEM = $oem
    }
}

function Licenca {
    Passo 'Licenca do Windows e do Office'
    $w = LicencaWindows
    Write-Host ('Windows:      {0}' -f $w.Estado) -ForegroundColor $(if ($w.Estado -eq 'Ativado') { 'Green' } else { 'Yellow' })
    Write-Host ('Edicao:       {0}' -f $w.Edicao)
    Write-Host ('Canal:        {0}' -f $w.Canal)
    if ($w.Final) { Write-Host ('Chave atual:  *****-*****-*****-*****-{0}' -f $w.Final) }
    if ($w.ChaveOEM) { Write-Host 'Chave OEM:    o PC veio com licenca gravada na placa (BIOS)' -ForegroundColor Green }

    Write-Host ''
    $ospp = @("$env:ProgramFiles\Microsoft Office\Office16\ospp.vbs", "${env:ProgramFiles(x86)}\Microsoft Office\Office16\ospp.vbs") |
            Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($ospp) {
        Write-Host 'Office:' -ForegroundColor Cyan
        cscript //nologo $ospp /dstatus | Select-String 'LICENSE NAME|LICENSE STATUS|Last 5' | ForEach-Object { Write-Host "  $($_.Line.Trim())" }
    } else {
        Write-Host 'Office: nao encontrado (ou e Microsoft 365, que ativa pela conta da Microsoft).'
    }
    if ($TESTE) { return }

    Write-Host ''
    Write-Host (' 1  Ativar com a chave OEM gravada na placa' + $(if (-not $w.ChaveOEM) { ' (este PC nao tem)' }))
    Write-Host ' 2  Instalar uma chave COMPRADA do Windows'
    Write-Host ' 3  Abrir a solucao de problemas de ativacao'
    Write-Host ' 0  Voltar'
    switch (Read-Host 'Opcao') {
        '1' { if ($w.ChaveOEM) { cscript //nologo "$env:SystemRoot\System32\slmgr.vbs" /ipk $w.ChaveOEM
                                 cscript //nologo "$env:SystemRoot\System32\slmgr.vbs" /ato } }
        '2' { $k = (Read-Host 'Chave (XXXXX-XXXXX-XXXXX-XXXXX-XXXXX)').Trim().ToUpper()
              if ($k -match '^([A-Z0-9]{5}-){4}[A-Z0-9]{5}$') {
                  cscript //nologo "$env:SystemRoot\System32\slmgr.vbs" /ipk $k
                  cscript //nologo "$env:SystemRoot\System32\slmgr.vbs" /ato
              } else { Aviso 'Formato invalido.' } }
        '3' { Start-Process 'ms-settings:activation' }
    }
    Pausa
}

# ---------------------------------------------------------------- 6
function Reparos {
    Passo 'Reparos'
    Write-Host ' 1  Reparar arquivos do Windows (DISM + SFC, uns 15-30 min)'
    Write-Host ' 2  Resetar a rede (Winsock, IP, DNS) - pede reiniciar'
    Write-Host ' 3  Destravar a fila de impressao'
    Write-Host ' 4  Verificar o disco C: no proximo reinicio (chkdsk)'
    Write-Host ' 5  Criar ponto de restauracao'
    Write-Host ' 0  Voltar'
    switch (Read-Host 'Opcao') {
        '1' { DISM /Online /Cleanup-Image /RestoreHealth; sfc /scannow }
        '2' { if (Sim 'A internet cai por alguns segundos e o PC precisa reiniciar. Continuar?') {
                  netsh winsock reset; netsh int ip reset; ipconfig /flushdns
                  Ok 'Feito. Reinicie o PC.' } }
        '3' { Stop-Service spooler -Force
              Get-ChildItem "$env:SystemRoot\System32\spool\PRINTERS" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
              Start-Service spooler; Ok 'Fila limpa e servico de impressao reiniciado.' }
        '4' { Repair-Volume -DriveLetter C -OfflineScanAndFix; Aviso 'O reparo roda no proximo reinicio.' }
        '5' { Enable-ComputerRestore -Drive 'C:\' -ErrorAction SilentlyContinue
              # o Windows so deixa criar 1 ponto a cada 24 h; zerar esse limite so para esta chamada
              $k = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore'
              Set-ItemProperty $k SystemRestorePointCreationFrequency 0 -Type DWord -ErrorAction SilentlyContinue
              try { Checkpoint-Computer -Description ("Kit manutencao {0:dd/MM/yyyy HH:mm}" -f (Get-Date)) -RestorePointType MODIFY_SETTINGS -ErrorAction Stop
                    Ok 'Ponto de restauracao criado.' } catch { Aviso "Nao criou: $($_.Exception.Message)" }
              Remove-ItemProperty $k SystemRestorePointCreationFrequency -ErrorAction SilentlyContinue }
    }
    Pausa
}

# ---------------------------------------------------------------- 7
# Lista em terceiros.txt (no mesmo repo): uma linha por script, "Nome | descricao | url do irm".
# Para acrescentar: ./terceiro.sh "Nome" "descricao" "url"  (ou pedir ao Claude).
$URL_TERCEIROS = 'https://raw.githubusercontent.com/Bmsm13/acesso/main/terceiros.txt'
function Terceiros {
    while ($true) {
        Passo 'Scripts de terceiros'
        try { $txt = Invoke-RestMethod "$URL_TERCEIROS`?$(Get-Random)" -UseBasicParsing }
        catch { Aviso "Nao consegui baixar a lista: $($_.Exception.Message)"; Pausa; return }
        $itens = @($txt -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith('#') } | ForEach-Object {
            $c = $_ -split '\|' | ForEach-Object { $_.Trim() }
            if ($c.Count -ge 3 -and $c[2] -match '^https?://') { [pscustomobject]@{ Nome = $c[0]; Desc = $c[1]; Url = $c[2] } }
        })
        if (-not $itens) { Aviso 'Lista vazia.'; Pausa; return }
        for ($n = 0; $n -lt $itens.Count; $n++) {
            Write-Host (' {0,2}  {1}' -f ($n + 1), $itens[$n].Nome)
            Write-Host ('      {0}' -f $itens[$n].Desc) -ForegroundColor DarkGray
        }
        Write-Host '  0  Voltar'
        if ($TESTE) { return }
        $o = Read-Host 'Opcao'
        if ($o -eq '0' -or -not $o) { return }
        $i = 0
        if (-not [int]::TryParse($o, [ref]$i) -or $i -lt 1 -or $i -gt $itens.Count) { continue }
        $it = $itens[$i - 1]
        Aviso "Vai rodar COMO ADMINISTRADOR o script de: $($it.Url)"
        if (Sim "Rodar '$($it.Nome)'?") { JanelaNova $it.Url; Pausa }
    }
}

# ---------------------------------------------------------------- teste
if ($TESTE) { Diagnostico; Licenca; Terceiros; return }

# ---------------------------------------------------------------- menu
while ($true) {
    Clear-Host
    Write-Host '============ Kit de manutencao ============' -ForegroundColor Cyan
    Write-Host " PC: $env:COMPUTERNAME"
    Write-Host ''
    Write-Host ' 1  Liberar acesso remoto (SSH + Tailscale)'
    Write-Host ' 2  WinUtil (programas, ajustes, atualizacoes)'
    Write-Host ' 3  Diagnostico do PC'
    Write-Host ' 4  Limpeza segura'
    Write-Host ' 5  Licenca do Windows e do Office'
    Write-Host ' 6  Reparos (SFC/DISM, rede, impressora, restauracao)'
    Write-Host ' 7  Scripts de terceiros (lista que cresce sozinha)'
    Write-Host ' 0  Sair'
    Write-Host '===========================================' -ForegroundColor Cyan
    switch (Read-Host 'Opcao') {
        '1' { Acesso }
        '2' { WinUtil }
        '3' { Diagnostico }
        '4' { Limpeza }
        '5' { Licenca }
        '6' { Reparos }
        '7' { Terceiros }
        '0' { return }
    }
}
