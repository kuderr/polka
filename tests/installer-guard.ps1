# Exercise the production hooks in a temporary standalone NSIS probe. No real
# installer, registry writes, clipboard or access to a user's Polka instance.
# On a disposable Windows desktop, add -Interactive for Retry and Cancel.
# -CheckOnly prepares both scripts and compiles the dialog helper without
# loading a Windows DLL or invoking makensis. It also works on macOS and Linux.
# -CompileOnly also builds both EXEs without starting either one.
param([string]$Compiler, [switch]$Interactive, [switch]$CheckOnly, [switch]$CompileOnly)
$ErrorActionPreference='Stop'
$windowsHost = [Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT
if (!$CheckOnly -and !$CompileOnly -and !$windowsHost) {
    throw 'Windows is required. Use -CheckOnly or -CompileOnly on other systems.'
}
$verbosity = '/V2'
if (!$windowsHost) {
    $verbosity = '-V2'
    if ($CompileOnly -and !$Compiler) { $Compiler = (Get-Command makensis -CommandType Application).Source }
}
if (!$CheckOnly -and !$Compiler) {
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
$uninstallerPath = Join-Path $work 'probe-uninstall.exe'
$targetDir = Join-Path $work 'New installed'
$targetBinary = Join-Path $targetDir 'Polka.exe'
$oldSource = Join-Path $work 'portable.nsi'
$oldDir = Join-Path $work 'Portable 1.3'
$oldBinary = Join-Path $oldDir 'Polka.exe'
$ready = Join-Path $oldDir 'ready'
$quit = Join-Path $oldDir 'quit'
$saved = Join-Path $oldDir 'saved'
$oldProcess = $null
$body = @'
Unicode true
RequestExecutionLevel user
OutFile "probe.exe"
Name "Polka installation check"
VIProductVersion "1.4.0.0"
VIAddVersionKey "ProductName" "Polka fixture"
VIAddVersionKey "FileDescription" "New installation fixture"
VIAddVersionKey "FileVersion" "1.4.0.0"
VIAddVersionKey "LegalCopyright" "Polka test"
!include MUI2.nsh
!include FileFunc.nsh
!include "Win\RestartManager.nsh"
!define POLKA_APP_ID "@ID@"
!define BUNDLEID "@ID@"
!include "@HOOK@"
; Match Tauri's definition order. The target is not known at GUI init.
!define MAINBINARYNAME "Polka"
Function .onInit
  StrCpy $INSTDIR "$EXEDIR\New installed"
FunctionEnd
; /P and /UPDATE must stop in .onGUIInit when busy. If they reach the
; first page, return a distinct status before showing it or running Section.
Function PolkaReachedPage
  ; Simulate a portable app starting after .onGUIInit but before copying.
  ${GetParameters} $0
  ${GetOptions} $0 "/LATE" $1
  IfErrors polka_page
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "@ID@-sim") p .r0'
  !insertmacro NSIS_HOOK_PREINSTALL
  polka_page:
  SetErrorLevel 77
  Quit
FunctionEnd
!define MUI_PAGE_CUSTOMFUNCTION_PRE PolkaReachedPage
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "English"
Section
  !insertmacro NSIS_HOOK_PREINSTALL
  IfFileExists "$EXEDIR\probe-uninstall.exe" +2
  WriteUninstaller "$EXEDIR\probe-uninstall.exe"
  SetErrorLevel 0
SectionEnd
Section Uninstall
  ; Use the target NSIS received from _?=, as in the actual uninstaller.
  IfFileExists "$INSTDIR\Polka.exe" +3
  SetErrorLevel 78
  Quit
  !insertmacro NSIS_HOOK_PREUNINSTALL
  SetErrorLevel 0
SectionEnd
'@
# The fake portable copy keeps a draft in memory until a cooperative exit.
# No production identifier or executable path is passed to the probe.
$portable = @'
Unicode true
RequestExecutionLevel user
SilentInstall silent
Name "Polka fixture"
OutFile "Portable 1.3\Polka.exe"
VIProductVersion "1.3.0.0"
VIAddVersionKey "ProductName" "Polka fixture"
VIAddVersionKey "FileDescription" "Old portable copy fixture"
VIAddVersionKey "FileVersion" "1.3.0.0"
VIAddVersionKey "LegalCopyright" "Polka test"
Section
  StrCpy $2 "pending-@ID@"
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "@ID@-sim") p .r0 ?e'
  Pop $1
  StrCmp $0 0 failed
  StrCmp $1 183 failed
  FileOpen $1 "$EXEDIR\ready" w
  FileClose $1
  StrCpy $3 1200
  wait_for_quit:
    IfFileExists "$EXEDIR\quit" save
    IntOp $3 $3 - 1
    IntCmp $3 0 failed
    Sleep 50
    Goto wait_for_quit
  save:
    FileOpen $1 "$EXEDIR\saved" w
    FileWrite $1 "$2"
    FileClose $1
    System::Call 'kernel32::CloseHandle(p r0)'
    SetErrorLevel 0
    Quit
  failed:
    SetErrorLevel 2
