#Requires -Version 5.1
# Offline by default. -Live uses GitHub releases and the Codex CLI in a disposable profile.
param([switch]$Live)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$installer = Join-Path $PSScriptRoot '..\site\install.ps1'
$temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$root = Join-Path $temp ('polka-install-test-' + [guid]::NewGuid().ToString('N'))
$profilePaths = @{
    USERPROFILE = $root
    HOME = $root
    APPDATA = Join-Path $root 'Roaming'
    LOCALAPPDATA = Join-Path $root ("User's files " + [char]0x041F + [char]0x2019)
    CODEX_HOME = Join-Path $root 'Codex'
    POLKA_DATA = Join-Path $root 'Library'
    TEMP = Join-Path $root 'Temp'
    TMP = Join-Path $root 'Temp'
}
$previous = @{}
$destination = Join-Path $profilePaths.LOCALAPPDATA 'PolkaMCP\bin'
$exe = Join-Path $destination 'polka-server.exe'
$marker = Join-Path $destination 'polka-server.sha256'
$fixture = Join-Path $root 'server.zip'
$member = 'windows-x64/Polka-Server.exe'
$releaseUrl = 'https://github.com/kuderr/polka/releases'
$mock = @{
    Base = "$releaseUrl/latest/download"
    Requests = 0
    Lists = 0
    Adds = 0
    List = '[]'
    Fail = ''
    NextList = ''
    Expected = $exe
}

function Assert-PolkaInstall($Condition, [string]$Message) {
    if (!$Condition) { throw $Message }
}

function Set-PolkaFixture([string]$Content, [string[]]$Names = @($member)) {
    [IO.File]::Delete($fixture)
    $file = [IO.Compression.ZipFile]::Open($fixture, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($name in $Names + @('other.exe', '../outside.txt', 'linux-x64/Polka-Server')) {
            $entry = $file.CreateEntry($name)
            $stream = $entry.Open()
            try {
                $bytes = [Text.Encoding]::ASCII.GetBytes($Content)
                $stream.Write($bytes, 0, $bytes.Length)
            } finally { $stream.Dispose() }
        }
    } finally { $file.Dispose() }
    $digest = (Get-FileHash -LiteralPath $fixture -Algorithm SHA256).Hash.ToLowerInvariant()
    $mock.Manifest = "$digest  Polka.exe`n$digest  Polka-Server.zip`n"
}

function Invoke-PolkaMockRequest {
    [CmdletBinding()]
    param([string]$Uri, [string]$OutFile, [switch]$UseBasicParsing, [int]$TimeoutSec)
    $mock.Requests++
    if (!$UseBasicParsing -or !$TimeoutSec -or $mock.Fail -eq 'download') { throw 'Mock download failed' }
    if ($Uri -ceq "$($mock.Base)/SHA256SUMS.txt") {
        [IO.File]::WriteAllText($OutFile, $mock.Manifest, [Text.Encoding]::ASCII)
    } elseif ($Uri -ceq "$($mock.Base)/Polka-Server.zip") {
        [IO.File]::Copy($fixture, $OutFile)
    } else {
        throw 'Unexpected release URL'
    }
}

function Invoke-PolkaMockCodex {
    $global:LASTEXITCODE = 0
    if (($args -join ' ') -ceq 'mcp list --json') {
        $mock.Lists++
        if ($mock.Fail -eq 'list') { $global:LASTEXITCODE = 1 }
        Write-Output $mock.List
        if ($mock.NextList) {
            $mock.List = $mock.NextList
            $mock.NextList = ''
        }
        return
    }
    $mock.Adds++
    if ($args.Count -ne 6 -or ($args[0..3] -join ' ') -cne 'mcp add polka --' -or
        $args[4] -cne $mock.Expected -or $args[5] -cne '--mcp') { throw 'Unexpected Codex command' }
    if ($mock.Fail -eq 'add') { $global:LASTEXITCODE = 1 }
    Write-Output 'mock-private-value'
}

