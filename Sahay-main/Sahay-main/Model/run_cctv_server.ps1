$ErrorActionPreference = 'Stop'
$serverRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$python = Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $serverRoot))) '.venv-cctv\Scripts\python.exe'

if (-not (Test-Path -LiteralPath $python)) {
  throw "CCTV virtual environment not found. Create .venv-cctv and install requirements-cctv.txt first."
}

Set-Location -LiteralPath $serverRoot
& $python cctv_server.py
