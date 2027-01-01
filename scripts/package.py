"""Build native release files or assemble an allowlisted GitHub release.

Run from a clean checkout after npm ci. No data folders, personal configuration
or local test assets are read by this script.
"""
from __future__ import annotations

import hashlib
import json
import os
import platform
import shutil
import stat
import subprocess
import sys
import tomllib
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'src-tauri'
TARGET = Path(os.environ.get('CARGO_TARGET_DIR', APP / 'target')).resolve()
STAGE = ROOT / 'build' / 'packages'
OUTPUT = ROOT / 'build' / 'release'
VERSION = json.loads((ROOT / 'package.json').read_text('utf-8'))['version']
MANIFEST = ['--manifest-path', str(APP / 'Cargo.toml')]
NPM = 'npm.cmd' if os.name == 'nt' else 'npm'
SERVERS = {
    'windows-x64/Polka-Server.exe': 'server-windows.exe',
    'linux-amd64/polka-server': 'server-linux',
    'macos-universal/polka-server': 'server-macos',
}
DESKTOP = ['Polka.exe', 'Polka-Setup.exe', 'Polka-linux-amd64.deb', 'Polka-macOS-universal.dmg']
EXTENSION = ['manifest.json', '32.png', '128.png', 'background.js', 'bridge.js', 'feedback.js',
             'options.css', 'options.html', 'options.js', 'video.js', 'privacy.js',
             *[f'_locales/{lang}/messages.json' for lang in ('en', 'ru', 'es', 'pt_BR', 'de', 'fr', 'ja', 'zh_CN')]]


def check_version() -> None:
    with open(APP / 'Cargo.toml', 'rb') as f:
        package = tomllib.load(f)['package']
    rust = package['version']
    with open(APP / 'Cargo.lock', 'rb') as f:
        rust_lock = next(p['version'] for p in tomllib.load(f)['package'] if p['name'] == package['name'])
    extension_root = ROOT / 'extension'
    if set(EXTENSION) != {p.relative_to(extension_root).as_posix() for p in extension_root.rglob('*') if p.is_file()}:
        raise ValueError('Check extension assets against the explicit release list')
    npm = json.loads((ROOT / 'package.json').read_text('utf-8'))
    npm_lock = json.loads((ROOT / 'package-lock.json').read_text('utf-8'))
    if (package['license'] != 'MIT' or npm['license'] != 'MIT' or npm_lock['packages']['']['license'] != 'MIT'
            or not (ROOT / 'LICENSE').read_text('utf-8').startswith('MIT License')):
        raise ValueError('Check the MIT license and package metadata')
    app = json.loads((APP / 'tauri.conf.json').read_text('utf-8'))['version']
    lock = npm_lock['version']
    if not VERSION == rust == rust_lock == app == lock == npm_lock['packages']['']['version']:
        raise ValueError(f'Version mismatch: {VERSION}, {rust}, {rust_lock}, {app}, {lock}')
    if os.environ.get('GITHUB_REF_TYPE') == 'tag' and os.environ.get('GITHUB_REF_NAME') != 'v' + VERSION:
        raise ValueError(f'Expected tag v{VERSION}')
    notes = ROOT / 'docs' / 'releases' / f'v{VERSION}.md'
    if not notes.is_file() or not notes.read_text('utf-8').strip():
        raise ValueError(f'Missing release notes for Polka {VERSION}')
    print(f'Building Polka {VERSION}', flush=True)


def run(*args: str | Path, **kw) -> None:
    subprocess.run([str(x) for x in args], check=True, cwd=ROOT, **kw)


def one(folder: Path, pattern: str) -> Path:
    hits = list(folder.glob(pattern))
    if len(hits) > 1:
        hits = [p for p in hits if f'_{VERSION}_' in p.name]
    if len(hits) != 1 or not hits[0].is_file():
        raise ValueError(f'Expected one {pattern} in {folder}, got {hits}')
    return hits[0]