function Invoke-PolkaTest([hashtable]$Options = @{}, [string]$Failure = '') {
    $message = ''
    $output = ''
    try {
        $output = (& $installer @Options *>&1) -join [Environment]::NewLine
    } catch { $message = $_.Exception.Message }
    Assert-PolkaInstall (($output + $message) -notmatch 'mock-private-value') 'Codex output leaked.'
    if ($Failure) {
        Assert-PolkaInstall ($message -like "*$Failure*") "Expected $Failure. Received $message"
    } elseif ($message) { throw $message }
    return $output
}

function Assert-PolkaFiles([string]$Content) {
    Assert-PolkaInstall ([IO.File]::ReadAllText($exe) -ceq $Content) 'Wrong executable contents.'
    $actual = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
    Assert-PolkaInstall ($actual -eq [IO.File]::ReadAllText($marker)) 'Wrong executable receipt.'
    $files = @(Get-ChildItem -LiteralPath $destination -Force)
    Assert-PolkaInstall ($files.Count -eq 3) 'Temporary files or unexpected ZIP members remain.'
    Assert-PolkaInstall (![IO.File]::Exists((Join-Path $destination 'outside.txt'))) 'Unexpected extraction.'
    Assert-PolkaInstall ([IO.File]::ReadAllText($unrelated) -ceq 'untouched') 'Unrelated file changed.'
}

function Test-PolkaRelease {
    $config = Join-Path $env:CODEX_HOME 'config.toml'
    $other = '[mcp_servers.neighbor]' + "`n" + 'command = "other.exe"' + "`n" + 'args = ["--stdio"]' + "`n"
    [IO.File]::WriteAllText($config, $other)
    $list = (& codex mcp list --json) | Out-String | ConvertFrom-Json
    Assert-PolkaInstall ($LASTEXITCODE -eq 0 -and @($list).Count -eq 1 -and $list.name -ceq 'neighbor') 'Wrong Codex profile.'
    $null = & $installer
    Assert-PolkaInstall ([IO.File]::ReadAllText($config) -ceq $other) 'Default install changed Codex.'
    $digest = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
    Assert-PolkaInstall ($digest -eq [IO.File]::ReadAllText($marker)) 'Wrong release executable receipt.'
    $request = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"installer","version":"1"}}}'
    $reply = $request | & $exe --mcp | ConvertFrom-Json
    Assert-PolkaInstall ($LASTEXITCODE -eq 0 -and $reply.result.serverInfo.name -ceq 'polka') 'MCP initialization failed.'
    $stamp = [IO.File]::GetLastWriteTimeUtc($exe)
    $null = & $installer -Client codex -Version $reply.result.serverInfo.version
    $registered = [IO.File]::ReadAllText($config)
    $message = & $installer -Client codex
    Assert-PolkaInstall ($message -match 'left unchanged') 'Expected a notice about an existing registration.'
    Assert-PolkaInstall ([IO.File]::GetLastWriteTimeUtc($exe) -eq $stamp) 'Reinstalled identical executable.'
    Assert-PolkaInstall ([IO.File]::ReadAllText($config) -ceq $registered) 'Rewrote an existing registration.'
    $list = (& codex mcp list --json) | Out-String | ConvertFrom-Json
    $neighbor = $list | Where-Object { $_.name -ceq 'neighbor' }
    $polka = $list | Where-Object { $_.name -ceq 'polka' }
    Assert-PolkaInstall ($LASTEXITCODE -eq 0 -and @($list).Count -eq 2 -and
        $neighbor.transport.command -ceq 'other.exe' -and $neighbor.transport.args[0] -ceq '--stdio') 'Changed another server.'
    Assert-PolkaInstall ($polka.transport.command -ceq $exe -and
        $polka.transport.args.Count -eq 1 -and $polka.transport.args[0] -ceq '--mcp') 'Wrong registered command.'
    Write-Output "WINDOWS LIVE INSTALL PASS on PowerShell $($PSVersionTable.PSVersion), Polka $($reply.result.serverInfo.version), SHA256 $digest"
}

