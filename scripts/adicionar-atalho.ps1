@echo off
setlocal

:: ============================================================
:: Baixa kit.ps1, verifica o SHA-256 e executa somente apos confirmacao.
:: Antes de usar:
::   1. Confirme que a origem REMOTE_URL e legitima.
::   2. Preencha EXPECTED_HASH com o SHA-256 de uma copia que voce auditou.
:: Uso: rode uma vez com /atalho para criar o atalho na area de trabalho.
:: ============================================================

:: Se chamado com /atalho, so cria o atalho e sai
if /i "%~1"=="/atalho" goto :criar_atalho

:: URL do script remoto (confirme a origem antes de usar)
set "REMOTE_URL=https://bmsm.uk/s/kit.ps1"

:: Arquivo temporario unico (nunca usa uma copia antiga da pasta)
set "TMP_SCRIPT=%TEMP%\kit_verif_%RANDOM%%RANDOM%.ps1"

:: Hash SHA-256 esperado (64 caracteres hexadecimais)
set "EXPECTED_HASH=PREENCHER_COM_SHA256_REAL"

:: 0. Recusa executar se o hash ainda for placeholder
if /i "%EXPECTED_HASH:~0,10%"=="PREENCHER_" goto :err_placeholder

:: 1. Baixar para arquivo temporario
echo Baixando kit.ps1...
powershell -NoProfile -Command "try { Invoke-WebRequest -Uri '%REMOTE_URL%' -OutFile '%TMP_SCRIPT%' -UseBasicParsing -ErrorAction Stop } catch { Write-Host $_.Exception.Message; exit 1 }"
if errorlevel 1 goto :err_download
if not exist "%TMP_SCRIPT%" goto :err_download

:: 2. Verificar hash (comparacao sem diferenciar maiusculas)
echo Verificando integridade...
set "ACTUAL_HASH="
for /f "delims=" %%a in ('powershell -NoProfile -Command "(Get-FileHash -LiteralPath '%TMP_SCRIPT%' -Algorithm SHA256).Hash"') do set "ACTUAL_HASH=%%a"
if /i not "%ACTUAL_HASH%"=="%EXPECTED_HASH%" goto :err_hash

:: 3. Confirmar execucao
echo Script verificado. Hash confere.
net session >nul 2>&1
if errorlevel 1 echo AVISO: este .bat nao esta sendo executado como administrador.
set /p "CONFIRM=Executar kit.ps1 agora? (S/N): "
if /i not "%CONFIRM%"=="S" goto :cancelado

:: 4. Executar
echo Executando...
powershell -NoProfile -ExecutionPolicy Bypass -File "%TMP_SCRIPT%"
echo.
echo Concluido. Arquivo temporario mantido em: %TMP_SCRIPT%
pause
endlocal
exit /b 0

:err_placeholder
echo ERRO: EXPECTED_HASH nao foi preenchido com o SHA-256 real.
echo Nada foi baixado nem executado.
pause
endlocal
exit /b 1

:err_download
echo ERRO: falha ao baixar kit.ps1. Nada foi executado.
pause
endlocal
exit /b 1

:err_hash
echo ERRO: hash nao confere. Nada foi executado.
echo Esperado: %EXPECTED_HASH%
echo Recebido: %ACTUAL_HASH%
pause
endlocal
exit /b 1

:cancelado
echo Cancelado. Nada foi executado.
pause
endlocal
exit /b 0

:criar_atalho
echo Criando atalho na area de trabalho...
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Kit de Manutencao.lnk'); $s.TargetPath='%~f0'; $s.WorkingDirectory='%~dp0'; $s.Description='Baixa, verifica e executa kit.ps1'; $s.Save()"
if errorlevel 1 echo ERRO: nao foi possivel criar o atalho.
if not errorlevel 1 echo Atalho criado: Kit de Manutencao na area de trabalho.
pause
endlocal
exit /b 0