def make_dmg(desktop: Path) -> None:
    """Set Finder metadata without a logged-in user or Apple events."""
    import dmgbuild

    app = desktop / 'bundle' / 'macos' / 'Polka.app'
    artwork = ROOT / 'build' / 'installer'
    run('codesign', '--verify', '--deep', '--strict', app)
    run('node', 'scripts/dmg-background.mjs', artwork)
    image = STAGE / 'Polka-macOS-universal.dmg'
    dmgbuild.build_dmg(str(image), 'Polka', settings={
        'files': [str(app)],
        'symlinks': {'Applications': '/Applications'},
        'icon': str(APP / 'icons' / 'icon.icns'),
        'format': 'UDZO',
        'filesystem': 'HFS+',
        'background': str(artwork / 'Polka.png'),
        'window_rect': ((180, 140), (640, 344)),
        'icon_locations': {'Polka.app': (154, 154), 'Applications': (486, 154)},
        'icon_size': 128,
        'text_size': 13,
        'default_view': 'icon-view',
        # Leave extension display to Finder. SetFile -a E would attach a
        # FinderInfo attribute to the signed bundle and fail strict verification.
    })
    run('hdiutil', 'verify', image)


def native(system: str) -> None:
    if system != {'Windows': 'windows', 'Darwin': 'macos', 'Linux': 'linux'}.get(platform.system()):
        raise ValueError('Run the build on its target platform')
    # Container workspaces can be owned by the host. Compare each lockfile with
    # its original bytes even when Git does not recognise the mounted checkout.
    original = {p: p.read_bytes() for p in (APP / 'Cargo.lock', ROOT / 'package-lock.json')}
    STAGE.mkdir(exist_ok=True, parents=True)
    universal = system == 'macos'
    desktop = TARGET / 'universal-apple-darwin' / 'release' if universal else TARGET / 'release'
    bundle = {'windows': 'nsis', 'linux': 'deb', 'macos': 'app'}[system]
    extra = ['--target', 'universal-apple-darwin'] if universal else []
    # The Tauri beforeBuildCommand generates dist before rust-embed runs.
    run(NPM, 'run', 'desktop', '--', '--ci', '--bundles', bundle, *extra)
    parts = ['aarch64-apple-darwin', 'x86_64-apple-darwin'] if universal else []
    for arch in parts or ['']:
        run('cargo', 'build', *MANIFEST, '--locked', '--release', '--no-default-features', '--features', 'server',
            '--bin', 'polka-server', *(['--target', arch] if arch else []))
    # Exercise the shared storage code on the actual packaging filesystem.
    # A universal DMG contains both architectures. Run tests for the host CPU.
    host = []
    if universal:
        host = ['--target', 'aarch64-apple-darwin' if platform.machine() == 'arm64' else 'x86_64-apple-darwin']
    run('cargo', 'test', *MANIFEST, '--locked', '--release', '--lib', '--no-default-features',
        '--features', 'server', *host, 'folder_sync::')
    if universal:
        # The test harness starts the packaged peer from <target>/release.
        server = desktop / 'polka-server'
        run('lipo', '-create', *[TARGET / arch / 'release' / 'polka-server' for arch in parts],
            '-output', server)
        run('codesign', '--force', '--sign', '-', server)
        run('codesign', '--verify', '--strict', server)
        shutil.copyfile(server, STAGE / 'server-macos')
        run('lipo', server, '-verify_arch', 'x86_64', 'arm64')
        make_dmg(desktop)
    elif system == 'linux':
        deb = one(desktop / 'bundle' / bundle, '*amd64.deb')
        run('dpkg-deb', '--info', deb)
        shutil.copyfile(deb, STAGE / 'Polka-linux-amd64.deb')
        shutil.copyfile(desktop / 'polka-server', STAGE / 'server-linux')
    else:
        installer = one(desktop / 'bundle' / bundle, '*x64-setup.exe')
        shutil.copyfile(installer, STAGE / 'Polka-Setup.exe')
        shutil.copyfile(desktop / 'polka.exe', STAGE / 'Polka.exe')
        shutil.copyfile(desktop / 'polka-server.exe', STAGE / 'server-windows.exe')
    # On macOS exercise the standalone server here and the signed app on the
    # mounted image in CI, after Finder preferences have been written.
    binary = desktop / 'polka-server' if universal else desktop / ('polka.exe' if system == 'windows' else 'polka')
    run('node', 'tests/mcp.mjs', env={
        **os.environ,
        'CARGO_TARGET_DIR': str(desktop.parent),
        'POLKA_MCP_EXE': str(binary),
    })
    for lockfile, before in original.items():
        if lockfile.read_bytes() != before:
            raise RuntimeError(f'Native build changed {lockfile.name}')