[void][IO.Directory]::CreateDirectory($root)
Push-Location -LiteralPath $root
try {
    foreach ($key in $profilePaths.Keys) {
        [void][IO.Directory]::CreateDirectory($profilePaths[$key])
        $previous[$key] = [Environment]::GetEnvironmentVariable($key)
        [Environment]::SetEnvironmentVariable($key, $profilePaths[$key])
    }
    if ($Live) {
        Test-PolkaRelease
        return
    }
    Set-Alias -Name Invoke-WebRequest -Value Invoke-PolkaMockRequest -Scope Script
    Set-Alias -Name codex -Value Invoke-PolkaMockCodex -Scope Script
    [void][IO.Directory]::CreateDirectory($destination)
    $unrelated = Join-Path $destination 'my-file.txt'
    [IO.File]::WriteAllText($unrelated, 'untouched')
    foreach ($invalid in 'v1.2.3', '1.2', '1.02.3', '1.2.3/../x', '1.2.3?x', "1.2.3`n", 'LATEST') {
        $null = Invoke-PolkaTest @{ Version = $invalid } 'Use -Version'
    }
    foreach ($invalid in 'bin', 'C:relative', 'C:\bad:stream', '\\example\bin') {
        $null = Invoke-PolkaTest @{ InstallDir = $invalid } 'local absolute path'
    }
    [IO.File]::WriteAllText($exe, 'foreign')
    $null = Invoke-PolkaTest @{} 'unmanaged'
    Assert-PolkaInstall ([IO.File]::ReadAllText($exe) -ceq 'foreign') 'Unmanaged file overwritten.'
    [IO.File]::Delete($exe)
    Assert-PolkaInstall ($mock.Requests -eq 0) 'Unexpected network request.'

    Set-PolkaFixture 'first'
    $result = Invoke-PolkaTest
    Assert-PolkaInstall ($result.Contains("codex mcp add polka '--' '") -and
        $result.Contains("User''s files") -and $result.Contains(([string][char]0x2019 * 2)) -and
        $result.Contains('--mcp')) 'Missing PowerShell registration command.'
    $stamp = [IO.File]::GetLastWriteTimeUtc($marker)
    $null = Invoke-PolkaTest
    Assert-PolkaInstall ([IO.File]::GetLastWriteTimeUtc($marker) -eq $stamp) 'Reinstalled identical bytes.'
    Assert-PolkaInstall ($mock.Lists -eq 0 -and $mock.Adds -eq 0) 'Default install called Codex.'
    Assert-PolkaFiles 'first'

    $mock.Fail = 'download'
    $null = Invoke-PolkaTest @{} 'Could not download'
    $mock.Fail = ''
    $good = $mock.Manifest
    $mock.Manifest = 'a' * (1MB + 1)
    $null = Invoke-PolkaTest @{} 'Unexpected size'
    foreach ($invalid in '', ($good + $good), 'invalid  Polka-Server.zip', ($good + 'broken  Polka-Server.zip')) {
        $mock.Manifest = $invalid
        $null = Invoke-PolkaTest @{} 'exactly one SHA-256'
    }
    $mock.Manifest = $good
    [IO.File]::WriteAllText($fixture, 'not even a zip file')
    $null = Invoke-PolkaTest @{} 'does not match'
    Set-PolkaFixture 'missing' @('windows-x64/Fake.exe')
    $null = Invoke-PolkaTest @{} 'exactly one Windows server'
    Set-PolkaFixture 'duplicate' @($member, $member)
    $null = Invoke-PolkaTest @{} 'exactly one Windows server'
    Assert-PolkaFiles 'first'

    Set-PolkaFixture 'first'
    $client = @{ Client = 'codex' }
    $different = '[{"name":"polka","transport":{"type":"http","url":"mock-private-value"}}]'
    $mock.List = $different
    $message = Invoke-PolkaTest $client
    Assert-PolkaInstall ($message -match 'left unchanged') 'No notice about an existing entry.'
    $count = $mock.Requests
    foreach ($invalid in 'mock-private-value', '[null]', '[{}]') {
        $mock.List = $invalid
        $null = Invoke-PolkaTest $client 'Cannot read'
    }
    $mock.Fail = 'list'
    $null = Invoke-PolkaTest $client 'Codex CLI failed'
    Assert-PolkaInstall ($mock.Requests -eq $count) 'Changed an install before checking Codex.'
    $mock.Fail = ''
    $mock.List = '[]'
    $unsafe = Join-Path $root 'bin&test'
    $null = Invoke-PolkaTest @{ Client = 'codex'; InstallDir = $unsafe } 'command wrapper'
    $message = Invoke-PolkaTest @{ InstallDir = $unsafe }
    Assert-PolkaInstall ($message -notmatch 'codex mcp add') 'Printed an unsafe batch command.'
    $mock.NextList = $different
    $message = Invoke-PolkaTest $client
    Assert-PolkaInstall ($mock.Adds -eq 0 -and $message -match 'left unchanged') 'Replaced another Codex entry.'
    Set-PolkaFixture 'second'
    $mock.List = '[]'
    $mock.Fail = 'add'
    $null = Invoke-PolkaTest $client 'Codex CLI failed'
    Assert-PolkaFiles 'first'
    $alternate = Join-Path $root 'another bin'
    $mock.Expected = Join-Path $alternate 'polka-server.exe'
    $null = Invoke-PolkaTest @{ Client = 'codex'; InstallDir = $alternate } 'Codex CLI failed'
    Assert-PolkaInstall (@(Get-ChildItem -LiteralPath $alternate -Force).Count -eq 0) 'Failed first install left files.'

    $mock.Expected = $exe
    $mock.Fail = ''
    $mock.Base = "$releaseUrl/download/v1.2.3"
    $null = Invoke-PolkaTest @{ Client = 'codex'; Version = '1.2.3' }
    Assert-PolkaFiles 'second'
    $mock.Base = "$releaseUrl/latest/download"
    $same = @{ name = 'polka'; enabled = $true; transport = @{ type = 'stdio'; command = $exe; args = @('--mcp') } }
    $mock.List = ConvertTo-Json -InputObject @($same) -Depth 6 -Compress
    $null = Invoke-PolkaTest $client
    Assert-PolkaInstall ($mock.Adds -eq 3) 'Registration was duplicated or skipped.'
    $same.transport.env = @{ KEY = 'mock-private-value' }
    $mock.List = ConvertTo-Json -InputObject @($same) -Depth 6 -Compress
    $message = Invoke-PolkaTest $client
    Assert-PolkaInstall ($message -match 'left unchanged' -and $mock.Adds -eq 3) 'Replaced custom environment.'
    [IO.File]::WriteAllText($exe, 'changed')
    $null = Invoke-PolkaTest @{} 'unmanaged'
    Assert-PolkaInstall ([IO.File]::ReadAllText($exe) -ceq 'changed') 'Modified executable overwritten.'
    Write-Output "WINDOWS INSTALL PASS on PowerShell $($PSVersionTable.PSVersion)"
} finally {
    Pop-Location
    foreach ($key in $previous.Keys) {
        [Environment]::SetEnvironmentVariable($key, $previous[$key])
    }
    $actual = (Get-Item -LiteralPath $root -Force).FullName
    if ($actual -ceq $root -and [IO.Path]::GetDirectoryName($actual) -eq $temp -and
        [IO.Path]::GetFileName($actual) -cmatch '^polka-install-test-[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $actual -Recurse -Force
    }
}
