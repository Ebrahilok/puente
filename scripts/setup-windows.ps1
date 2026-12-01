# Downloads the local engines and models into engines\ and models\ (both git-ignored).
#   powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1 [-Whisper small|turbo] [-Llm gemma|qwen] [-Gpu vulkan|cuda|cpu]
# whisper.cpp: official builds are CPU or CUDA (NVIDIA) only, so for Vulkan (AMD, Intel, NVIDIA) we use the build from
# AMD's Lemonade project (github.com/lemonade-sdk/whisper.cpp-rocm). llama.cpp: official Vulkan build.
param(
    [ValidateSet('small', 'turbo')] [string]$Whisper = 'small',
    [ValidateSet('gemma', 'qwen')] [string]$Llm = 'gemma',
    [ValidateSet('vulkan', 'cuda', 'cpu')] [string]$Gpu = 'vulkan'
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path $PSScriptRoot -Parent
$engines = Join-Path $root 'engines'
$models = Join-Path $root 'models'
New-Item -ItemType Directory -Force $engines, $models | Out-Null

function Get-ReleaseAsset($repo, $pattern) {
    # Newest release that has a matching asset (some tags are published without binaries).
    $releases = Invoke-RestMethod "https://api.github.com/repos/$repo/releases?per_page=10" -Headers @{ 'User-Agent' = 'puente-setup' }
    foreach ($r in $releases) {
        $a = $r.assets | Where-Object { $_.name -match $pattern } | Select-Object -First 1
        if ($a) { return $a }
    }
    throw "No release asset matching $pattern in $repo"
}

function Install-Zip($asset, $dir) {
    if (Test-Path $dir) { Write-Host "  already there: $dir"; return }
    $zip = Join-Path $env:TEMP $asset.name
    Write-Host "  downloading $($asset.name) ($([math]::Round($asset.size / 1MB)) MB)"
    Invoke-WebRequest $asset.browser_download_url -OutFile $zip
    Expand-Archive $zip $dir -Force
    Remove-Item $zip
}

function Install-File($url, $path) {
    if (Test-Path $path) { Write-Host "  already there: $path"; return }
    Write-Host "  downloading $(Split-Path $path -Leaf)"
    Invoke-WebRequest $url -OutFile "$path.part"
    Move-Item "$path.part" $path
}

Write-Host 'whisper.cpp (speech to text)'
switch ($Gpu) {
    'vulkan' { Install-Zip (Get-ReleaseAsset 'lemonade-sdk/whisper.cpp-rocm' '^whisper-v[\d.]+-windows-vulkan-x64\.zip$') (Join-Path $engines 'whisper-vulkan') }
    'cuda'   { Install-Zip (Get-ReleaseAsset 'ggml-org/whisper.cpp' '^whisper-bin-win-cuda-12.*-x64\.zip$') (Join-Path $engines 'whisper') }
    'cpu'    { Install-Zip (Get-ReleaseAsset 'ggml-org/whisper.cpp' '^whisper-bin-x64\.zip$') (Join-Path $engines 'whisper') }
}

Write-Host 'llama.cpp (translation)'
$lPattern = switch ($Gpu) { 'vulkan' { '^llama-b\d+-bin-win-vulkan-x64\.zip$' } 'cuda' { '^llama-b\d+-bin-win-cuda-12.*-x64\.zip$' } 'cpu' { '^llama-b\d+-bin-win-cpu-x64\.zip$' } }
Install-Zip (Get-ReleaseAsset 'ggml-org/llama.cpp' $lPattern) (Join-Path $engines 'llama')

Write-Host 'models'
$wModel = @{ small = 'ggml-small-q5_1.bin'; turbo = 'ggml-large-v3-turbo-q5_0.bin' }[$Whisper]
Install-File "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$wModel" (Join-Path $models $wModel)
# Silero voice detector: skips audio with no speech. Without it, whisper can loop for 30 s on a 2 s clip of noise.
Install-File 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin' (Join-Path $models 'ggml-silero-v5.1.2.bin')
$lUrl = @{
    gemma = 'https://huggingface.co/unsloth/gemma-3-4b-it-GGUF/resolve/main/gemma-3-4b-it-Q4_K_M.gguf'
    qwen  = 'https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf'
}[$Llm]
Install-File $lUrl (Join-Path $models (Split-Path $lUrl -Leaf))

Write-Host "`nDone. Start the servers with: powershell -ExecutionPolicy Bypass -File scripts\start-engines.ps1"
