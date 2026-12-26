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

# Pruebas de los paquetes y casos de guardado en Chromium (tests/browser/README.md).
test: build
    pnpm test
    pnpm test:browser

# Firma .output/chrome-mv3 y deja el .crx en dist/. GnuPG pide la contraseña.
sign:
    tools/sign-extension.sh

# Instala el host y la extensión firmada junto a KryptoPass (por defecto ~/.local).
# Luego se activa en KryptoPass: Ajustes, Navegadores.
install crx prefix=(env("HOME") + "/.local"):
    cmake -S . -B host/target/cmake -DCMAKE_INSTALL_PREFIX={{ quote(prefix) }} -DKRYPTOPASS_CARGO_TARGET_DIR={{ quote(justfile_directory() / "host/target") }} -DKRYPTOPASS_EXTENSION_CRX={{ quote(absolute_path(crx)) }}
    cmake --build host/target/cmake
    cmake --install host/target/cmake

# Quita exactamente lo que instaló el último `just install`.
uninstall:
    cmake --build host/target/cmake --target uninstall

# Desarrollo: registra el host para la carpeta sin firmar cargada a mano
# (carpeta del navegador dentro de ~/.config).
install-host browser="BraveSoftware/Brave-Origin" bin=(env("HOME") + "/.local/bin"): build
    tools/install-host.sh {{ quote(browser) }} {{ quote(bin) }}

uninstall-host browser="BraveSoftware/Brave-Origin":
    rm -f "${XDG_CONFIG_HOME:-$HOME/.config}"/{{ quote(browser) }}/NativeMessagingHosts/org.kryptopass.fill.json

# Páginas de prueba en http://una.localhost:8722 y http://varias.localhost:8722.
pages:
    python3 -m http.server 8722 --bind 127.0.0.1 --directory pages
