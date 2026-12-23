# Arquitectura

El prototipo ya separa `page-messages`, `page-parser` y `heuristics`.
El resto de los paquetes describe el objetivo.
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

## Flujo actual

1. La extensión inyecta el agente en el marco principal y envía `scan` al
   documento devuelto por el navegador. Acepta una sola captura pendiente.
   El origen de `MessageSender` sirve tanto para elegir cuenta como para entregar.
2. El service worker valida la captura y clasifica los grupos. Una oferta de
   usuario siempre requiere elegir cuenta; el siguiente paso debe ser un acceso
   o una verificación. Una pantalla sin campos puede esperar hasta el vencimiento.
3. `prepare` comprueba el destino. Si los nodos cambiaron, se permite una
   captura nueva antes de entregar. La extensión serializa las operaciones por
   pestaña y guarda los roles entregados antes de enviar `fill`.
4. El agente verifica los nodos antes de escribir y avisa cuando aparecen otros
   campos. `changed` solo solicita una lectura. La sesión conserva su plazo
   original de dos minutos.

La conexión al host y sus DTO siguen en el prototipo, escritos a mano.
