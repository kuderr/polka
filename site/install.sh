#!/bin/sh
# The final parenthesis must arrive before a piped installer can run.
(
  set -eu
  umask 077
  fail() {
    printf 'Polka installer failed. %s\n' "$1" >&2
    exit 1
  }
  usage() {
    printf '%s\n' 'Usage: sh install.sh [--client codex] [--version x.y.z] [--install-dir /absolute/path]'
  }
  digest() {
    if command -v sha256sum >/dev/null 2>&1; then
      line=$(sha256sum < "$1") || return 1
    else
      line=$(shasum -a 256 < "$1") || return 1
    fi
    value=${line%% *}
    case "$value" in *[!0-9a-f]*|'') return 1 ;; esac
    [ "${#value}" -eq 64 ] || return 1
    printf '%s\n' "$value"
  }
  download() {
    curl -q --proto '=https' --proto-redir '=https' --fail --silent --show-error --location \
      --connect-timeout 15 --max-time 300 --max-filesize "$2" \
      --output "$stage/$1" "$release/$1" </dev/null || fail "Could not download $1."
  }

  client=
  version=
  directory=
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --client)
        [ "$#" -ge 2 ] && [ "$2" = codex ] && [ -z "$client" ] || fail 'Use --client codex once.'
        client=codex ;;
      --version)
        [ "$#" -ge 2 ] && [ -z "$version" ] || fail 'Supply one release version.'
        case "$2" in *[!0-9.]*|'') fail 'Use a release version like 1.3.0.' ;; esac
        printf '%s\n' "$2" | grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' ||
          fail 'Use a release version like 1.3.0.'
        version=$2 ;;
      --install-dir)
        [ "$#" -ge 2 ] && [ -n "$2" ] && [ -z "$directory" ] || fail 'Supply one installation directory.'
        directory=$2 ;;
      --help|-h) usage; exit 0 ;;
      *) usage >&2; exit 1 ;;
    esac
    shift 2
  done

  if [ -z "$directory" ]; then
    [ -n "${HOME:-}" ] || fail 'Set HOME or provide --install-dir.'
    directory=$HOME/.local/bin
  fi
  case "$directory" in /*) ;; *) fail 'Use an absolute installation directory.' ;; esac
  case "$directory" in *[[:cntrl:]]*) fail 'The path contains control characters.' ;; esac
  while [ "${directory%/}" != "$directory" ]; do directory=${directory%/}; done
  [ -n "$directory" ] && [ ! -L "$directory" ] || fail 'Choose a regular installation directory.'

  case "$(uname -s)/$(uname -m)" in
    Linux/x86_64|Linux/amd64) member=linux-amd64/polka-server ;;
    Darwin/x86_64|Darwin/arm64) member=macos-universal/polka-server ;;
    *) fail 'Supported platforms are Linux x86_64 and macOS on Intel or Apple Silicon.' ;;
  esac
  for tool in curl unzip awk grep sed; do
    command -v "$tool" >/dev/null 2>&1 || fail "Install $tool and try again."
  done
  command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 ||
    fail 'Install sha256sum or shasum and try again.'
  if [ "$client" = codex ]; then
    command -v codex >/dev/null 2>&1 || fail 'Install the Codex CLI or omit --client codex.'
  fi

  mkdir -p "$directory" || fail 'Could not create the installation directory.'
  directory=$(CDPATH= cd -P "$directory" && pwd -P) || fail 'Could not open the installation directory.'
  [ "$directory" != / ] || fail 'Choose a regular installation directory.'
  program=$directory/polka-server
  receipt=$directory/.polka-server.sha256
  stage=$directory/.polka-server.install
  # The private staging directory also prevents concurrent updates of the same installation.
  mkdir "$stage" 2>/dev/null || fail 'Cannot stage the download. Check permissions and other installers.'
  cleanup() {
    rm -f "$stage/SHA256SUMS.txt" "$stage/Polka-Server.zip" "$stage/server" "$stage/receipt"
    rmdir "$stage"
  }
  trap cleanup 0
  trap 'exit 1' HUP INT TERM

  # Check ownership before downloading, then again before replacing any local file.
  check_installation() {
    [ ! -L "$program" ] && [ ! -L "$receipt" ] || fail 'Refusing to replace a symbolic link.'
    if [ -e "$receipt" ]; then
      [ -f "$receipt" ] && IFS= read -r label < "$receipt" && [ "$label" = 'Polka MCP installer v1' ] ||
        fail 'The existing installation receipt is unrecognized.'
    fi
    previous=
    if [ -e "$program" ]; then
      [ -f "$program" ] && [ -f "$receipt" ] || fail 'An unmanaged polka-server already exists.'
      previous=$(digest "$program") || fail 'Could not read the installed server.'
      grep -Fxq "$previous" "$receipt" || fail 'The installed server was modified. Use another directory.'
    fi
  }
  check_installation
  release=https://github.com/kuderr/polka/releases
  if [ -n "$version" ]; then
    release=$release/download/v$version
  else
    release=$release/latest/download
  fi
  download SHA256SUMS.txt 1048576
  expected=$(awk '
    { sub(/\r$/, "") }
    $2 == "Polka-Server.zip" || $2 == "*Polka-Server.zip" {
      if (length($1) != 64 || $0 !~ /^[[:xdigit:]]+ [ *]Polka-Server[.]zip$/) bad = 1
      count++
      hash = tolower($1)
    }
    END { if (bad || count != 1) exit 1; print hash }
  ' "$stage/SHA256SUMS.txt") || fail 'Expected exactly one SHA-256 entry for Polka-Server.zip.'
  download Polka-Server.zip 268435456
  actual=$(digest "$stage/Polka-Server.zip") || fail 'Could not calculate the archive checksum.'
  [ "$actual" = "$expected" ] || fail 'The archive checksum does not match the release manifest.'

  unset UNZIP UNZIPOPT ZIPINFO ZIPINFOOPT
  listing=$(unzip -Z1 "$stage/Polka-Server.zip" "$member" </dev/null) || fail 'Missing server in archive.'
  [ "$listing" = "$member" ] || fail 'The archive contains ambiguous server entries.'
  unzip -p "$stage/Polka-Server.zip" "$member" > "$stage/server" </dev/null || fail 'Extraction failed.'
  [ -s "$stage/server" ] || fail 'The extracted server is empty.'
  chmod 700 "$stage/server"
  next=$(digest "$stage/server") || fail 'Could not check the extracted server.'

  check_installation
  if [ "$previous" != "$next" ] || [ ! -x "$program" ]; then
    # Retain both hashes so an interruption between the two renames is recoverable.
    printf '%s\n' 'Polka MCP installer v1' "$next" > "$stage/receipt"
    if [ -n "$previous" ]; then printf '%s\n' "$previous" >> "$stage/receipt"; fi
    mv -f "$stage/receipt" "$receipt"
    mv -f "$stage/server" "$program"
  fi
  printf 'Installed %s\n' "$program"
  printf '%s\n' 'For other MCP clients, use this executable with the single argument --mcp.'
  if [ "$client" = codex ]; then
    # A CLI error must never be treated as permission to overwrite an existing entry.
    if diagnostic=$(codex mcp get polka </dev/null 2>&1 >/dev/null); then
      printf '%s\n' 'Codex already has a polka entry. Its configuration was left unchanged.'
    else
      [ "$diagnostic" = "Error: No MCP server named 'polka' found." ] ||
        fail 'Could not check the existing Codex configuration.'
      codex mcp add polka -- "$program" --mcp </dev/null >/dev/null 2>&1 ||
        fail 'Could not register Polka with Codex.'
      printf '%s\n' 'Registered Polka with Codex. Start a new chat to use it.'
    fi
  else
    quoted=$(printf '%s' "$program" | sed "s/'/'\\\\''/g")
    printf "If Codex has no polka entry, run\n  codex mcp add polka -- '%s' --mcp\n" "$quoted"
  fi
)
