# Windows hosted runners are administrators. WebView2 ignores environment
# overrides at high integrity. Exercise the exact portable build as a standard
# user, under its own profile, with no machine policy or registry changes.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:POLKA_TEST_RUNNER -ne 'github-hosted' -or !$IsWindows) {
    throw 'Only run on a disposable GitHub-hosted Windows worker.'
}

$name = 'PolkaUi' + [Guid]::NewGuid().ToString('N').Substring(0, 10)
$workspace = Join-Path $env:PUBLIC $name
$node = (Get-Command node.exe).Source
$secret = ConvertTo-SecureString ('Aa1!' + [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(36))) -AsPlainText -Force
$account = New-LocalUser -Name $name -Password $secret
try {
    $users = Get-LocalGroup -SID 'S-1-5-32-545'
    if ($account.SID -notin (Get-LocalGroupMember -Group $users).SID) {
        Add-LocalGroupMember -Group $users -Member $account
    }
    # Keep writable test data apart from the checkout and publishable artifacts.
    $null = New-Item -ItemType Directory -Path $workspace
    $access = Get-Acl -LiteralPath $workspace
    $rule = [Security.AccessControl.FileSystemAccessRule]::new(
        $account.SID, 'Modify', 'ContainerInherit, ObjectInherit', 'None', 'Allow')
    $access.AddAccessRule($rule)
    Set-Acl -LiteralPath $workspace -AclObject $access
    foreach ($sub in 'tests', 'src', 'node_modules', 'src-tauri/target/release', 'tmp', 'profile/AppData/Local', 'profile/AppData/Roaming') {
        $null = New-Item -ItemType Directory -Force -Path (Join-Path $workspace $sub)
    }
    Copy-Item -LiteralPath 'package.json', 'LICENSE' -Destination $workspace
    Copy-Item -LiteralPath 'tests/desktop.mjs', 'tests/fixture.mjs', 'tests/reader.mjs', 'tests/select-helpers.mjs', 'tests/windows-save.ps1' -Destination "$workspace/tests"
    Copy-Item -LiteralPath 'src/mcp.ts', 'src/i18n.ts' -Destination "$workspace/src"
    Copy-Item -LiteralPath 'src/locales' -Destination "$workspace/src" -Recurse
    Copy-Item -LiteralPath 'extension' -Destination $workspace -Recurse
    Copy-Item -LiteralPath 'node_modules/playwright-core' -Destination "$workspace/node_modules" -Recurse
    Copy-Item -LiteralPath 'build/packages/Polka-Setup.exe' -Destination "$workspace/Polka-Setup.exe"
    Copy-Item -LiteralPath 'build/packages/Polka.exe' -Destination "$workspace/src-tauri/target/release/polka.exe"
    Copy-Item -LiteralPath 'build/packages/server-windows.exe' -Destination "$workspace/src-tauri/target/release/polka-server.exe"
    # Pass the required probe settings directly to Node. Start-Process under
    # alternate credentials can start with just the new user's environment.
    @('GITHUB_ACTIONS=true', "POLKA_GUARD_TEST=$workspace\Polka-Setup.exe") |
        Set-Content -LiteralPath "$workspace\hosted.env" -Encoding utf8NoBOM
    $options = @{
        FilePath = $node
        ArgumentList = '--env-file=hosted.env tests/desktop.mjs --folder-picker'
        WorkingDirectory = $workspace
        Credential = [PSCredential]::new("$env:COMPUTERNAME\$name", $secret)
        LoadUserProfile = $true
        UseNewEnvironment = $true
        Environment = @{
            CARGO_TARGET_DIR = "$workspace\src-tauri\target"
            USERPROFILE = "$workspace\profile"
            LOCALAPPDATA = "$workspace\profile\AppData\Local"
            APPDATA = "$workspace\profile\AppData\Roaming"
            TEMP = "$workspace\tmp"
            TMP = "$workspace\tmp"
        }
        WindowStyle = 'Hidden'
        RedirectStandardOutput = "$workspace\out.log"
        RedirectStandardError = "$workspace\err.log"
        PassThru = $true
    }
    $process = Start-Process @options
    if (!$process.WaitForExit(300000)) { throw 'Windows UI check took longer than five minutes.' }
    $process.WaitForExit()
    Get-Content -LiteralPath "$workspace\out.log", "$workspace\err.log" -Encoding utf8
    if ($process.ExitCode -ne 0) { throw "Windows UI check exited with $($process.ExitCode)." }
    if (!(Select-String -LiteralPath "$workspace\out.log" -SimpleMatch 'FOLDER PASS' -Quiet)) {
        throw 'The native folder picker test did not run.'
    }
    if (!(Select-String -LiteralPath "$workspace\out.log" -SimpleMatch 'INSTALLER GUARD PASS' -Quiet)) {
        throw 'The pending edit and installer conflict test did not run.'
    }
}
finally {
    Remove-LocalUser -SID $account.SID
    $secret.Dispose()
}
