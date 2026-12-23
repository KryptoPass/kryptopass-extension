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
| `lib/page/` | Encuentra el login y lo rellena; solo existe en la página tras el gesto |
| `lib/background/` | Gesto, elección, seguimiento del login y conexión con el host |
| `host/` | Programa nativo en Rust; muestra la notificación de Plasma |
| `pages/` | Páginas de prueba |

- Sin permiso para leer sitios: solo `activeTab`, la pestaña del gesto.
- Sigue el login dos minutos, en la misma pestaña y el mismo origen, y entrega
  cada dato una vez.
- Nunca envía el formulario, ni escribe en un campo con texto, ni rellena
  registros o cambios de contraseña.

## Límites conocidos

- Códigos repartidos en varias casillas, campos dentro de shadow DOM y logins en
  un `iframe`.
- Un login que cambia de dominio necesita otro gesto.
