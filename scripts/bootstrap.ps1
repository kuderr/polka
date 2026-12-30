$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $root
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {throw 'Node.js 24 LTS is required.'}
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    $tools = Join-Path $root '.tools'
    New-Item -ItemType Directory -Force -Path $tools | Out-Null
    $env:CARGO_HOME = Join-Path $tools 'cargo'
    $env:RUSTUP_HOME = Join-Path $tools 'rustup'
    $exe = Join-Path $tools 'rustup-init.exe'
    if (-not (Test-Path -LiteralPath "$env:CARGO_HOME\bin\cargo.exe")) {
        $url = 'https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe'
        if (-not (Test-Path -LiteralPath $exe)) {Invoke-WebRequest -Uri $url -OutFile $exe}
        $expected = ((Invoke-RestMethod -Uri "$url.sha256") -split '\s+')[0]
        if ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ne $expected) {throw 'rustup checksum mismatch'}
        & $exe -y --no-modify-path --default-toolchain stable --profile minimal --component rustfmt
        if ($LASTEXITCODE) {throw 'Failed to prepare Rust'}
    }
}
. "$PSScriptRoot/env.ps1"
npm.cmd ci --no-fund --no-audit
if ($LASTEXITCODE) {throw 'npm ci failed'}
cargo --version
