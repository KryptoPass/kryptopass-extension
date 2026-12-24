set shell := ["bash", "-uc"]

default:
    @just --list

# Compila la extensión (.output/chrome-mv3) y el host.
build:
    pnpm install --frozen-lockfile
    test -f public/model/model.onnx || tools/fetch-model.sh
    pnpm build
    cargo build --release --manifest-path host/Cargo.toml

# Tipos, formato y clippy.
lint:
    pnpm check
    cd host && cargo fmt --check && cargo clippy --all-targets -- -D warnings

# Registra el host en un navegador (carpeta dentro de ~/.config).
install-host browser="BraveSoftware/Brave-Origin" bin=(env("HOME") + "/.local/bin"): build
    tools/install-host.sh {{ quote(browser) }} {{ quote(bin) }}

uninstall-host browser="BraveSoftware/Brave-Origin":
    rm -f "${XDG_CONFIG_HOME:-$HOME/.config}"/{{ quote(browser) }}/NativeMessagingHosts/org.kryptopass.fill.json

# Páginas de prueba en http://una.localhost:8722 y http://varias.localhost:8722.
pages:
    python3 -m http.server 8722 --bind 127.0.0.1 --directory pages
