# Exercise the exact NSIS hook in a standalone program with no install, files,
# registry keys, app windows, or access to a user's Polka instance.
param([string]$Compiler)
$ErrorActionPreference='Stop'
if (!$Compiler) {
    $compilerFile = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'tauri/NSIS-*/makensis.exe') -File |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (!$compilerFile) { throw 'Build the NSIS bundle first or specify -Compiler.' }
    $Compiler = $compilerFile.FullName
}
$source = (Resolve-Path "$PSScriptRoot/../src-tauri/installer-hooks.nsh").Path
$identity = 'polka-test-' + [guid]::NewGuid().ToString('N')
$work = Join-Path ([IO.Path]::GetTempPath()) $identity
$null = New-Item -ItemType Directory -Path $work
$script = Join-Path $work 'probe.nsi'
$binary = Join-Path $work 'probe.exe'
$body = @'
Unicode true
RequestExecutionLevel user
OutFile "probe.exe"
Name "Polka installation check"
!include MUI2.nsh
!include FileFunc.nsh
!define POLKA_APP_ID "@ID@"
!define BUNDLEID "@ID@"
!include "@HOOK@"
; /P and /UPDATE must stop in .onGUIInit when busy. If they reach the
; first page, return a distinct status before showing it or running Section.
Function PolkaReachedPage
  SetErrorLevel 77
  Quit
FunctionEnd
!define MUI_PAGE_CUSTOMFUNCTION_PRE PolkaReachedPage
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "English"
Section
  !insertmacro NSIS_HOOK_PREINSTALL
  SetErrorLevel 0
SectionEnd
'@
function Test-PolkaInstallerGuard([string]$Mode, [int]$Expected, [Threading.Mutex]$ReleaseDuringWait) {
    $elapsed = [Diagnostics.Stopwatch]::StartNew()
    $process = Start-Process -FilePath $binary -ArgumentList $Mode -WorkingDirectory $work -PassThru -WindowStyle Hidden
    if ($ReleaseDuringWait) {
        if ($process.WaitForExit(500)) { throw "$Mode did not wait for Polka to exit." }
        $ReleaseDuringWait.Dispose()
    }
    if (!$process.WaitForExit(15000)) {
        $process.Kill()
        $process.WaitForExit()
        throw "NSIS probe hung in mode $Mode."
    }
    if ($process.ExitCode -ne $Expected) {
        throw "Expected status $Expected for $Mode, received $($process.ExitCode)."
    }
    if ($Mode -eq '/FROMPOLKA /P' -and $Expected -eq 1618 -and $elapsed.ElapsedMilliseconds -lt 4500) {
        throw 'Setup skipped the five-second grace period for an in-app update.'
    }
}
try {
    [IO.File]::WriteAllText($script, $body.Replace('@ID@',$identity).Replace('@HOOK@',$source), [Text.UTF8Encoding]::new($true))
    & $Compiler /V2 $script
    if ($LASTEXITCODE) { throw 'Could not compile installer test.' }
    Test-PolkaInstallerGuard '/S' 0
    $mutex = [Threading.Mutex]::new($false, "$identity-sim")
    try {
        foreach ($mode in '/S', '/P', '/UPDATE') { Test-PolkaInstallerGuard $mode 1618 }
        # /P avoids any interactive prompt. Simulate both a stuck instance
        # and a normal exit while setup waits for the last snapshot.
        Test-PolkaInstallerGuard '/FROMPOLKA /P' 1618
        Test-PolkaInstallerGuard '/FROMPOLKA /P' 77 $mutex
    } finally { $mutex.Dispose() }
    Test-PolkaInstallerGuard '/S' 0
    Test-PolkaInstallerGuard '/P' 77
    Test-PolkaInstallerGuard '/UPDATE' 77
    Test-PolkaInstallerGuard '/FROMPOLKA /P' 77
    Write-Output 'NSIS guard passed for /S, /P, /UPDATE and /FROMPOLKA /P with a held, released and absent mutex'
} finally {
    foreach ($file in @($script,$binary)) {
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file }
    }
    if (Test-Path -LiteralPath $work -PathType Container) { [IO.Directory]::Delete($work,$false) }
}
