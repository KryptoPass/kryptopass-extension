# Arquitectura

Objetivo para cuando el prototipo se separe en paquetes; hoy no está así.
Primero se divide por **confianza** y después por **responsabilidad**.

## Zonas

```text
página        content script     extensión            host         KryptoPass
hostil   →    ojos y manos   →   decide cómo     →    traduce  →   decide si se
              sin criterio       rellenar                          entrega
```

| Zona | Puede | No puede |
|---|---|---|
| **Content script** | Leer la página, escribir valores | Decidir, elegir cuenta, hablar con el host, guardar nada |
| **Extensión** (service worker) | Interpretar, seguir el login, hablar con el host | Tocar la página, guardar secretos |
| **Host** | Traducir mensajes a D-Bus | Decidir, guardar estado |
| **KryptoPass** | Casar sitio y cuenta, preguntar, entregar | Fiarse de las zonas anteriores |

El content script no comparte variables con la página, pero sí el DOM: todo lo que
lee puede ser mentira. Un navegador con el proceso de la página comprometido puede
además hacerse pasar por él.

## Paquetes

| Paquete | Zona | Responsabilidad |
|---|---|---|
| `page-parser` | content | Página → datos: campos, formularios, visibilidad, foco |
| `page-filler` | content | Escribir valores en los campos indicados |
| `page-messages` | las dos | Mensajes entre content script y extensión |
| `heuristics` | extensión | Datos → qué es cada campo y si se rellena, con el motivo |
| `site-support` | extensión | Excepciones por aplicación web |
| `session` | extensión | Gesto, caducidad y qué se entregó ya |
| `connection` | extensión | Puerto nativo, reintentos y errores |
| `host-contract` | extensión y host | DTO hacia el escritorio; origen en Rust, TypeScript generado |

Los puntos de entrada de WXT solo conectan paquetes.

## Cada paquete es una librería

Como una crate: se entiende, se compila y se usa por sí solo. Una carpeta dentro
de `lib/` no cuenta. Es un workspace de pnpm:

```text
packages/heuristics/
  package.json     nombre, dependencias propias y una sola entrada en `exports`
  tsconfig.json    solo los tipos de su zona
  README.md        qué hace, qué recibe y qué devuelve
  src/index.ts     API pública; lo demás es privado
```

- Se importa por su nombre (`@kryptopass/heuristics`), nunca por ruta ni por un
  archivo interno. `exports` lo impide.
- Usa solo lo que declara en su `package.json`. Sin ciclos.
- Lo que necesita de fuera (reloj, almacenamiento, puerto) lo recibe como
  parámetro; no lo busca.
- Sin paquete `utils` ni `common`: lo compartido tiene un nombre y un motivo.
- Se crea cuando tiene reglas propias, no uno por función.

## Reglas

1. Un paquete de una zona no importa nada de la otra. Lo único común es
   `page-messages`, que solo tiene tipos y validación.
2. El content script no contiene heurística ni reglas por sitio: describe los
   campos con un número y la extensión responde «el 3 es la contraseña».
3. La extensión valida cada mensaje de la página como entrada no fiable, con
   límites de tamaño y cantidad.
4. El origen, la pestaña y el marco salen del navegador, nunca del mensaje.
5. `host-contract` no llega al content script: no sabe que existe un host.
6. Los valores cruzan a la página solo al rellenar, solo los pedidos y una vez.
7. `heuristics`, `site-support` y `session` no usan APIs del navegador.

Las reglas 1, 5 y 7 las comprueba la herramienta, no la revisión: dependencias
declaradas por paquete y tipos distintos por zona (sin DOM en la extensión).

## Qué cambia respecto al prototipo

- `lib/page/classifier.ts` y la puntuación de `scanner.ts` pasan a la extensión.
- El origen que se muestra al elegir cuenta lo da hoy el content script. La
  entrega sí se comprueba con el del navegador, pero deben ser el mismo.
- Los mensajes se aceptan sin validar, y los DTO están escritos a mano en Rust y
  en TypeScript.
- `lib/background/login.ts` mezcla inyección, elección y sesión.
