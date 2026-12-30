#!/bin/sh
# Exercise the published script with local archives. Never invoke a real Codex CLI or network transport.
# Pass a directory containing SHA256SUMS.txt and Polka-Server.zip to also check a release.
set -eu
umask 077
installer=$(CDPATH= cd -P "$(dirname "$0")/../site" && pwd -P)/install.sh
base=$(CDPATH= cd -P "${TMPDIR:-/tmp}" && pwd -P)
box=$(mktemp -d "$base/polka-install.XXXXXXXX")
case "$box" in "$base"/polka-install.????????) ;; *) exit 1 ;; esac
trap 'rm -rf "$box"' 0
trap 'exit 1' HUP INT TERM
fail() { printf 'Installer test failed. %s\n' "$1" >&2; exit 1; }
home="$box/Mira's files"
bin=$box/mock
mkdir "$bin" "$home"
real_unzip=$(command -v unzip || :)
real_mv=$(command -v mv)
export box real_unzip real_mv HOME="$home" CODEX_HOME="$box/codex" POLKA_DATA="$box/library"
export system=Linux arch=x86_64 build=first mode=ok
export fixture_base=https://github.com/kuderr/polka/releases/latest/download
if [ "$#" -gt 0 ]; then
  [ "$#" = 1 ] && [ -d "$1" ] || fail 'Expected a release directory.'
  mkdir "$box/release"
  cp "$1/SHA256SUMS.txt" "$1/Polka-Server.zip" "$box/release/"
fi

python3 - "$box" <<'PY'
import hashlib, pathlib, sys, warnings, zipfile
base = pathlib.Path(sys.argv[1])
warnings.filterwarnings('ignore', 'Duplicate name', UserWarning)
for kind in ['first', 'second', 'empty', 'missing', 'duplicate', 'broken']:
    folder = base / kind
    folder.mkdir()
    archive = folder / 'Polka-Server.zip'
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for name in ['linux-amd64', 'macos-universal']:
            server = f'#!/bin/sh\ntouch "$box/started"\n# {name} {kind}\n'.encode()
            (folder / name).write_bytes(server)
            if kind == 'missing':
                continue
            for _ in range(2 if kind == 'duplicate' else 1):
                z.writestr(name + '/polka-server', b'' if kind == 'empty' else server)
        z.writestr('unexpected.txt', 'Leave this member in the archive.')
    if kind == 'broken':
        archive.write_bytes(b'Broken archive')
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    (folder / 'SHA256SUMS.txt').write_bytes(
        (f'{digest}  Polka-Source.zip\n{digest}  Polka-Server.zip\n').encode()
    )
PY
cat > "$bin/uname" <<'SH'
#!/bin/sh
case "$1" in -s) echo "$system" ;; -m) echo "$arch" ;; *) exit 1 ;; esac
SH
cat > "$bin/curl" <<'SH'
#!/bin/sh
set -eu
[ "$1" = -q ]
shift
if [ "${1:-}" = --noproxy ]; then
  [ "$*" = '--noproxy * --silent --fail --max-time 2 --output /dev/null http://127.0.0.1:37841/' ] || exit 1
  echo probe >> "$box/probes"
  case "$mode" in busy) exit 0 ;; timeout) exit 28 ;; esac
  [ -f "$box/running" ] || exit 7
  exit 0
fi
proto= redirect= output=
while [ "$#" -gt 1 ]; do
  case "$1" in
    --proto) proto=$2; shift ;;
    --proto-redir) redirect=$2; shift ;;
    --output) output=$2; shift ;;
    --connect-timeout|--max-time|--max-filesize) shift ;;
    --fail|--silent|--show-error|--location) ;;
    *) exit 1 ;;
  esac
  shift
