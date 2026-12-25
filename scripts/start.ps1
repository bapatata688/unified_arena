$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " UNIFIED ARENA - Single-Server Launcher (Port 5000)       " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Ensure MySQL 8 is listening on 127.0.0.1:3306
$mysqlConn = Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -WarningAction SilentlyContinue
if (-not $mysqlConn.TcpTestSucceeded) {
    Write-Host "[1/3] Starting local MySQL 8 daemon..." -ForegroundColor Yellow
    $mysqlBin = Get-Command mysqld -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
    if (-not $mysqlBin) {
        $mysqlBin = "C:\Users\Usuario\scoop\apps\mysql\current\bin\mysqld.exe"
    }
    if (Test-Path $mysqlBin) {
        Start-Process -FilePath $mysqlBin -ArgumentList "--console" -WindowStyle Minimized
        for ($i = 0; $i -lt 15; $i++) {
            Start-Sleep -Seconds 1
            $check = Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -WarningAction SilentlyContinue
            if ($check.TcpTestSucceeded) { break }
        }
    } else {
        Write-Warning "mysqld.exe not found. Ensure MySQL 8 is listening on port 3306."
    }
} else {
    Write-Host "[1/3] MySQL 8 active on 127.0.0.1:3306." -ForegroundColor Green
}

# 2. Build frontend dist if missing
$distIndex = Join-Path $RootDir "frontend\dist\index.html"
if (-not (Test-Path $distIndex)) {
    Write-Host "[2/3] Building frontend SPA (frontend/dist)..." -ForegroundColor Yellow
    npm.cmd --prefix (Join-Path $RootDir "frontend") run build
} else {
    Write-Host "[2/3] Frontend build present (frontend/dist)." -ForegroundColor Green
}

# 3. Start unified single server on http://127.0.0.1:5000
Write-Host "[3/3] Starting Unified Arena single server on http://127.0.0.1:5000..." -ForegroundColor Green
Start-Process "http://127.0.0.1:5000"
node (Join-Path $RootDir "backend\server.js")
