# Run only on a fresh hosted runner. Never replace a local installation.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:POLKA_TEST_RUNNER -ne 'github-hosted' -or !$IsWindows) {
    throw 'This test installs Polka on a disposable GitHub-hosted Windows runner only.'
}

function Get-PolkaWebViewVersion {
    $product = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    foreach ($base in 'HKLM:\SOFTWARE\WOW6432Node', 'HKCU:\Software') {
        $key = "$base\Microsoft\EdgeUpdate\Clients\$product"
        $pv = Get-ItemPropertyValue -LiteralPath $key -Name pv -ErrorAction SilentlyContinue
        if ($pv -and [version]$pv -gt [version]'0.0.0.0') { return $pv }
    }
}

$installer = (Resolve-Path -LiteralPath 'build/packages/Polka-Setup.exe').Path
$portable = (Resolve-Path -LiteralPath 'build/packages/Polka.exe').Path
$installed = Join-Path $env:LOCALAPPDATA 'Polka\polka.exe'
if ((Test-Path -LiteralPath $installed) -or (Get-Process -Name polka -ErrorAction SilentlyContinue)) {
    throw 'Polka is already installed or running.'
}
$expected = [version](Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
$before = (Get-FileHash -LiteralPath $portable -Algorithm SHA256).Hash

$version = Get-PolkaWebViewVersion
Write-Host "WebView2 before setup: $($version ?? 'not detected')"
$setup = Start-Process -FilePath $installer -ArgumentList '/S' -WindowStyle Hidden -PassThru
if (!$setup.WaitForExit(240000)) { throw 'NSIS setup timed out.' }
if ($setup.ExitCode -ne 0) { throw "NSIS setup returned $($setup.ExitCode)." }
if (!(Test-Path -LiteralPath $installed)) { throw 'No executable in the installation directory.' }
if ((Get-FileHash -LiteralPath $portable -Algorithm SHA256).Hash -ne $before) {
    throw 'The separate portable binary changed during setup.'
}
$version = Get-PolkaWebViewVersion
if (!$version) { throw 'WebView2 not found after setup.' }
Write-Host "Windows setup installed Polka. WebView2 $version"
foreach ($app in $installed, $portable) {
    # Match the three PE version fields queried by windows_instance.rs.
    $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($app)
    $actual = [version]::new($info.FileMajorPart, $info.FileMinorPart, $info.FileBuildPart)
    if ($actual -ne $expected) { throw "Expected Polka $expected at $app. Found $actual." }
    $env:POLKA_TEST_EXE = $app
    Write-Host "Verifying Polka $actual at $app"
    python tests/packaged.py
}