done
[ "$proto" = '=https' ] && [ "$redirect" = '=https' ] || exit 1
case "$1" in "$fixture_base/SHA256SUMS.txt"|"$fixture_base/Polka-Server.zip") ;; *) exit 1 ;; esac
file=${1##*/}
echo "$file" >> "$box/downloads"
cp "$box/$build/$file" "$output"
case "$file/$mode" in
  SHA256SUMS.txt/nohash) sed -n '1p' "$box/$build/$file" > "$output" ;;
  SHA256SUMS.txt/ambiguous) cat "$box/$build/$file" >> "$output" ;;
  SHA256SUMS.txt/malformed) printf '42  Polka-Server.zip\n' > "$output" ;;
  Polka-Server.zip/tampered) printf '!' >> "$output" ;;
  Polka-Server.zip/interrupted) exit 18 ;;
  Polka-Server.zip/local-change) echo changed > "$HOME/.local/bin/polka-server" ;;
esac
SH
cat > "$bin/unzip" <<'SH'
#!/bin/sh
set -eu
echo "$1 $3" >> "$box/extractions"
if [ -n "$real_unzip" ]; then exec "$real_unzip" "$@"; fi
# Git Bash can lack Info-ZIP. Read the actual ZIP bytes with the same two operations.
archive=$2
if command -v cygpath >/dev/null 2>&1; then archive=$(cygpath -m "$2"); fi
exec python3 - "$1" "$archive" "$3" <<'PY'
import sys, zipfile
action, path, member = sys.argv[1:]
with zipfile.ZipFile(path) as archive:
    entries = [e for e in archive.infolist() if e.filename == member]
    if not entries:
        sys.exit(1)
    for entry in entries:
        if action == '-Z1':
            sys.stdout.buffer.write((entry.filename + '\n').encode())
        elif action == '-p':
            sys.stdout.buffer.write(archive.read(entry))
        else:
            sys.exit(1)
