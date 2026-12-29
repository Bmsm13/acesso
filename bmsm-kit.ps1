# Painel de manutencao no Windows, em http://127.0.0.1:8790
#   bmsm-kit          abre (gera a tela se o codigo mudou; se ja estiver rodando, so abre o navegador)
#   bmsm-kit parar    fecha
#   bmsm-kit dev      tela com recarga ao vivo em http://127.0.0.1:5179
#   bmsm-kit agendar  cria a tarefa que confere as remocoes pendentes a cada 5 min
param([string]$acao = '')
$painel = Join-Path $PSScriptRoot 'painel'
$app = Join-Path $painel 'app'
$servidor = Join-Path $painel 'painel.py'
$url = 'http://127.0.0.1:8790'

function Get-Servidor {
    $c = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 8790 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) { Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)" | Where-Object { $_.CommandLine -like '*painel.py*' } }
}
function Stop-Servidor { $p = Get-Servidor; if ($p) { Stop-Process -Id $p.ProcessId -Force; Start-Sleep -Milliseconds 500; $true } else { $false } }
function Get-Pythonw { Join-Path (Split-Path (python -c 'import sys; print(sys.executable)')) 'pythonw.exe' }
function Start-Servidor { Start-Process (Get-Pythonw) -ArgumentList '-X', 'utf8', "`"$servidor`"" }

switch ($acao) {
    '' { }
    'parar' { if (Stop-Servidor) { 'painel fechado' } else { 'painel nao estava aberto' }; exit 0 }
    'dev' { if (-not (Get-Servidor)) { Start-Servidor }; Set-Location $app; pnpm dev; exit $LASTEXITCODE }
    'agendar' {
        $a = New-ScheduledTaskAction -Execute (Get-Pythonw) -Argument "-X utf8 `"$servidor`" --pendentes"
        $t = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
        $s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1)
        Register-ScheduledTask -TaskName 'bmsm-kit-pendentes' -Action $a -Trigger $t -Settings $s -Force -ErrorAction Stop | Out-Null
        'tarefa bmsm-kit-pendentes criada'; exit 0
    }
    default { "opcao desconhecida: $acao (use: parar, dev, agendar)"; exit 1 }
}

$tela = Join-Path $app 'dist\index.html'
$fontes = @(Get-ChildItem (Join-Path $app 'src') -Recurse -File) + @(Get-Item (Join-Path $app 'index.html'), (Join-Path $app 'package.json'))
if (-not (Test-Path $tela) -or ($fontes | Where-Object LastWriteTime -gt (Get-Item $tela).LastWriteTime)) {
    'gerando a tela...'
    Push-Location $app
    try {
        if (-not (Test-Path node_modules)) { pnpm install --frozen-lockfile; if ($LASTEXITCODE) { 'falhou ao instalar as bibliotecas da tela'; exit 1 } }
        pnpm build; if ($LASTEXITCODE) { 'falhou ao gerar a tela (erro acima)'; exit 1 }
    } finally { Pop-Location }
    Stop-Servidor | Out-Null
}
if (Get-Servidor) { Start-Process $url }
else {
    Start-Servidor   # o proprio painel abre o navegador
    for ($i = 0; $i -lt 30 -and -not (Get-Servidor); $i++) { Start-Sleep -Milliseconds 300 }
    if (-not (Get-Servidor)) { 'o painel nao abriu'; exit 1 }
}
"painel em $url   (fechar: bmsm-kit parar)"
