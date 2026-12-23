#!/usr/bin/env bash
# Installs the native host next to KryptoPass, the only place where KryptoPass
# trusts it, and registers it in one browser profile folder.
set -euo pipefail
browser="${1:-BraveSoftware/Brave-Origin}"
bin="${2:-$HOME/.local/bin}"
root="$(cd "$(dirname "$0")/.." && pwd)"
folder="${XDG_CONFIG_HOME:-$HOME/.config}/$browser"
[[ -d "$folder" ]] || { echo "No existe $folder" >&2; exit 1; }
[[ -x "$bin/kryptopass-desktop" ]] || { echo "KryptoPass no está en $bin" >&2; exit 1; }
install -m 755 "$root/host/target/release/kryptopass-extension-host" "$bin/"
mkdir -p "$folder/NativeMessagingHosts"
cat > "$folder/NativeMessagingHosts/org.kryptopass.fill.json" <<JSON
{
  "name": "org.kryptopass.fill",
  "description": "KryptoPass",
  "path": "$bin/kryptopass-extension-host",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://gggicpphoadjfahmibceegdcckkadgdh/"]
}
JSON
echo "Registrado en $folder"
