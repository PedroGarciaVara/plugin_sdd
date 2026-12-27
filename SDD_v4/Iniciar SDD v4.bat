@echo off
setlocal
cd /d "%~dp0"

set "UI_URL=http://127.0.0.1:5173"
set "LOG_FILE=%~dp0.data\dev-server.log"

where node >nul 2>nul || (
  echo No encuentro Node.js. SDD v4 requiere Node.js 22 y npm 10 o superior.
  pause
  exit /b 1
)
where npm >nul 2>nul || (
  echo No encuentro npm. Instala Node.js 22, que incluye npm, y vuelve a intentarlo.
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%V in ('node -p "process.versions.node"') do set "NODE_MAJOR=%%V"
if not "%NODE_MAJOR%"=="22" (
  echo SDD v4 requiere Node.js 22. Version detectada: 
  node --version
  pause
  exit /b 1
)

if not exist "%~dp0node_modules\.bin\concurrently.cmd" (
  echo Instalando dependencias de SDD v4...
  call npm install
  if errorlevel 1 (
    echo Fallo la instalacion de dependencias.
    pause
    exit /b 1
  )
)

if not exist "%~dp0.data" mkdir "%~dp0.data"

echo Iniciando backend (127.0.0.1:4123) e interfaz (127.0.0.1:5173)...
start "SDD v4 - servicios" /min cmd /c "cd /d ""%~dp0"" && npm run dev > ""%LOG_FILE%"" 2>&1"

set "READY=0"
for /l %%I in (1,1,60) do (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:5173'; if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 500) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
  if not errorlevel 1 (
    set "READY=1"
    goto :open_browser
  )
  timeout /t 1 /nobreak >nul
)

echo SDD v4 no respondio en 60 segundos. Revisa el registro:
echo %LOG_FILE%
if exist "%LOG_FILE%" type "%LOG_FILE%"
pause
exit /b 1

:open_browser
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" if defined LOCALAPPDATA set "CHROME=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"

if exist "%CHROME%" (
  start "" "%CHROME%" "%UI_URL%"
) else (
  echo No encontre Google Chrome. Abriendo la URL en el navegador predeterminado.
  start "" "%UI_URL%"
)

echo SDD v4 esta activo en %UI_URL%
echo Para detenerlo, cierra la ventana minimizada "SDD v4 - servicios".
timeout /t 5 >nul
exit /b 0
