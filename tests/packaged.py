"""Exercise the browser client served by a newly launched desktop package."""
from __future__ import annotations

import http.client
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def fetch(port: int, route: str, key: str = '', op: str = 'state') -> bytes:
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=4)
    try:
        if route == '/api/rpc':
            assert key
            conn.request('POST', '/api/rpc', json.dumps({'op': op}).encode(),
                         {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key})
        else:
            headers = {'Authorization': 'Bearer ' + key} if key else {}
            conn.request('GET', route, headers=headers)
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError(f'{route} returned {response.status}')
        return response.read()
    finally:
        conn.close()


def check_backup(port: int, key: str, state: dict) -> None:
    # Read a real export with an independent ZIP reader. The catalog contains
    # full board scenes while the live shelf only returns their summaries.
    with zipfile.ZipFile(io.BytesIO(fetch(port, '/api/backup', key))) as archive:
        assert archive.testzip() is None
        catalog = json.loads(archive.read('library.json'))
        for field in ('format', 'items', 'folders', 'plans', 'steps', 'orders'):
            assert catalog[field] == state[field], field
        assert [b['id'] for b in catalog['boards']] == [b['id'] for b in state['boards']]
        assert all(b['scene']['nodes'] for b in catalog['boards'])


def check_window(binary: Path, temp: Path) -> None:
    profile = temp / 'Polka smoke test'
    assert not profile.exists()
    windows = sys.platform == 'win32'
    env = {**os.environ, 'POLKA_DATA': str(profile)}
    if windows:
        env['WEBVIEW2_USER_DATA_FOLDER'] = str(temp / 'webview')
    engine = 'chromium' if windows else 'webkit'
    proc = subprocess.Popen([binary], cwd=temp, env=env, stderr=sys.stderr)
    try:
        for _ in range(200):
            if proc.poll() is not None:
                raise RuntimeError(f'Native app closed during startup with {proc.returncode}')
            try:
                key = (profile / 'access.key').read_text('utf8')
                # Each fresh process advertises its own loopback port. Windows
                # may still be releasing the previous install's default port.
                port = json.loads((profile / 'polka-mcp.session').read_text('utf8'))['port']
                assert isinstance(port, int) and 0 < port <= 65535
                if key and fetch(port, '/') == (ROOT / 'dist/index.html').read_bytes():
                    break
            except (FileNotFoundError, ConnectionRefusedError):
                pass
            time.sleep(.2)
        else:
            raise RuntimeError(f'No matching embedded site in 40 seconds. '
                               f'Profile created: {profile.exists()}. '
                               f'WebView2 started: {(temp / "webview").exists()}.')
        state = json.loads(fetch(port, '/api/rpc', key))
        assert not state['items'] and state['format'] == 3
        ext = ROOT / 'extension'
        reference = {p.relative_to(ext).as_posix(): p for p in ext.rglob('*') if p.is_file()}
        reference['LICENSE'] = ROOT / 'LICENSE'
        with zipfile.ZipFile(io.BytesIO(fetch(port, '/Polka-Extension.zip'))) as packaged:
            assert sorted(packaged.namelist()) == sorted(reference)
            for name, source in reference.items():
                assert packaged.read(name) == source.read_bytes(), name
        login = json.loads(fetch(port, '/api/rpc', key, 'openWeb'))['pass']
        subprocess.run(['node', 'tests/packaged-web.mjs', '--mounted'], cwd=ROOT, check=True,
                       input=login.encode(), timeout=100, env={
                           **os.environ, 'POLKA_TEST_BROWSER': engine, 'CHROME_CHANNEL': 'chromium',
                           'POLKA_TEST_PORT': str(port),
                       })
        for _ in range(50):
            state = json.loads(fetch(port, '/api/rpc', key))
            if state['boards']:
                break
            time.sleep(.2)
        assert len(state['items']) == 2 and len(state['boards']) == 1
        assert len(state['orders']) == 1 and state['orders'][0]['ids'] == [2, 1]
        check_backup(port, key, state)
        assert proc.poll() is None
        print(f'{binary.name} PASS · native launch, new profile, {engine} client, library API, ZIP backup and extension')
    finally:
        if proc.poll() is None:
            proc.terminate()
            proc.wait(timeout=15)


if __name__ == '__main__':
    if (sys.platform != 'win32' or os.environ.get('GITHUB_ACTIONS') != 'true'
            or os.environ.get('POLKA_TEST_RUNNER') != 'github-hosted'):
        sys.exit('Run on a clean Windows Actions runner')
    # WebView2 can briefly retain handles to its private cache during shutdown.
    with tempfile.TemporaryDirectory(prefix='polka-windows-', ignore_cleanup_errors=True) as name:
        check_window(Path(os.environ['POLKA_TEST_EXE']).resolve(strict=True), Path(name))
