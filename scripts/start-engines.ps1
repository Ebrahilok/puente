# Starts whisper-server (port 8178) and llama-server (port 8179) with the models from setup-windows.ps1.
# Each opens in its own window; close the windows to stop them.
# -ac 768 makes whisper look at 15 s of audio instead of 30 s: about 2x faster with the same text
# (measured on an i7-10700F). Keep MAX_PHRASE_S below 15.
# -Whisper turbo: more accurate, but ~9 s per phrase on a CPU; only worth it with a GPU build.
param(
    [ValidateSet('small', 'turbo')] [string]$Whisper = 'small',
    # 6 threads leave cores free for a game running at the same time (8 was slower while gaming).
    [int]$Threads = [Math]::Min(6, [Math]::Max(1, [Environment]::ProcessorCount / 2))
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$models = Join-Path $root 'models'

function Find-Exe($name) {
    # Prefer the GPU (Vulkan) build when it is there: ~1.3 s per phrase instead of 2-12 s on a busy CPU.
    $f = Get-ChildItem (Join-Path $root 'engines') -Recurse -Filter $name | Sort-Object { $_.FullName -notmatch 'vulkan' } | Select-Object -First 1
    if (-not $f) { throw "$name not found: run scripts\setup-windows.ps1 first" }
    $f.FullName
}
function Find-Model($filter) {
    # Prefer the biggest (best) model that is downloaded.
    $f = Get-ChildItem $models -Filter $filter | Sort-Object Length -Descending | Select-Object -First 1
    if (-not $f) { throw "No $filter in models\: run scripts\setup-windows.ps1 first" }
    $f.FullName
}

$whisperExe = Find-Exe 'whisper-server.exe'
$llamaExe = Find-Exe 'llama-server.exe'
$wModel = Find-Model (@{ small = 'ggml-small*.bin'; turbo = 'ggml-large-v3-turbo*.bin' }[$Whisper])
# -nf: no retries on unsure results. -sns: no [music]-style tokens. --vad: skip clips without speech
# (measured: a 2 s noise clip took 28-35 s without it, 0.09 s with it).
$whisperExtra = @('-nf', '-sns')
$vad = Get-ChildItem $models -Filter 'ggml-silero-*.bin' | Select-Object -First 1
if ($vad) { $whisperExtra += @('--vad', '-vm', "`"$($vad.FullName)`"") } else { Write-Warning 'No voice detector model: run setup-windows.ps1 again. Noise can stall whisper.' }
$lModel = Find-Model '*.gguf'

# Two whisper servers: if one gets stuck on a clip, the other keeps captions flowing (WHISPER_URL lists both).
foreach ($port in 8178, 8181) {
    Start-Process $whisperExe -ArgumentList (@('-m', "`"$wModel`"", '--host', '127.0.0.1', '--port', $port, '-t', $Threads, '-nt', '-ac', '768') + $whisperExtra)
}
Start-Process $llamaExe -ArgumentList @('-m', "`"$lModel`"", '--host', '127.0.0.1', '--port', '8179', '-ngl', '99', '-c', '4096', '--alias', 'local')
Write-Host "whisper-server: $(Split-Path $wModel -Leaf) on http://127.0.0.1:8178 and :8181"
Write-Host "llama-server:   $(Split-Path $lModel -Leaf) on http://127.0.0.1:8179"
