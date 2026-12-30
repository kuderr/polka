#Requires -Version 5.1
# Install only the Polka stdio server. No administrator rights or running desktop app needed.
[CmdletBinding()]
param(
    [ValidateSet('codex')][string]$Client,
    [string]$Version = 'latest',
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'PolkaMCP\bin')
)

$ErrorActionPreference = 'Stop'
if ([Environment]::OSVersion.Platform -ne 'Win32NT' -or ![Environment]::Is64BitOperatingSystem) {
    throw 'The Windows package requires a 64-bit Windows installation.'
}
$release = 'https://github.com/kuderr/polka/releases'
if ($Version -ceq 'latest') {
    $base = "$release/latest/download"
} elseif ($Version -cmatch '\A(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\z') {
    $base = "$release/download/v$Version"
} else {
    throw 'Use -Version x.y.z or omit it for the latest release.'
}
if ($InstallDir -notmatch '\A[A-Za-z]:[\\/]' -or $InstallDir.Substring(2) -match '[\x00-\x1f\x7f:*?"<>|]') {
    throw 'Use a local absolute path for -InstallDir.'
}
$InstallDir = [IO.Path]::GetFullPath($InstallDir)
$target = Join-Path $InstallDir 'polka-server.exe'
$receipt = Join-Path $InstallDir 'polka-server.sha256'
# npm may forward arguments through a batch wrapper.
$canRegister = $target -notmatch '[%!^&]'

function Get-PolkaAsset([string]$Name, [string]$Path, [long]$MaxBytes) {
    $ProgressPreference = 'SilentlyContinue'
    try {
        Invoke-WebRequest -UseBasicParsing -Uri "$base/$Name" -OutFile $Path -TimeoutSec 300 -ErrorAction Stop
    } catch {
        throw "Could not download $Name for Polka $Version."
    }
    if ([IO.FileInfo]::new($Path).Length -gt $MaxBytes) { throw "Unexpected size for $Name." }
}

function Invoke-PolkaCodex([string[]]$Arguments) {
    # CLI output and parse errors can include credentials from other servers.
    try {
        $raw = & codex @Arguments 2>$null
        if ($LASTEXITCODE -ne 0) { throw 'CLI error' }
        return $raw
    } catch {
        throw 'Codex CLI failed. Check the installation and configuration with codex mcp list.'
    }
}

function Test-PolkaRegistration {
    $json = (Invoke-PolkaCodex @('mcp', 'list', '--json')) -join [Environment]::NewLine
    # PowerShell 7 can otherwise turn both [] and [null] into a null value.
    if ($json -match '\A\s*\[\s*\]\s*\z') { return $false }
    try {
        if ($json -notmatch '\A\s*\[') { throw 'Expected an array' }
        $servers = ConvertFrom-Json -InputObject $json -ErrorAction Stop
        if (!$servers) { throw 'Missing server' }
        foreach ($server in $servers) {
            if ($server.name -isnot [string] -or !$server.name) { throw 'Missing server name' }
        }
    } catch {
        throw 'Cannot read the Codex MCP server list. Check the Codex configuration and try again.'
    }
    return @($servers | Where-Object { $_.name -eq 'polka' }).Count -gt 0
}

