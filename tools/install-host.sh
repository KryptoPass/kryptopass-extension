#!/usr/bin/env bash
# Registers the native host in one browser profile folder.
set -euo pipefail
browser="${1:-BraveSoftware/Brave-Origin}"
root="$(cd "$(dirname "$0")/.." && pwd)"
folder="${XDG_CONFIG_HOME:-$HOME/.config}/$browser"
[[ -d "$folder" ]] || { echo "No existe $folder" >&2; exit 1; }
mkdir -p "$folder/NativeMessagingHosts"
cat > "$folder/NativeMessagingHosts/org.kryptopass.fill.json" <<JSON
{
  "name": "org.kryptopass.fill",
  "description": "KryptoPass",
  "path": "$root/host/target/release/kryptopass-extension-host",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://gggicpphoadjfahmibceegdcckkadgdh/"]
}
JSON
echo "Registrado en $folder"
