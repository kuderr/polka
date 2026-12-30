"""Launch the application from its mounted DMG on an isolated macOS runner."""
from __future__ import annotations

import http.client
import json
import os
import plistlib
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DMG = ROOT / 'build/packages/Polka-macOS-universal.dmg'
PORT = 37841


def fetch(route: str, key: str = '', op: str = 'state') -> bytes:
    conn = http.client.HTTPConnection('127.0.0.1', PORT, timeout=4)
    try:
        if key:
            conn.request('POST', '/api/rpc', json.dumps({'op': op}).encode(),
                         {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key})
        else:
            conn.request('GET', route)
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError(f'{route} returned {response.status}')
        return response.read()
    finally:
        conn.close()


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
    with socket.socket() as test:
        test.bind(('127.0.0.1', PORT))  # Avoid touching any existing app.
    profile = temp / 'Polka smoke test'
    proc = subprocess.Popen([binary], cwd=temp, env={**os.environ, 'POLKA_DATA': str(profile)})
    try:
        for _ in range(150):
            if proc.poll() is not None:
                raise RuntimeError(f'Native app closed during startup with {proc.returncode}')
            try:
                key = (profile / 'access.key').read_text('utf8')
                if key and fetch('/') == (ROOT / 'dist/index.html').read_bytes():
                    break
            except (FileNotFoundError, ConnectionRefusedError):
                pass
            time.sleep(.2)
        else:
            raise RuntimeError('No matching embedded site within 30 seconds')
        state = json.loads(fetch('/api/rpc', key))
        assert not state['items'] and state['format'] == 3
        assert fetch('/Polka-Extension.zip')[:4] == b'PK\x03\x04'
        login = json.loads(fetch('/api/rpc', key, 'openWeb'))['pass']
        subprocess.run(['node', 'tests/packaged-web.mjs', '--mounted'], cwd=ROOT, check=True,
                       input=login.encode(), timeout=100, env={**os.environ, 'POLKA_TEST_BROWSER': 'webkit'})
        for _ in range(50):
            state = json.loads(fetch('/api/rpc', key))
            if state['boards']:
                break
            time.sleep(.2)
        assert len(state['items']) == 2 and len(state['boards']) == 1
        assert proc.poll() is None
        print('DMG PASS · native launch, new profile, WebKit client, library API and extension')
    finally:
        if proc.poll() is None:
            proc.terminate()
            proc.wait(timeout=15)


if __name__ == '__main__':
    if sys.platform != 'darwin' or os.environ.get('GITHUB_ACTIONS') != 'true':
        sys.exit('Run on a clean macOS Actions runner')
    with tempfile.TemporaryDirectory(prefix='polka-dmg-') as name:
        work = Path(name)
        mount = work / 'image'
        subprocess.run(['hdiutil', 'attach', '-nobrowse', '-readonly', '-mountpoint', mount, DMG],
                       check=True, timeout=90)
        try:
            check_app(mount / 'Polka.app', work)
        finally:
            subprocess.run(['hdiutil', 'detach', mount], check=True, timeout=60)
