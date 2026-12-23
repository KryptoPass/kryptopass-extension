# KryptoPass para el navegador

**Prototipo.** Rellena accesos con un gesto y sigue el login hasta el código. Las
cuentas son inventadas: todavía no habla con KryptoPass. El diseño está en
`kryptopass-desktop/docs/plan-navegador.md`.

## Probarlo en Brave

```sh
just install-host   # compila y registra el host en Brave Origin
just pages          # páginas de prueba
```

1. En `brave://extensions`, activa el modo de desarrollador y carga
   `.output/chrome-mv3` con «Cargar descomprimida».
2. Abre <http://una.localhost:8722> o <http://varias.localhost:8722>.
3. Pulsa `Alt+K`, el botón de la barra o el clic derecho en un campo.

Para otro navegador: `just install-host BraveSoftware/Brave-Browser`. Se quita con
`just uninstall-host`. El atajo se cambia en `brave://extensions/shortcuts`.

## Cómo funciona

| Carpeta | Qué hace |
|---|---|
| `entrypoints/` | Entradas de WXT, sin lógica |
| `packages/page-messages/` | Tipos y validación de mensajes entre la página y la extensión |
| `packages/page-parser/` | Describe los grupos de campos y conserva sus nodos en la página |
| `packages/heuristics/` | Clasifica el formulario y propone destinos en el service worker |
| `lib/page/` | Observa cambios y rellena los campos indicados tras un gesto |
| `lib/background/` | Gesto, elección, seguimiento del login y conexión con el host |
| `host/` | Programa nativo en Rust; muestra la notificación de Plasma |
| `pages/` | Páginas de prueba |

- Sin permiso para leer sitios: solo `activeTab`, la pestaña del gesto.
- Sigue el login dos minutos, en la misma pestaña y el mismo origen, y entrega
  cada dato una vez.
- Si solo reconoce un posible usuario con foco, siempre pregunta qué cuenta usar.
  Al elegirla se rellena el usuario y se sigue el acceso si aparece un paso claro.
- Nunca envía el formulario ni escribe en un campo con texto. Se abstiene ante
  señales de registro, recuperación o cambio de contraseña.

## Límites conocidos

- Códigos repartidos en varias casillas, campos dentro de shadow DOM y logins en
  un `iframe`.
- Un login que cambia de dominio necesita otro gesto.
- Las reglas de texto están pensadas para español e inglés. Pueden confundir
  formularios que no indiquen su propósito.
- Si faltan el botón de envío y `current-password`, un botón de recuperación
  junto al de acceso puede impedir el relleno.
