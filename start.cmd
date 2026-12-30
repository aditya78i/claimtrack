@echo off
setlocal
cd /d "%~dp0"
where docker >nul 2>nul || (echo Install Docker Desktop and start it first. & pause & exit /b 1)
docker info >nul 2>nul || (echo Open Docker Desktop and wait until its engine is ready. & pause & exit /b 1)
if not exist .env (
  powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $c=Get-Content -Raw .env.example; $c=$c.Replace('POSTGRES_PASSWORD=', 'POSTGRES_PASSWORD='+[guid]::NewGuid().ToString('N')).Replace('DEMO_PASSWORD=', 'DEMO_PASSWORD='+[guid]::NewGuid().ToString('N')); Set-Content -Path .env -Value $c -Encoding ascii"
  if errorlevel 1 exit /b 1
)
docker compose up -d --build --wait || (echo Check docker compose logs app & pause & exit /b 1)
echo.
echo Your local demo password is shown below. Keep it private.
findstr /B "DEMO_PASSWORD=" .env
start "" http://localhost:8000
pause
