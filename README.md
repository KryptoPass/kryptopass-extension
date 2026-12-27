# KryptoPass para el navegador

**Prototipo.** Rellena accesos con un gesto y ofrece guardar cuentas al entrar
o registrarte. Necesita KryptoPass Desktop con `org.kryptopass.Vault.Fill` y
`org.kryptopass.Vault.Save`.
KryptoPass busca y elige la cuenta contigo. La extensión no recibe la lista.

## Instalar

```sh
just build && just sign                               # dist/kryptopass-extension-VERSIÓN.crx
just install dist/kryptopass-extension-0.1.0.crx      # en ~/.local, junto a KryptoPass
```

Después, en KryptoPass: **Ajustes → Navegadores → Instalar**, y reinicia el
navegador. Chromium instala y retira solo las extensiones anunciadas en la carpeta
`External Extensions` de su perfil; no hace falta ser administrador ni usar la tienda. Si
la quitas desde el navegador, él mismo impide que otro programa la reinstale.

La clave privada que firma vive cifrada fuera del repo (`KRYPTOPASS_EXTENSION_KEY`) y de
ella sale el identificador. Solo se descifra en memoria mientras se empaqueta. Las
distribuciones usan el `.crx` ya firmado de la versión: ver `kryptopass-packaging`.

## Desarrollar en Brave

Usa un perfil aislado y cuentas inventadas. El instalador coloca el host junto
a `kryptopass-desktop` (por defecto en `~/.local/bin`) y registra el manifiesto en
el directorio de configuración del navegador. Usa el mismo `XDG_CONFIG_HOME`
para instalar y arrancar Brave.

```sh
just install-host   # compila y registra el host en Brave Origin
just pages          # páginas de prueba
```

1. En `brave://extensions`, activa el modo de desarrollador y carga
   `.output/chrome-mv3` con «Cargar descomprimida».
2. Abre <http://una.localhost:8722> o <http://varias.localhost:8722>.
3. Pulsa `Alt+K`, el botón de la barra o el clic derecho en un campo.
4. Para probar el guardado, escribe datos inventados en
   <http://localhost:8722/login.html> o <http://localhost:8722/registro.html>
   y envía el formulario. Las páginas de prueba avanzan sin enviar los valores.

Puedes indicar el navegador y el directorio de binarios con
`just install-host BraveSoftware/Brave-Browser /ruta/al/bin`.
`just uninstall-host` retira el registro del navegador y conserva el ejecutable.
El atajo se cambia en `brave://extensions/shortcuts`.

### Ver qué entiende

`pnpm build:view` compila en la misma carpeta una versión que dibuja sobre cada
página los formularios que encuentra, para qué cree el modelo que son, qué es cada
campo y qué harían las reglas. La etiqueta abre el texto exacto que lee el modelo.
No muestra lo escrito en los campos. `pnpm build` vuelve a la versión normal.

## Si algo falla

Clic derecho en el icono de la extensión, «Ver registro». Cada línea dice la fase y el
motivo. `hostNotInstalled` es que falta conectar el navegador con KryptoPass: actívalo en
Ajustes, Navegadores, o con `just install-host` si la extensión se cargó a mano.

## Cómo funciona

| Carpeta | Qué hace |
|---|---|
| `entrypoints/` | Eventos de WXT, atajos e insignia |
| `packages/page-messages/` | Tipos y validación de mensajes entre la página y la extensión |
| `packages/page-parser/` | Describe los grupos de campos y conserva sus nodos en la página |
| `packages/heuristics/` | Clasifica el formulario y propone destinos en el service worker |
| `packages/log/` | Registro de sucesos, sin datos del usuario ni del sitio |
| `packages/zap/` | Pregunta a Zap, un modelo local, para qué es el formulario |
| `lib/page/` | Observa cambios y rellena los campos indicados tras un gesto |
| `lib/model/`, `entrypoints/offscreen/` | El worker donde corre Zap y la página oculta que lo lanza |
| `packages/decision/` | Junta reglas y modelo: rellenar, preguntar o nada |
| `packages/submission/` | Reconoce en la página qué ha enviado el usuario |
| `packages/operation/` | Nombra las operaciones con una cuenta y sus piezas |
| `packages/fill-flow/` | Sigue cada relleno desde el gesto hasta la última escritura |
| `packages/save-flow/` | Sigue cada acceso enviado hasta ofrecer guardarlo |
| `packages/session/` | Decide si el paso puede continuar y qué campos faltan |
| `packages/connection/` | Comunica peticiones y valida las respuestas del host |
| `lib/background/` | Coordina pestañas, documentos, sesión y puerto nativo |
| `host/` | Traduce entre Native Messaging y D-Bus |
| `pages/` | Páginas de prueba |
| `tests/browser/` | Casos de guardado en un Chromium de verdad |

- El relleno comienza con un gesto en la pestaña activa. El aviso de guardado
  está activo de fábrica en HTTPS y en `http://localhost`, solo en el marco
  principal y fuera de la navegación privada.
- Al enviar un acceso o registro tras editar la contraseña, la extensión conserva
  el usuario y la contraseña en memoria. Si el formulario sigue visible en el
  mismo documento tras 15 segundos, los descarta. Si la página avanza, espera
  400 ms antes de ofrecer el guardado en KryptoPass para el origen inicial.
  Si el acceso reaparece en la misma pestaña y origen, se cancela o retira el
  aviso. Cerrar la pestaña después de avanzar conserva la oferta.
- Si el usuario y la contraseña van en pasos distintos, recuerda el usuario cinco
  minutos, en memoria y solo para esa pestaña y ese origen. Ante dos usuarios
  posibles no ofrece guardar.
- Sigue el login dos minutos, en la misma pestaña y el mismo origen, y entrega
  cada dato una vez.
- En un acceso claro, KryptoPass puede reutilizar la última cuenta autorizada
  para el origen exacto. Repite el gesto sobre lo recién rellenado para elegir
  otra. Si la página muestra varios usuarios, el gesto abre el selector.
- Si solo reconoce un posible usuario con foco, siempre pregunta. Tras elegir,
  espera un paso claro. Una segunda oferta de usuario termina la sesión.
- No envía el formulario. El relleno se abstiene ante señales de registro
  o cambio de contraseña. Al recuperar una contraseña solo ofrece el usuario, y
  siempre pregunta cuál. Una abstención durante un acceso conserva el plazo.
- Un código numérico puede ocupar de cuatro a ocho casillas individuales
  vacías del mismo grupo. Deben indicar que es un código de verificación y
  coincidir en número con sus dígitos.
- La insignia `!` indica un problema. El título del botón explica si falló la
  conexión o si no se pudo completar el relleno.

## Límites conocidos

- Admite formularios dentro de raíces de shadow DOM abiertas, incluidas las
  anidadas. No agrupa controles de raíces distintas, ni accede a raíces
  cerradas o a un `iframe`.
- Un login que cambia de dominio necesita otro gesto.
- Las reglas de texto están pensadas para español e inglés. Pueden confundir
  formularios que no indiquen su propósito.
- Si faltan el botón de envío y `current-password`, un botón de recuperación
  junto al de acceso puede impedir el relleno.