PY
SH
cat > "$bin/mv" <<'SH'
#!/bin/sh
echo "$3" >> "$box/renames"
case "$mode/${3:-}" in replace-error/*/polka-server) exit 1 ;; esac
exec "$real_mv" "$@"
SH
cat > "$bin/codex" <<'SH'
#!/bin/sh
set -eu
printf '%s\n' "$2" >> "$box/calls"
printf 'TEST_SECRET\n'
case "$1/$2/$3/$#" in
  mcp/get/polka/3)
    if [ "$mode" = config-error ]; then echo TEST_SECRET >&2; exit 1; fi
    if [ -f "$box/registered" ]; then exit 0; fi
    if [ "$mode" = mixed-error ]; then echo TEST_SECRET >&2; fi
    echo "Error: No MCP server named 'polka' found." >&2
    exit 1 ;;
  mcp/add/polka/6)
    [ "$4" = -- ] && [ "$6" = --mcp ] && [ -x "$5" ] || exit 1
    [ "$mode" != add-error ] || { echo TEST_SECRET >&2; exit 1; }
    printf '%s\n' "$5" > "$box/registered" ;;
  *) exit 1 ;;
esac
SH
chmod 700 "$bin"/*
export PATH="$bin:$PATH"
for name in curl codex unzip uname mv; do
  [ "$(command -v "$name")" = "$bin/$name" ] || fail "Could not isolate $name."
done
cd "$box"
log=$box/result
dest=$home/.local/bin
program=$dest/polka-server
verify() {
  if grep -Fq TEST_SECRET "$log"; then fail 'Codex details leaked.'; fi
  [ ! -e "$box/started" ] || fail 'The installer ran the server.'
  [ ! -e "$POLKA_DATA" ] || fail 'The installer touched library data.'
  [ ! -e "$dest/.polka-server.install" ] || fail 'Temporary files were left behind.'
}
run() {
  cat "$installer" | sh -s -- "$@" > "$log" 2>&1 || { verify; cat "$log" >&2; fail 'Expected success.'; }
  verify
}
reject() {
  if sh "$installer" "$@" > "$log" 2>&1; then fail 'Expected a failure.'; fi
  verify
}
if sed '$d' "$installer" | sh -s -- --client codex > "$log" 2>&1; then fail 'Truncated script ran.'; fi
for version in '' latest v1.2.3 1.2 1..3 1.2.03 1.2.3-beta '1.2.3/../../other' '1.2.3
4.5.6'; do
  reject --version "$version"
done
reject --version
reject --client
reject --client other
reject --client codex --client codex
reject --version 1.3.0 --version 1.3.0
reject --install-dir relative
reject --unknown
arch=aarch64
reject
arch=x86_64
[ ! -e "$box/downloads" ] && [ ! -e "$box/calls" ] || fail 'Unexpected external command.'

other="$box/another location"
mkdir "$other"
echo foreign > "$other/polka-server"
reject --install-dir "$other"
[ "$(cat "$other/polka-server")" = foreign ] || fail 'Replaced an unrelated file.'
mkdir "$other/.polka-server.install"
reject --install-dir "$other"
[ -d "$other/.polka-server.install" ] || fail 'Removed another staging directory.'
[ ! -e "$box/downloads" ] || fail 'Downloaded before checking the destination.'

for mode in nohash ambiguous malformed interrupted tampered; do reject; done
[ ! -e "$box/extractions" ] && [ ! -e "$program" ] || fail 'Extracted before checksum validation.'
mode=ok
for build in missing duplicate empty broken; do reject; done
[ ! -e "$program" ] || fail 'Accepted an invalid server.'
build=first
run
cmp "$program" "$box/first/linux-amd64"
[ -x "$program" ] && [ ! -e "$box/calls" ] || fail 'Unexpected default client setup.'
printf '%s\n' "$program" > "$box/program"
python3 - <<'PY'
import pathlib, shlex
program = pathlib.Path('program').read_text().strip()
line = next(s.strip() for s in pathlib.Path('result').read_text().splitlines() if s.strip().startswith('codex '))
assert shlex.split(line) == ['codex', 'mcp', 'add', 'polka', '--', program, '--mcp']
PY
for mode in config-error mixed-error add-error; do
  reject --client codex
  [ ! -e "$box/registered" ] || fail 'Replaced an unknown client configuration.'
done
mode=ok
: > "$box/renames"
run --client codex
cmp "$box/program" "$box/registered"
run --client codex
printf 'foreign command\n' > "$box/registered"
run --client codex
[ "$(cat "$box/registered")" = 'foreign command' ] || fail 'Replaced an existing Codex entry.'
[ "$(grep -c '^add$' "$box/calls")" = 2 ] || fail 'Duplicated Codex registration.'
[ ! -s "$box/renames" ] || fail 'Replaced an identical installation.'

build=second
fixture_base=https://github.com/kuderr/polka/releases/download/v1.3.0
for mode in tampered replace-error; do
  reject --version 1.3.0
  cmp "$program" "$box/first/linux-amd64"
done
mode=ok
run --version 1.3.0
cmp "$program" "$box/second/linux-amd64"
mode=local-change
reject --version 1.3.0
mode=ok
: > "$box/downloads"
reject --version 1.3.0
[ "$(cat "$program")" = changed ] && [ ! -s "$box/downloads" ] || fail 'Ignored a modified file.'

system=Darwin
for arch in x86_64 arm64; do
  run --install-dir "$box/Mac $arch" --version 1.3.0
  cmp "$box/Mac $arch/polka-server" "$box/second/macos-universal"
done
[ ! -e "$box/unexpected.txt" ] && [ ! -e "$dest/unexpected.txt" ] || fail 'Extracted extra files.'
printf '%s\n' 'POSIX INSTALL PASS · platforms, checksums, atomic updates, ownership and isolated Codex setup'

# Use a fake systemd user manager and loopback endpoint. The supplied
# release, if any, is extracted separately below and is never executed.
(
  export HOME="$box/Mira's & 25%h \${USER} = files"
  export XDG_CONFIG_HOME="$HOME/.config" XDG_DATA_HOME="$HOME/data"
  export POLKA_BIND=0.0.0.0:9999
  unset POLKA_DATA
  export arch=x86_64 build=first fixture_base=https://github.com/kuderr/polka/releases/latest/download
  program=$HOME/.local/bin/polka-server
  mkdir -p "$HOME"
  cat > "$bin/systemctl" <<'SH'
#!/bin/sh
set -eu
[ "$1" = --user ] || exit 1
shift
echo "$*" >> "$box/manager"
case "$*" in
  'show --property=Version --value') [ "$mode" != offline ] ;;
  'show --property=FragmentPath --value polka-server.service')
    if [ "$mode" = foreign ]; then echo '/foreign.service'
    elif [ -f "$unit_file" ]; then echo "$unit_file"; fi ;;
  'show --property=DropInPaths --value polka-server.service') [ "$mode" != override ] || echo '/custom.conf' ;;
  'is-active --quiet polka-server.service') [ -f "$box/running" ] ;;
  'daemon-reload') : ;;
  'start polka-server.service'|'restart polka-server.service')
    [ -f "$unit_file" ]
    if [ "$mode" = failed ]; then rm -f "$box/running"; exit 0; fi
    if [ "$mode" = failed-update ] && cmp -s "$HOME/.local/bin/polka-server" "$box/second/linux-amd64"; then
      rm -f "$box/running"
      exit 1
    fi
    touch "$box/running" ;;
  'enable polka-server.service') touch "$box/enabled" ;;
  'disable polka-server.service') rm -f "$box/enabled" ;;
  'stop polka-server.service') rm -f "$box/running" ;;
  *) exit 1 ;;
esac
SH
  cat > "$bin/flock" <<'SH'
#!/bin/sh
[ "$mode" != locked ]
SH
  cat > "$bin/sleep" <<'SH'
#!/bin/sh
[ "$1" = 1 ]
SH
  chmod 700 "$bin"/*
  for name in systemctl sleep flock curl; do
    [ "$(command -v "$name")" = "$bin/$name" ] || fail "Could not isolate $name."
  done
  : > "$box/calls"
  attempt() {
    want=$1
    shift
    got=success
    cat "$installer" | sh -s -- "$@" > "$log" 2>&1 || got=error
    ! grep -Fq TEST_SECRET "$log" || fail 'Leaked service or key details.'
    [ ! -s "$box/calls" ] && [ ! -e "$box/started" ] || fail 'Invoked Codex or ran an archive member directly.'
    [ "$want" = "$got" ] || { cat "$log" >&2; fail "Expected $want for $system $mode $*."; }
  }
  system=Darwin
  for op in --service --stop-service --remove-service; do attempt error "$op"; done
  system=Linux
  unit_file=$XDG_CONFIG_HOME/systemd/user/polka-server.service
  library=$XDG_DATA_HOME/Polka/Library
  member=linux-amd64
  export unit_file
  mkdir -p "${unit_file%/*}" "$library"
  echo TEST_SECRET > "$library/access.key"
  touch "$library/instance.lock"
  : > "$box/downloads"
  attempt error --service --client codex
  attempt error --client codex --remove-service
  attempt error --service --stop-service
  attempt error --stop-service --version 1.3.0
  attempt error --remove-service --version 1.3.0
  attempt error --service --service
  for mode in offline busy timeout locked foreign; do attempt error --service; done
  mode=override; attempt error --service
  mode=ok
  echo foreign > "$unit_file"
  for op in --service --stop-service --remove-service; do attempt error "$op"; done
  [ "$(cat "$unit_file")" = foreign ] && [ ! -s "$box/downloads" ] || fail 'Overwrote a service or contacted the network.'
  rm "$unit_file"
  mode=tampered
  attempt error --service
  [ ! -e "$unit_file" ] || fail 'Service registered before verifying ZIP.'
  mode=failed
  attempt error --service
  [ ! -e "$unit_file" ] && [ ! -e "$box/enabled" ] || fail 'Broken service still registered.'
  mode=ok
  attempt success --service
  grep -Fq 'http://127.0.0.1:37841/' "$log"
  grep -Fq "$library/access.key" "$log"
  grep -Fq 'loginctl enable-linger' "$log"
  grep -Fq -- '--remove-service' "$log"
  [ -f "$box/running" ] && [ -f "$box/enabled" ] || fail 'Service not started at login.'
  cmp "$program" "$box/first/$member"
  grep -Fxq 'Environment=POLKA_BIND=127.0.0.1:37841' "$unit_file"
  grep -Fxq 'Restart=no' "$unit_file"
  escaped=$(printf '%s\n' "$program" | sed 's/%/%%/g')
  grep -Fxq "Environment=\"POLKA_PROGRAM=$escaped\"" "$unit_file"
  if command -v systemd-analyze >/dev/null 2>&1; then systemd-analyze verify "$unit_file"; fi
  cp "$unit_file" "$box/original"
  : > "$box/manager"
  : > "$box/renames"
  attempt success --service
  ! grep -Eq '^restart ' "$box/manager" || fail 'Restarted an identical running service.'
  [ ! -s "$box/renames" ] || fail 'Replaced identical bytes.'
  cmp "$unit_file" "$box/original"
  build=second
  mode=failed-update
  attempt error --service
  cmp "$program" "$box/first/$member"
  [ -f "$box/running" ] || fail 'Previous service failed to recover.'
  mode=ok
  attempt success --service
  cmp "$program" "$box/second/$member"
  : > "$box/downloads"
  echo edited >> "$unit_file"
  attempt error --remove-service
  [ -f "$box/running" ] || fail 'Stopped a modified service.'
  cp "$box/original" "$unit_file"
  attempt success --stop-service
  [ -f "$unit_file" ] && [ ! -e "$box/running" ] || fail 'Stop removed login startup or left service running.'
  attempt success --remove-service
  attempt success --remove-service
  [ ! -e "$unit_file" ] && [ ! -e "$box/enabled" ] && [ ! -s "$box/downloads" ] || fail 'Incomplete offline removal.'
  cmp "$program" "$box/second/$member"
  [ "$(cat "$library/access.key")" = TEST_SECRET ] || fail 'Modified library data.'
  export POLKA_DATA="$HOME/Other & 25%h library"
  mkdir "$POLKA_DATA"
  echo TEST_SECRET > "$POLKA_DATA/access.key"
  attempt success --service
  grep -Fq "$POLKA_DATA/access.key" "$log"
  attempt success --remove-service
  [ ! -e "$box/running" ] && [ ! -e "$unit_file" ] || fail 'Active service survived removal.'
  printf '%s\n' 'SERVICE PASS · systemd mock, localhost, startup, updates and offline removal'
)

if [ -d "$box/release" ]; then
  build=release
  fixture_base=https://github.com/kuderr/polka/releases/latest/download
  arch=x86_64
  for system in Linux Darwin; do
    dest="$box/release $system"
    run --install-dir "$dest"
    # Git Bash derives -x from file contents and cannot set it on ELF or Mach-O binaries.
    if ! command -v cygpath >/dev/null 2>&1; then
      [ -x "$dest/polka-server" ] || fail 'The installed release is not executable.'
    fi
    : > "$box/renames"
    run --install-dir "$dest" --client codex
    [ ! -x "$dest/polka-server" ] || [ ! -s "$box/renames" ] || fail 'Replaced an identical release.'
    [ "$(cat "$box/registered")" = 'foreign command' ] || fail 'Changed an existing Codex entry.'
  done
  python3 - <<'PY'
import pathlib, zipfile
with zipfile.ZipFile("release/Polka-Server.zip") as archive:
    for system, member in [("Linux", "linux-amd64"), ("Darwin", "macos-universal")]:
        program = pathlib.Path(f"release {system}/polka-server")
        assert program.read_bytes() == archive.read(f"{member}/polka-server")
PY
  printf '%s\n' 'RELEASE INSTALL PASS · Linux and universal macOS binaries match the supplied archive'
fi