def archive(name: str, files: dict[str, Path]) -> None:
    with zipfile.ZipFile(OUTPUT / name, 'w') as z:
        for dest, path in files.items():
            info = zipfile.ZipInfo.from_file(path, dest)
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | (0o755 if dest in SERVERS else 0o644)) << 16
            z.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=8)
    with zipfile.ZipFile(OUTPUT / name) as z:
        if set(z.namelist()) != set(files) or z.testzip() is not None:
            raise ValueError(f'Damaged ZIP {name}')


def assemble() -> None:
    OUTPUT.mkdir(exist_ok=True, parents=True)
    for name in DESKTOP:
        shutil.copyfile(STAGE / name, OUTPUT / name)
    archive('Polka-Extension.zip', {
        **{name: ROOT / 'extension' / name for name in EXTENSION},
        'LICENSE': ROOT / 'LICENSE',
    })
    archive('Polka-Server.zip', {
        **{dest: STAGE / name for dest, name in SERVERS.items()},
        'LICENSE': ROOT / 'LICENSE',
        'README.md': ROOT / 'docs/SERVER.md',
        'MCP.md': ROOT / 'docs/MCP.md',
        'THIRD_PARTY.txt': ROOT / 'docs/THIRD_PARTY.txt',
    })
    shutil.copyfile(ROOT / 'docs/THIRD_PARTY.txt', OUTPUT / 'THIRD_PARTY.txt')
    run('git', 'archive', '--format=zip', '--prefix=Polka/', '-o', OUTPUT / 'Polka-Source.zip', 'HEAD')
    manifest = checksums()
    (OUTPUT / 'SHA256SUMS.txt').write_bytes(manifest)
    print(manifest.decode('ascii'))


def checksums() -> bytes:
    assets = sorted([*DESKTOP, 'Polka-Server.zip', 'Polka-Extension.zip', 'Polka-Source.zip', 'THIRD_PARTY.txt'])
    if set(p.name for p in OUTPUT.iterdir()) - {'SHA256SUMS.txt'} != set(assets):
        raise ValueError('Unexpected files in the release directory')
    lines = []
    for name in assets:
        path = OUTPUT / name
        if path.is_symlink() or not path.is_file() or path.stat().st_size < 4096:
            raise ValueError(f'Invalid release file: {name}')
        with path.open('rb') as f:
            lines.append(f'{hashlib.file_digest(f, "sha256").hexdigest()}  {name}\n')
    return ''.join(lines).encode('ascii')


def verify(commit: str) -> None:
    manifest = OUTPUT / 'SHA256SUMS.txt'
    if manifest.is_symlink() or manifest.read_bytes() != checksums():
        raise ValueError('The downloaded files do not match SHA256SUMS.txt')
    with zipfile.ZipFile(OUTPUT / 'Polka-Source.zip') as archive:
        if archive.comment != commit.encode('ascii'):
            raise ValueError('Source ZIP does not match the tagged commit')
    print(f'Verified downloads for {commit}')


def successful_run(runs: list[dict], repo: str, workflow: str, commit: str) -> int:
    # Never fall back to an older green run after a failure or during a rerun.
    matching = (
        r for r in runs
        if r['event'] in ('push', 'workflow_dispatch') and r['head_branch'] == 'main'
        and r['head_sha'] == commit and r['path'] == f'.github/workflows/{workflow}.yml'
        and r['repository']['full_name'] == repo and r['head_repository']['full_name'] == repo
    )
    latest = max(matching, key=lambda r: r['id'], default=None)
    if not latest or latest['status'] != 'completed' or latest['conclusion'] != 'success':
        raise ValueError(f'Need a successful {workflow}.yml run on main for {commit}')
    return latest['id']


def trial(repo: str, commit: str) -> int:
    def require(workflow: str) -> int:
        url = f'repos/{repo}/actions/workflows/{workflow}.yml/runs?branch=main&head_sha={commit}'
        runs = json.loads(subprocess.check_output(['gh', 'api', url]))['workflow_runs']
        run_id = successful_run(runs, repo, workflow, commit)
        print(f'{workflow} passed for {commit} in https://github.com/{repo}/actions/runs/{run_id}')
        return run_id

    require('ci')
    return require('release')


if __name__ == '__main__':
    check_version()
    mode = sys.argv[1]
    if mode == 'assemble':
        assemble()
    elif mode in ('trial', 'verify'):
        head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
        if mode == 'trial':
            selected = trial(os.environ['GITHUB_REPOSITORY'], head)
            with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as output:
                print(f'run_id={selected}', file=output)
        else:
            verify(head)
    elif mode != 'check':
        native(mode)
