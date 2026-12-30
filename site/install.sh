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
    printf '%s\n' 'Usage: sh install.sh [--client codex | --service] [--version x.y.z] [--install-dir /absolute/path]' \
      '       sh install.sh --stop-service | --remove-service [--install-dir /absolute/path]'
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
  service=
  version=
  directory=
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --service|--stop-service|--remove-service)
        [ -z "$service" ] || fail 'Choose one service operation.'
        service=$1
        shift
        continue ;;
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

  system=$(uname -s)
  case "$system/$(uname -m)" in
    Linux/x86_64|Linux/amd64) member=linux-amd64/polka-server ;;
    Darwin/x86_64|Darwin/arm64) member=macos-universal/polka-server ;;
    *) fail 'Supported platforms are Linux x86_64 and macOS on Intel or Apple Silicon.' ;;
  esac
  # The manager receives literal paths. Neither the unit nor the installer
  # reads the key. An occupied port must not count as a successful launch.
  unit_escape() { printf '%s\n' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/%/%%/g'; }
  service_config() {
    # Environment= does not expand dollars. The : prefix also disables
    # systemd's variable substitution in the fixed command below.
    cat <<EOF
# Managed by the Polka installer
[Unit]
Description=Polka local web server

[Service]
Type=exec
Environment=POLKA_BIND=127.0.0.1:37841
Environment="POLKA_DATA=$(unit_escape "$data")"
Environment="POLKA_PROGRAM=$(unit_escape "$program")"
ExecStart=:/bin/sh -c 'exec "\$POLKA_PROGRAM"'
Restart=no
UMask=0077

[Install]
WantedBy=default.target
EOF
  }
  owned_unit() {
    [ ! -L "$unit" ] && [ -f "$unit" ] && service_config | cmp -s - "$unit"
  }
  check_service() {
    existing=no
    if [ -e "$unit" ] || [ -L "$unit" ]; then
      owned_unit || fail 'Service file differs. Check --install-dir and POLKA_DATA. No changes made.'
      existing=yes
    fi
    systemctl --user show --property=Version --value >/dev/null 2>&1 ||
      fail 'No systemd user session. Run as the signed-in user without sudo.'
    fragment=$(systemctl --user show --property=FragmentPath --value "$label_name" 2>/dev/null || :)
    if [ -n "$fragment" ]; then
      [ "$existing" = yes ] && [ "$fragment" = "$unit" ] ||
        fail 'Another unit already uses the name polka-server.service.'
    fi
    overrides=$(systemctl --user show --property=DropInPaths --value "$label_name" 2>/dev/null || :)
    [ -z "$overrides" ] && [ ! -d "$unit.d" ] || fail 'Remove custom systemd overrides first.'
  }
  running() {
    systemctl --user is-active --quiet "$label_name"
  }
  stop_service() {
    owned_unit && systemctl --user stop "$label_name"
  }
  remove_service() {
    stop_service || return 1
    systemctl --user disable "$label_name" || return 1
    owned_unit && rm "$unit" || return 1
    systemctl --user daemon-reload
  }
  probe() {
    curl -q --noproxy '*' --silent --fail --max-time 2 --output /dev/null "$url" </dev/null
  }
  preflight() {
    if [ "$existing" = yes ] && running; then return; fi
    if [ -f "$data/instance.lock" ] && command -v flock >/dev/null 2>&1; then
      flock -n "$data/instance.lock" true 2>/dev/null ||
        fail 'Library already open. Save drafts and quit Polka, including the tray, then retry.'
    fi
    if probe; then code=0; else code=$?; fi
    [ "$code" = 7 ] ||
      fail 'Port 37841 is busy or unreachable. Save drafts and quit Polka or stop the other server first.'
  }
  start_service() {
    systemctl --user daemon-reload || return 1
    systemctl --user "$action" "$label_name" || return 1
    # A launcher may report success just before the process exits (busy
    # library, incompatible OS). Require two consecutive healthy responses.
    delay=0
    ready=no
    while [ "$delay" -lt 12 ]; do
      if running && [ -s "$data/access.key" ] && probe && running; then
        if [ "$ready" = yes ]; then return 0; fi
        ready=yes
      else
        ready=no
      fi
      sleep 1
      delay=$((delay + 1))
    done
    return 1
  }
  print_controls() {
    printf '%s\n' 'Status: systemctl --user status polka-server.service' \
      'Stop: systemctl --user stop polka-server.service' 'Start: systemctl --user start polka-server.service'
  }
  if [ -n "$service" ]; then
    [ -z "$client" ] || fail 'Choose either a service operation or --client codex.'
    [ "$service" = --service ] || [ -z "$version" ] || fail 'Only --service accepts --version.'
    url=http://127.0.0.1:37841/
    [ "$system" = Linux ] || fail 'Service operations require Linux with systemd --user.'
    label_name=polka-server.service
    unit=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/$label_name
    data=${XDG_DATA_HOME:-$HOME/.local/share}/Polka/Library
    data=${POLKA_DATA:-$data}
    for path in "$unit" "$data"; do
      case "$path" in /*[[:cntrl:]]*|/) fail 'Invalid service path.' ;; /*) ;; *) fail 'Use absolute paths.' ;; esac
    done
    if [ -d "$directory" ]; then directory=$(CDPATH= cd -P "$directory" && pwd -P); fi
    program=$directory/polka-server
    if [ "$service" != --service ] && [ ! -e "$unit" ] && [ ! -L "$unit" ]; then
      printf '%s\n' 'No managed Polka service is installed.'
      exit 0
    fi
    check_service
    case "$service" in
      --remove-service)
        remove_service || fail 'Could not remove the service. Check the user service manager.'
        printf '%s\n' 'Removed Polka service. Program and library preserved.'
        exit 0 ;;
      --stop-service)
        stop_service || fail 'Could not stop the service.'
        printf '%s\n' 'Stopped Polka. Login startup is still configured.'
        print_controls
        exit 0 ;;
    esac
  fi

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
  temporary=
  cleanup() {
    if [ -n "$temporary" ]; then rm -f "$temporary"; fi
    rm -f "$stage/previous"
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
  if [ "$service" = --service ]; then preflight; fi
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
  if [ "$service" = --service ]; then
    check_service
    preflight
    was_running=no
    if [ "$existing" = yes ]; then
      if running; then was_running=yes; fi
      if [ -n "$previous" ] && [ "$previous" != "$next" ]; then ln "$program" "$stage/previous"; fi
    fi
  fi
  if [ "$previous" != "$next" ] || [ ! -x "$program" ]; then
    # Retain both hashes so an interruption between the two renames is recoverable.
    printf '%s\n' 'Polka MCP installer v1' "$next" > "$stage/receipt"
    if [ -n "$previous" ]; then printf '%s\n' "$previous" >> "$stage/receipt"; fi
    mv -f "$stage/receipt" "$receipt"
    mv -f "$stage/server" "$program"
  fi
  printf 'Installed %s\n' "$program"
  if [ "$service" = --service ]; then
    action=start
    if [ "$existing" = no ]; then
      parent=${unit%/*}
      mkdir -p "$parent" || fail 'Could not create the user service directory.'
      # Link a complete file in place without replacing an existing entry.
      temporary=$(mktemp "$parent/.polka-service.XXXXXXXX") || fail 'Cannot stage the service file.'
      service_config > "$temporary"
      ln "$temporary" "$unit" || fail 'Could not install the service without overwriting an existing file.'
      rm "$temporary"
      temporary=
    elif [ "$previous" != "$next" ]; then
      action=restart
    fi
    owned_unit || fail 'The service file changed during installation.'
    if ! start_service; then
      if [ "$existing" = no ]; then
        remove_service || printf 'Check the service manager for %s.\n' "$label_name" >&2
      elif [ -f "$stage/previous" ] && [ "$(digest "$program")" = "$next" ]; then
        mv -f "$stage/previous" "$program"
        if [ "$was_running" = yes ]; then start_service || printf '%s\n' 'Check the previous service.' >&2; fi
      fi
      fail 'Server did not start. Save drafts and quit Polka if the library is open. Check port 37841 and the service manager.'
    fi
    systemctl --user enable "$label_name" || fail 'Running, but could not enable login startup.'
    printf 'Open %s\nSign-in key file: %s/access.key\n' "$url" "$data"
    print_controls
    printf '%s\n' 'For a server that stays online after SSH logout, check user lingering:' \
      '  loginctl show-user "$(id -un)" -p Linger' \
      'If disabled, you can enable it for this account (may require administrator approval):' \
      '  loginctl enable-linger "$(id -un)"'
    printf '%s\n' 'Use --stop-service to stop now or --remove-service to remove login startup.'
    exit 0
  fi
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