function Expand-PolkaServer([string]$Archive, [string]$OutputPath) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($Archive)
    try {
        $name = 'windows-x64/Polka-Server.exe'
        $entries = @($zip.Entries | Where-Object { $_.FullName.Replace('\', '/') -eq $name })
        if ($entries.Count -ne 1 -or $entries[0].FullName -cne $name -or
            !$entries[0].Length -or $entries[0].Length -gt 256MB) {
            throw 'The archive must contain exactly one Windows server.'
        }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entries[0], $OutputPath)
    } finally {
        $zip.Dispose()
    }
}

if ($Client) {
    $registered = Test-PolkaRegistration
    if (!$registered -and !$canRegister) {
        throw 'The path is unsafe for a Codex command wrapper. Choose another -InstallDir or omit -Client.'
    }
}
$dir = [IO.Directory]::CreateDirectory($InstallDir)
if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'Choose an installation directory that is not a link.'
}
$lock = [IO.FileStream]::new((Join-Path $InstallDir '.polka-install.lock'),
    [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None, 1, [IO.FileOptions]::DeleteOnClose)
$stage = Join-Path $InstallDir ('.polka-install-' + [guid]::NewGuid().ToString('N'))
$manifest = Join-Path $stage 'SHA256SUMS.txt'
$archive = Join-Path $stage 'Polka-Server.zip'
$binary = Join-Path $stage 'new.exe'
$hashFile = Join-Path $stage 'new.sha256'
$backup = Join-Path $stage 'old.exe'
$oldHash = Join-Path $stage 'old.sha256'
$placed = $marked = $keepBackup = $false
try {
    $old = [IO.File]::Exists($target)
    if ($old -or [IO.File]::Exists($receipt)) {
        if (!$old -or ![IO.File]::Exists($receipt) -or
            ([IO.File]::GetAttributes($target) -band [IO.FileAttributes]::ReparsePoint) -or
            ([IO.File]::GetAttributes($receipt) -band [IO.FileAttributes]::ReparsePoint) -or
            (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne [IO.File]::ReadAllText($receipt).Trim()) {
            throw 'The existing files are unmanaged or modified. Choose a different -InstallDir.'
        }
    }

    [void][IO.Directory]::CreateDirectory($stage)
    Get-PolkaAsset 'SHA256SUMS.txt' $manifest 1MB
    $lines = @([IO.File]::ReadAllLines($manifest) | Where-Object { $_ -match '(?:^|\s)\*?Polka-Server\.zip\s*$' })
    if ($lines.Count -ne 1 -or $lines[0] -cnotmatch '\A([A-Fa-f0-9]{64}) [ *]Polka-Server\.zip\z') {
        throw 'Expected exactly one SHA-256 checksum for Polka-Server.zip.'
    }
    $expected = $Matches[1]
    Get-PolkaAsset 'Polka-Server.zip' $archive 256MB
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) {
        throw 'The SHA-256 checksum of Polka-Server.zip does not match the release manifest.'
    }
    Expand-PolkaServer $archive $binary
    $hash = (Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash
    if (!$old -or $hash -ne [IO.File]::ReadAllText($receipt).Trim()) {
        [IO.File]::WriteAllText($hashFile, $hash, [Text.Encoding]::ASCII)
        if ($old) { [IO.File]::Replace($binary, $target, $backup) }
        else { [IO.File]::Move($binary, $target) }
        $placed = $true
        if ($old) { [IO.File]::Replace($hashFile, $receipt, $oldHash) }
        else { [IO.File]::Move($hashFile, $receipt) }
        $marked = $true
    }

    if ($Client -and !$registered) {
        # A user may have added a server while the download was in progress.
        $registered = Test-PolkaRegistration
        if (!$registered) {
            $null = Invoke-PolkaCodex @('mcp', 'add', 'polka', '--', $target, '--mcp')
        }
    }
} catch {
    try {
        if ($placed) {
            if ($old) { [IO.File]::Replace($backup, $target, $binary) }
            else { [IO.File]::Delete($target) }
        }
        if ($marked) {
            if ($old) { [IO.File]::Replace($oldHash, $receipt, $hashFile) }
            else { [IO.File]::Delete($receipt) }
        }
    } catch {
        $keepBackup = $true
        throw "Rollback failed. Recovery files are in $stage"
    }
    throw
} finally {
    try {
        if (!$keepBackup -and [IO.Directory]::Exists($stage)) {
            foreach ($file in $manifest, $archive, $binary, $hashFile, $backup, $oldHash) {
                [IO.File]::Delete($file)
            }
            [IO.Directory]::Delete($stage)
        }
    } finally {
        $lock.Dispose()
    }
}

Write-Output "Installed Polka MCP at $target"
if ($Client -and $registered) {
    Write-Output 'Codex already has a polka entry. Its configuration was left unchanged.'
} elseif ($Client) {
    Write-Output 'Registered Polka with Codex. Start a new chat to use it.'
} elseif ($canRegister) {
    Write-Output 'If Codex has no polka entry, run'
    $escaped = $target -replace "['\u2018\u2019\u201a\u201b]", '$0$0'
    Write-Output ("codex mcp add polka '--' '{0}' --mcp" -f $escaped)
}
Write-Output 'For other MCP clients, use the installed executable as the command and --mcp as its only argument.'
