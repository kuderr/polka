# Dot-source this file. The optional local toolchain stays in the project.
$PolkaRoot = Split-Path $PSScriptRoot -Parent
$PolkaTools = Join-Path $PolkaRoot '.tools'
if (Test-Path -LiteralPath (Join-Path $PolkaTools 'cargo/bin/cargo.exe')) {
    $env:CARGO_HOME = Join-Path $PolkaTools 'cargo'
    $env:RUSTUP_HOME = Join-Path $PolkaTools 'rustup'
    $env:PATH = "$env:CARGO_HOME\bin;$env:PATH"
} elseif (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw 'Install Rust or run .\scripts\bootstrap.ps1 first.'
}
if (-not $env:CARGO_BUILD_JOBS) { $env:CARGO_BUILD_JOBS = '4' }