SectionEnd
'@
function Test-PolkaInstallerGuard([string]$Mode, [int]$Expected, [Threading.Mutex]$ReleaseDuringWait, [switch]$Uninstall) {
    $elapsed = [Diagnostics.Stopwatch]::StartNew()
    $target = $binary
    if ($Uninstall) {
        # Keep the no-op uninstaller in this process so its exit code is observable.
        $target = $uninstallerPath
        $Mode = "$Mode _?=$targetDir"
    }
    if (!(Test-Path -LiteralPath $target -PathType Leaf)) { throw "Missing NSIS probe $target." }
    Write-Output "NSIS probe $(Split-Path -Leaf $target) $Mode (expected $Expected)"
    $process = Start-Process -FilePath $target -ArgumentList $Mode -WorkingDirectory $work -PassThru -WindowStyle Hidden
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
    $null = New-Item -ItemType Directory -Path $oldDir, $targetDir
    $encoding = [Text.UTF8Encoding]::new($true)
    [IO.File]::WriteAllText($script, $body.Replace('@ID@',$identity).Replace('@HOOK@',$source), $encoding)
    [IO.File]::WriteAllText($oldSource, $portable.Replace('@ID@',$identity), $encoding)
    if ($Interactive -or $CheckOnly -or $CompileOnly) {
        . "$PSScriptRoot/installer-dialog.ps1"
    }
    if ($CheckOnly -or $CompileOnly) {
        foreach ($probe in $script, $oldSource) {
            $content = [IO.File]::ReadAllText($probe)
            if (!$content.Contains($identity) -or $content -match '@ID@|@HOOK@|local\.polka\.library') {
                throw 'The generated probe identifier is not isolated.'
            }
        }
        if ($CheckOnly) {
            Write-Output 'Prepared two isolated scripts and compiled the dialog helper. No Windows binaries ran.'
            return
        }
    }
    & $Compiler $verbosity $script
    if ($LASTEXITCODE) { throw 'Could not compile installer test.' }
    & $Compiler $verbosity $oldSource
    if ($LASTEXITCODE) { throw 'Could not compile portable fixture.' }
    Copy-Item -LiteralPath $binary -Destination $targetBinary
    $initialHash = (Get-FileHash -LiteralPath $targetBinary -Algorithm SHA256).Hash
    if ($CompileOnly) {
        foreach ($built in $binary, $oldBinary, $targetBinary) {
            if (!(Test-Path -LiteralPath $built -PathType Leaf)) { throw 'Missing NSIS probe.' }
        }
        Write-Output 'Compiled the installer, uninstaller and old portable fixture. No Windows binaries ran.'
        return
    }
    if ([Diagnostics.FileVersionInfo]::GetVersionInfo($targetBinary).FileVersion -ne '1.4.0.0') {
        throw 'Unexpected target fixture version.'
    }
    Test-PolkaInstallerGuard '/S' 0
    Test-PolkaInstallerGuard '/S' 0 -Uninstall
    Test-PolkaInstallerGuard '/P /LATE' 1618
    # This file owner has no desktop singleton. Neither hook may request
    # shutdown, replace the file or continue while the handle remains open.
    $locked = [IO.File]::Open($targetBinary, 'Open', 'Read', 'None')
    try {
        Test-PolkaInstallerGuard '/S' 1618
        Test-PolkaInstallerGuard '/S /UPDATE' 1618 -Uninstall
    } finally { $locked.Dispose() }
    Test-PolkaInstallerGuard '/S' 0
    $mutex = [Threading.Mutex]::new($false, "$identity-sim")
    try {
        foreach ($mode in '/S', '/P', '/UPDATE') { Test-PolkaInstallerGuard $mode 1618 }
        Test-PolkaInstallerGuard '/S /UPDATE' 1618 -Uninstall
        # /P avoids any interactive prompt. Simulate both a stuck instance
        # and a normal exit while setup waits for the last snapshot.
        Test-PolkaInstallerGuard '/FROMPOLKA /P' 1618
        Test-PolkaInstallerGuard '/FROMPOLKA /P' 77 $mutex
    } finally { $mutex.Dispose() }
    Test-PolkaInstallerGuard '/S' 0
    Test-PolkaInstallerGuard '/P' 77
    Test-PolkaInstallerGuard '/UPDATE' 77
    Test-PolkaInstallerGuard '/FROMPOLKA /P' 77
    $oldProcess = Start-Process -FilePath $oldBinary -WorkingDirectory $oldDir -PassThru -WindowStyle Hidden
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while (!(Test-Path -LiteralPath $ready)) {
        if ($oldProcess.HasExited -or $timer.ElapsedMilliseconds -gt 10000) { throw 'No portable fixture.' }
        Start-Sleep -Milliseconds 50
    }
    $running = $oldProcess.MainModule
    if ($running.FileName -ne $oldBinary -or $running.FileVersionInfo.FileVersion -ne '1.3.0.0') {
        throw 'Unexpected portable fixture path or version.'
    }
    Test-PolkaInstallerGuard '/S' 1618
    Test-PolkaInstallerGuard '/S' 1618 -Uninstall
    if ($Interactive) {
        Invoke-PolkaGuardPrompt -Probe $binary -Expected 1602
        Invoke-PolkaGuardPrompt -Probe $binary -Expected 1602 -FromPolka
    }
    if ($oldProcess.HasExited -or (Test-Path -LiteralPath $saved)) { throw 'Setup interrupted the draft.' }
    $finish = {
        [IO.File]::WriteAllText($quit, '')
        if (!$oldProcess.WaitForExit(5000) -or $oldProcess.ExitCode -ne 0 -or
            [IO.File]::ReadAllText($saved) -ne "pending-$identity") {
            throw 'The portable fixture did not save its pending edit on exit.'
        }
    }
    if ($Interactive) {
        Invoke-PolkaGuardPrompt -Probe $binary -Expected 77 -BeforeRetry $finish
        Write-Output 'Manual Cancel and Retry passed without losing the portable draft.'
    } else {
        & $finish
    }
    Test-PolkaInstallerGuard '/S' 0
    Test-PolkaInstallerGuard '/S /UPDATE' 0 -Uninstall
    if ((Get-FileHash -LiteralPath $targetBinary -Algorithm SHA256).Hash -ne $initialHash) {
        throw 'The target executable changed in the guard-only probe.'
    }
    Write-Output 'NSIS install and uninstall hooks passed for held, late, released and absent instances.'
} finally {
    if ($oldProcess -and !$oldProcess.HasExited) {
        [IO.File]::WriteAllText($quit, '')
        if (!$oldProcess.WaitForExit(5000)) { throw 'Portable probe is still running.' }
    }
    foreach ($file in @($ready,$quit,$saved,$oldBinary,$oldSource,$script,$binary,$uninstallerPath,$targetBinary)) {
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file }
    }
    if (Test-Path -LiteralPath $targetDir -PathType Container) { [IO.Directory]::Delete($targetDir,$false) }
    if (Test-Path -LiteralPath $oldDir -PathType Container) { [IO.Directory]::Delete($oldDir,$false) }
    if (Test-Path -LiteralPath $work -PathType Container) { [IO.Directory]::Delete($work,$false) }
}
