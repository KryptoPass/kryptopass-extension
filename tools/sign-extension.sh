#!/usr/bin/env bash
# Packs and signs a built extension with the project's key.
# Usage: sign-extension.sh [built folder] [output folder]
#
# The key stays encrypted with OpenPGP (KRYPTOPASS_EXTENSION_KEY). The browser
# that packs it only reads files, so it is in memory (tmpfs) while it does.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
built="$(realpath "${1:-$root/.output/chrome-mv3}")"
out="$(realpath -m "${2:-$root/dist}")"
key="${KRYPTOPASS_EXTENSION_KEY:-$root/../release-keys/extension.pem.gpg}"
signer="${KRYPTOPASS_RELEASE_SIGNER:-releases@kryptopass.org}"
[[ -r "$key" ]] || { echo "No está la clave: $key" >&2; exit 1; }
[[ -f "$built/model/model.onnx" ]] || { echo "Falta el modelo en $built (tools/fetch-model.sh)" >&2; exit 1; }
[[ ! -e "$built/content-scripts/view.js" ]] || { echo "Es la compilación del visor; usa pnpm build" >&2; exit 1; }

browser="${KRYPTOPASS_PACK_BROWSER:-}"
for name in chromium google-chrome-stable brave brave-origin; do
  [[ -n "$browser" ]] || browser="$(command -v "$name" || true)"
done
[[ -n "$browser" ]] || { echo "Hace falta un navegador basado en Chromium" >&2; exit 1; }

umask 077
work="$(mktemp -d "${XDG_RUNTIME_DIR:?}/kryptopass-sign.XXXXXX")"
trap 'rm -rf "$work"' EXIT
[[ "$(stat -f -c %T "$work")" == tmpfs ]] || { echo "$XDG_RUNTIME_DIR no está en memoria" >&2; exit 1; }
gpg --quiet --batch --decrypt --output "$work/key.pem" "$key"
cp -r "$built" "$work/extension"
"$browser" --user-data-dir="$work/profile" --no-first-run --password-store=basic \
  --pack-extension="$work/extension" --pack-extension-key="$work/key.pem" >"$work/log" 2>&1 || true
[[ -s "$work/extension.crx" ]] || { cat "$work/log" >&2; echo "No se pudo empaquetar" >&2; exit 1; }

version="$(python3 -I "$root/tools/extension_info.py" "$work/extension.crx" version)"
mkdir -p "$out"
crx="$out/kryptopass-extension-$version.crx"
install -m 644 "$work/extension.crx" "$crx"
gpg --quiet --batch --yes --local-user "$signer" --armor --detach-sign --output "$crx.asc" "$crx"
chmod 644 "$crx.asc"
echo "$crx"
