"""Check an installed DEB in the dedicated Actions X11 session."""
from __future__ import annotations

import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time

PORT = 37841
BINARY = Path('/usr/bin/polka')


def library(profile: Path) -> dict:
    key = (profile / 'access.key').read_text('utf8')
    conn = http.client.HTTPConnection('127.0.0.1', PORT, timeout=4)
    try:
        conn.request('POST', '/api/rpc', b'{"op":"state"}',
                     {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key})
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError(f'Library returned {response.status}')
        return json.loads(response.read())
    finally:
        conn.close()


def check_app(work: Path) -> None:
    with socket.socket() as test:
        test.bind(('127.0.0.1', PORT))
    profile = work / 'library'
    proc = subprocess.Popen([BINARY], cwd=work, env={
        **os.environ,
        'POLKA_DATA': str(profile),
        'GDK_BACKEND': 'x11',
        'WEBKIT_DISABLE_DMABUF_RENDERER': '1',
        'LIBGL_ALWAYS_SOFTWARE': '1',
        'NO_AT_BRIDGE': '1',
        'XDG_RUNTIME_DIR': str(work),
    })

    def wait_for(check, reason: str) -> None:
        for _ in range(120):
            if proc.poll() is not None:
                raise RuntimeError(f'Polka closed with {proc.returncode}')
            try:
                if check(library(profile)):
                    return
            except (FileNotFoundError, ConnectionRefusedError):
                pass
            time.sleep(.25)
        raise TimeoutError(reason)

    def send(*args: str) -> str:
        return subprocess.check_output(['xdotool', *args], text=True, timeout=15)

    try:
        wait_for(lambda data: not data['items'] and data['format'] == 3, 'Empty library')
        window = send('search', '--sync', '--onlyvisible', '--name', '^Polka$').splitlines()[0]
        send('windowfocus', '--sync', window)
        time.sleep(2)
        send('key', '--clearmodifiers', 'ctrl+n')
        time.sleep(1)
        send('type', '--delay', '45', 'Notes on lighting')
        send('key', '--clearmodifiers', 'ctrl+Return')
        wait_for(lambda data: len(data['items']) == 1 and data['items'][0]['body'] == 'Notes on lighting',
                 'The WebKitGTK window did not save the note')
        print('DEB PASS · installed binary, X11, WebKitGTK, Ctrl+N, saved note and library API')
    finally:
        if proc.poll() is None:
            proc.terminate()
            proc.wait(timeout=15)


if __name__ == '__main__':
    if (sys.platform != 'linux' or os.environ.get('GITHUB_ACTIONS') != 'true'
            or os.getuid() == 0 or not os.environ.get('DISPLAY')):
        sys.exit('Run as an unprivileged user on a clean Linux Actions runner under Xvfb')
    version = json.loads((Path(__file__).resolve().parents[1] / 'package.json').read_text('utf8'))['version']
    assert subprocess.check_output(['dpkg-query', '-W', '-f=${Version}', 'polka'], text=True) == version
    assert BINARY.is_file() and os.access(BINARY, os.X_OK)
    deps = subprocess.check_output(['ldd', BINARY], text=True)
    assert 'not found' not in deps and 'libwebkit2gtk' in deps
    with tempfile.TemporaryDirectory(prefix='polka-deb-') as name:
        check_app(Path(name))
