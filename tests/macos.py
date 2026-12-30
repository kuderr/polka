"""Launch the application from its mounted DMG on an isolated macOS runner."""
from __future__ import annotations

import json
import os
import plistlib
import subprocess
import sys
import tempfile
from pathlib import Path

from packaged import check_window

ROOT = Path(__file__).resolve().parents[1]
DMG = ROOT / 'build/packages/Polka-macOS-universal.dmg'


def check_finder(mount: Path) -> None:
    from ds_store import DSStore

    applications = mount / 'Applications'
    assert applications.is_symlink() and os.readlink(applications) == '/Applications'
    assert (mount / '.VolumeIcon.icns').read_bytes() == (ROOT / 'src-tauri/icons/icon.icns').read_bytes()
    assert {p.name for p in mount.iterdir() if not p.name.startswith('.')} == {'Polka.app', 'Applications'}
    background = mount / '.background.tiff'
    assert background.is_file() and background.stat().st_size > 1024
    with DSStore.open(str(mount / '.DS_Store'), 'r') as store:
        options = store['.']['icvp']
        window = store['.']['bwsp']
        assert options['backgroundType'] == 2 and options['backgroundImageAlias']
        assert options['iconSize'] == 128 and options['textSize'] == 13
        assert options['arrangeBy'] == 'none'
        assert not window['ShowToolbar'] and not window['ShowSidebar']
        assert window['WindowBounds'] == '{{180, 140}, {640, 344}}'
        assert store['Polka.app']['Iloc'] == (154, 154)
        assert store['Applications']['Iloc'] == (486, 154)
    print('DMG layout passed: Finder 640x344, 128pt icons, HiDPI artwork and Applications shortcut')


def check_app(app: Path, temp: Path) -> None:
    bundle = app / 'Contents'
    info = plistlib.loads((bundle / 'Info.plist').read_bytes())
    version = json.loads((ROOT / 'package.json').read_text('utf8'))['version']
    assert info['CFBundleIdentifier'] == 'local.polka.library'
    assert info['CFBundleShortVersionString'] == version
    binary = bundle / 'MacOS' / info['CFBundleExecutable']
    subprocess.run(['lipo', binary, '-verify_arch', 'arm64', 'x86_64'], check=True)
    subprocess.run(['codesign', '--verify', '--deep', '--strict', app], check=True)
    target = Path(os.environ.get('CARGO_TARGET_DIR', ROOT / 'src-tauri/target')).resolve()
    subprocess.run(['node', 'tests/mcp.mjs'], cwd=ROOT, check=True, timeout=100, env={
        **os.environ,
        'CARGO_TARGET_DIR': str(target / 'universal-apple-darwin'),
        'POLKA_MCP_EXE': str(binary),
    })
    check_window(binary, temp)


if __name__ == '__main__':
    if sys.platform != 'darwin' or os.environ.get('GITHUB_ACTIONS') != 'true':
        sys.exit('Run on a clean macOS Actions runner')
    with tempfile.TemporaryDirectory(prefix='polka-dmg-') as name:
        work = Path(name)
        mount = work / 'image'
        subprocess.run(['hdiutil', 'attach', '-nobrowse', '-readonly', '-mountpoint', mount, DMG],
                       check=True, timeout=90)
        try:
            check_finder(mount)
            check_app(mount / 'Polka.app', work)
        finally:
            subprocess.run(['hdiutil', 'detach', mount], check=True, timeout=60)
