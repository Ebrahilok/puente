# Starts whisper-server (port 8178) and llama-server (port 8179) with the models from setup-windows.ps1.
# Each opens in its own window; close the windows to stop them.
param([int]$Threads = [Math]::Max(1, [Environment]::ProcessorCount / 2))
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$models = Join-Path $root 'models'

function Find-Exe($name) {
    $f = Get-ChildItem (Join-Path $root 'engines') -Recurse -Filter $name | Select-Object -First 1
    if (-not $f) { throw "$name not found: run scripts\setup-windows.ps1 first" }
    $f.FullName
}
function Find-Model($filter) {
    # Prefer the biggest (best) model that is downloaded.
    $f = Get-ChildItem $models -Filter $filter | Sort-Object Length -Descending | Select-Object -First 1
    if (-not $f) { throw "No $filter in models\: run scripts\setup-windows.ps1 first" }
    $f.FullName
}

$whisper = Find-Exe 'whisper-server.exe'
$llama = Find-Exe 'llama-server.exe'
$wModel = Find-Model 'ggml-*.bin'
$lModel = Find-Model '*.gguf'

Start-Process $whisper -ArgumentList @('-m', "`"$wModel`"", '--host', '127.0.0.1', '--port', '8178', '-t', $Threads, '-nt')
Start-Process $llama -ArgumentList @('-m', "`"$lModel`"", '--host', '127.0.0.1', '--port', '8179', '-ngl', '99', '-c', '4096', '--alias', 'local')
Write-Host "whisper-server: $(Split-Path $wModel -Leaf) on http://127.0.0.1:8178"
Write-Host "llama-server:   $(Split-Path $lModel -Leaf) on http://127.0.0.1:8179"
