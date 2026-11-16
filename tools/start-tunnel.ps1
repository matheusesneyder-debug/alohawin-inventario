# ============================================================================
# AlohaWin · Túnel HTTPS de Cloudflare para probar la PWA en el iPhone
#
# Uso:
#   .\tools\start-tunnel.ps1              # puerto 8080 (por defecto)
#   .\tools\start-tunnel.ps1 -Port 8080
#   .\tools\start-tunnel.ps1 -Stop        # detiene el túnel
#
# Requisitos:
#   · La API/PWA corriendo: cd backend; npm start
#   · Windows con PowerShell 5.1 o superior
#
# La primera vez descarga cloudflared.exe (~53 MB) en tools\.
# La URL https://….trycloudflare.com cambia cada vez que se inicia.
# Sirve para probar hoy; para una URL fija usa un túnel con nombre,
# Render, Fly.io o un VPS (ver docs\07-pwa-instalacion.md).
# ============================================================================

param(
  [int]$Port = 8080,
  [switch]$Stop
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $PSScriptRoot 'cloudflared.exe'
$outLog = Join-Path $PSScriptRoot 'tunnel.out.log'
$errLog = Join-Path $PSScriptRoot 'tunnel.err.log'
$pidFile = Join-Path $PSScriptRoot 'tunnel.pid'

function Stop-Tunnel {
  $stopped = $false
  if (Test-Path $pidFile) {
    $tunnelPid = Get-Content $pidFile -ErrorAction SilentlyContinue
    if ($tunnelPid) {
      $proc = Get-Process -Id $tunnelPid -ErrorAction SilentlyContinue
      if ($proc) {
        Stop-Process -Id $tunnelPid -Force
        $stopped = $true
      }
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
  }
  # Red de seguridad: detiene cualquier cloudflared lanzado desde esta carpeta.
  Get-Process cloudflared -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Path -eq $exe) { Stop-Process -Id $_.Id -Force; $stopped = $true }
  }
  if ($stopped) { Write-Host 'Túnel detenido.' } else { Write-Host 'No había un túnel activo.' }
}

if ($Stop) {
  Stop-Tunnel
  exit 0
}

# 1. Verificar la API antes de abrir el túnel.
$healthUrl = "http://127.0.0.1:$Port/health"
try {
  $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 5
  Write-Host "API OK: $($health.service) ($healthUrl)" -ForegroundColor Green
} catch {
  Write-Warning "La API no responde en $healthUrl."
  Write-Host 'Arráncala en otra terminal con:  cd backend; npm start' -ForegroundColor Yellow
  exit 1
}

# 2. Descargar cloudflared si falta.
if (-not (Test-Path $exe)) {
  Write-Host 'Descargando cloudflared.exe (~53 MB)…'
  $url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
  Invoke-WebRequest -Uri $url -OutFile $exe -UseBasicParsing
}

# 3. Detener un túnel previo para no acumular procesos.
Stop-Tunnel

# 4. Iniciar el túnel en segundo plano y registrar logs.
Remove-Item $outLog, $errLog -ErrorAction SilentlyContinue
$proc = Start-Process -FilePath $exe `
  -ArgumentList 'tunnel', '--url', "http://127.0.0.1:$Port", '--no-autoupdate' `
  -RedirectStandardOutput $outLog -RedirectStandardError $errLog `
  -WindowStyle Hidden -PassThru
$proc.Id | Set-Content $pidFile

# 5. Esperar la URL pública (máximo 30 s).
$publicUrl = $null
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 1
  if (Test-Path $errLog) {
    $match = Select-String -Path $errLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue |
      Select-Object -First 1
    if ($match) { $publicUrl = $match.Matches[0].Value; break }
  }
  if (-not (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue)) { break }
}

if (-not $publicUrl) {
  Write-Error "No se pudo obtener la URL del túnel. Revisa $errLog"
  exit 1
}

Write-Host ''
Write-Host '==================================================================' -ForegroundColor Cyan
Write-Host '  AlohaWin está en línea:' -ForegroundColor Cyan
Write-Host "  $publicUrl" -ForegroundColor White
Write-Host '==================================================================' -ForegroundColor Cyan
Write-Host ''
Write-Host 'En el iPhone: abre la URL en Safari y usa Compartir > Añadir a pantalla de inicio.'
Write-Host "Este túnel depende de esta PC y de la API en el puerto $Port."
Write-Host 'Detenerlo:  .\tools\start-tunnel.ps1 -Stop'
Write-Host ''
