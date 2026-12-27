# Arquitectura

El prototipo ya separa `page-messages`, `page-parser`, `operation`, `heuristics`, `session`,
`connection`, `zap`, `password-rules`, `decision`, `submission`, `fill-flow`, `password-flow`, `save-flow` y `log`. El resto de los paquetes describe el objetivo.
Primero se divide por **confianza** y después por **responsabilidad**.

## Zonas

```text
página        content script     extensión            host         KryptoPass
hostil   →    ojos y manos   →   decide cómo     →    traduce  →   decide si se
              sin criterio       rellenar                          entrega
```

| Zona | Puede | No puede |
|---|---|---|
| **Content script** | Leer la página, escribir valores, reconocer lo que escribió | Decidir, elegir cuenta, hablar con el host, persistir datos |
| **Extensión** (service worker) | Interpretar, seguir el login, hablar con el host | Tocar la página, persistir secretos |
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
| `submission` | content | Gestos del usuario → qué ha enviado |
| `page-messages` | las dos | Mensajes entre content script y extensión |
| `zap` | extensión | Datos → para qué cree Zap que es el formulario, y qué palabras dicen una regla de contraseña |
| `password-rules` | extensión | Esas palabras + lo que declara el campo → reglas para el generador |
| `decision` | extensión | Reglas + modelo → rellenar, preguntar o nada, con su motivo |
| `heuristics` | extensión | Datos → qué es cada campo y si se rellena, con el motivo |
| `site-support` | extensión | Excepciones por aplicación web |
| `operation` | extensión | Operaciones con una cuenta, sus piezas y los valores que se entregan |
| `session` | extensión | Lo que pide la página, menos lo que se entregó ya |
| `fill-flow` | extensión | Gesto o paso nuevo → preguntar, comprobar y escribir |
| `password-flow` | extensión | Contraseña nueva → pedirla, escribirla y corregirla si la página la rechaza |
| `save-flow` | extensión | Acceso enviado → cuándo ofrecer guardarlo |
| `connection` | extensión | Puerto nativo, validación de respuestas y errores |
| `log` | extensión | Qué ha pasado y por qué, sin datos del usuario ni del sitio |
| `host-contract` | extensión y host | DTO hacia el escritorio; origen en Rust, TypeScript generado |

Los puntos de entrada de WXT solo conectan paquetes.

## La página manda

**La página dice qué toca ahora, y nosotros solo recordamos lo que ya hicimos.**

```text
lo que pide la página ahora  −  lo que ya entregamos  =  lo que falta
```

- La operación (iniciar sesión, crear cuenta, actualizar) y sus piezas se leen de la
  página en cada paso. No se guardan ni se deducen del paso anterior.
- No se guarda en qué paso va el sitio, qué paso sigue ni si ya hay sesión iniciada.
- Antes de guardar un dato: si se pierde, ¿se rompe algo que la página no puede volver a
  decir? Si no se rompe nada, no se guarda.
- Se recuerda la cuenta elegida (en el vale), lo entregado y lo que no había, dos minutos
  y por pestaña. También el usuario enviado en un paso, cinco minutos, para guardarlo.
- Sin memoria, un gesto funciona igual: tras reiniciar el navegador basta la página.
- Las máquinas de XState siguen una acción nuestra, nunca el recorrido por el sitio.
- Lo que no se puede perder, como una contraseña recién generada, no va en la extensión:
  lo guarda KryptoPass antes de escribirlo en la página.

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
- Un ciclo con estados y plazos es una máquina de XState, no variables y
  temporizadores sueltos. Solo en la extensión, nunca en el content script. Su
  estado no se guarda, y los secretos quedan fuera de su contexto.

## Reglas

1. Un paquete de una zona no importa nada de la otra. Lo único común es
   `page-messages`, que solo tiene tipos y validación.
2. Para rellenar, el agente describe los campos y el trabajador decide los destinos.
   Para ofrecer guardar, el script de envío aplica las reglas de `heuristics`
   localmente: debe descartar las dudas antes de que la página se descargue.
3. La extensión valida cada mensaje de la página como entrada no fiable, con
   límites de tamaño y cantidad.
4. El origen, la pestaña y el marco salen del navegador, nunca del mensaje.
5. `host-contract` no llega al content script: no sabe que existe un host.
6. Los valores cruzan a la página solo al rellenar, solo los pedidos y una vez.
7. `heuristics`, `site-support` y `session` no usan APIs del navegador.

Las reglas 1, 5 y 7 las comprueba la herramienta, no la revisión: dependencias
declaradas por paquete y tipos distintos por zona (sin DOM en la extensión).

## Registro

El service worker anota con LogTape, a través de `log`, cada fase de rellenar y guardar
y el motivo de cada fallo (`lib/background/fault.ts`). Va a su consola y a
`storage.session`, con los 400 últimos sucesos; se borra al cerrar el navegador. Se ve
con clic derecho en el icono, «Ver registro».

Solo admite números y palabras del código: un texto cualquiera no compila. Los mensajes
de error del navegador pueden llevar una dirección, así que se traducen a un motivo.
Los paquetes de lógica no anotan: devuelven su motivo.

## Flujo actual

1. La extensión inyecta el agente en el marco principal y envía `scan` al
   documento devuelto por el navegador. Acepta una sola captura pendiente.
   El origen de `MessageSender` sirve tanto para elegir cuenta como para entregar.
2. El service worker clasifica los grupos y comprueba los destinos con `prepare`.
   `start` lleva el origen, los roles y el gesto: `login`, `guess` (solo usuario,
   siempre pregunta) o `change` (elegir otra cuenta). Al cerrar o cambiar de
   documento durante la elección, `cancel` retira la pregunta pendiente.
3. KryptoPass entrega los valores disponibles y un vale ligado al proceso del
   navegador, origen y cuenta. La extensión liga la sesión a la pestaña. Solo
   guarda en `storage.session` el vale, origen, documento, paso, plazo y roles
   recibidos o ausentes. El vale nunca llega al agente.
4. Tras esperar se vuelve a examinar el documento. La intención, el grupo y los
   destinos deben corresponder a la petición. La extensión serializa por pestaña,
   registra los roles antes de `fill` y no repite una petición si se pierde la
   respuesta. Cada escritura vuelve a comprobar el nodo.
5. Para cambiar de cuenta, el agente compara en memoria lo que escribió en
   cada nodo. La referencia al valor se descarta al editar, al salir del documento
   o al vencer el plazo. Solo un gesto manual puede sustituir un valor intacto.
   JavaScript no garantiza el borrado físico de las copias en memoria.
6. `changed` solo pide otra captura. Durante dos minutos se puede esperar ante
   una abstención. `continue` requiere un acceso o verificación claros en el
   mismo origen. Otra oferta termina la sesión. KryptoPass impone la caducidad
   del vale, que no se renueva al continuar.

`host/src/messages.rs` y `packages/connection/src/contract.ts` describen el
contrato nativo a mano hasta generar los tipos desde Rust.

## Decisión conjunta

`judge`, en `decision`, es el único sitio donde se juntan las reglas y el modelo, y lo
que decide es lo que se rellena. `decision` define qué debe contestar un modelo
(`Opinion`) y no sabe cuál es: cambiar Zap por otro es escribir otro paquete que
devuelva lo mismo. El modelo corre dentro de la extensión, sin red. Si
falta, falla o tarda más de 1,5 s, deciden las reglas y se pregunta si no hay ninguna pista.

**Zap decide y las reglas son su arnés.** Las reglas aportan lo que la página declara y
deciden cuando Zap duda o falta.

| Zap | Reglas | Decisión |
| --- | --- | --- |
| entrar, desde el 90 % | coinciden, dudan u opinan otra cosa | rellenar |
| entrar, desde el 90 % | la página declara otra cosa (`facts`) | preguntar |
| entrar, menos del 90 % | no reconocen un acceso | preguntar |
| otra cosa, desde el 90 % | rellenarían | preguntar |
| otra cosa, desde el 90 % | no reconocen un acceso | nada |
| duda o falta | rellenan, con una pista de acceso | rellenar |
| duda o falta | rellenan, sin ninguna pista | preguntar |
| duda o falta | no reconocen un acceso | nada |

Es una pista (`cue`) un título o un botón que dice entrar, o un `current-password`.
Sin ella el formulario solo se parece a un acceso; puede estar en un idioma que las
reglas no leen.

El arnés no es opinable:
- Un campo con un 20 % o más de ser contraseña nueva nunca recibe la guardada por
  decisión de Zap.
- Un `new-password` declarado, varias contraseñas o un formulario cortado: se pregunta.
- Sin un campo donde escribir, no se rellena.
- Zap no elige sitio ni cuenta, y antes de escribir se vuelve a leer y a decidir.

**La respuesta del usuario resuelve la duda.** Si elige una cuenta y se rellena, ese
formulario no vuelve a preguntar por dudoso: `start` va como `login`. Se reconoce por el
origen y su forma (`shape`: textos y campos, sin valores); si el sitio lo cambia, se
pregunta otra vez. Cancelar no enseña nada, y la respuesta no abre lo que está
descartado. Solo se guarda un resumen SHA-256 en `storage.session`, hasta cerrar el
navegador: tras bloquear, KryptoPass vuelve a preguntar de todos modos, así que
guardarlo en la bóveda no ahorraría nada.

**Recuperar la contraseña** solo recibe el usuario. Va como `guess`: siempre se elige la
cuenta, no se recuerda ningún permiso y el acceso termina ahí, porque su código llega
por correo.

**Tras escribir** se mira la página dos veces más, en medio segundo. Si vació los campos y
los vuelve a pedir, se le da lo mismo una sola vez más, nunca un código.

**Dónde corre Zap.** En un worker propio, para que cargarlo no pare el relleno: dentro del
service worker lo detenía 280 ms, y segundos en un equipo cargado; ahora, 6 ms. Un
service worker no puede lanzar otro, así que lo hace una página oculta (`offscreen`) que
solo pasa mensajes y no acepta los de una web. Sigue viva aunque el service worker
duerma, y se cierra a los 5 minutos sin uso para devolver la memoria. Firefox no tiene
`offscreen`, pero su fondo sí puede lanzar el worker: solo cambiaría `background/model.ts`.

`understand` lee además qué pide la página, aunque no se vaya a rellenar: operación,
flujo y contenido de cada campo. Cada flujo nuevo parte de esa lectura, y uno que
genere o cambie una contraseña exige que sea segura (`sure`).

**Preguntar** abre siempre el panel de cuentas, aunque esa cuenta ya pudiera entrar
sola: `Start` va con `change`, o con `guess` si solo se pide el usuario. Tras elegir se
vuelve a leer y a decidir: cuenta lo que la página pide, no qué elemento lo pide. Si
redibujó el formulario pero pide lo mismo, se rellena; si pide otra cosa, no se
escribe. En los pasos que
siguen solos no se puede preguntar: Zap rellena solo si está seguro, y frena si está
seguro de que es otra cosa.

`save.content` avisa (`near`) cuando el foco entra en un campo de acceso, para tener el
modelo cargado antes del gesto. El aviso no lleva datos. En las ventanas privadas no
hay aviso, y la primera vez tarda unos 0,4 s más.

`storage.local` conserva las 200 últimas decisiones con su motivo, la confianza y el
tiempo. No guarda el sitio ni texto de la página. Es temporal, para el examen.

## Contraseñas nuevas

El mismo gesto que rellena: si la página pide una contraseña nueva (crear, cambiar o
recuperar), `fill-flow` lo deja en manos de `password-flow`.

1. `around` lee los textos que rodean el campo. Zap marca las palabras que dicen una regla y
   `password-rules` las convierte en el texto que entiende el generador.
2. `propose` pide una a KryptoPass, que enseña su panel. Vuelve un vale y los valores; al
   cambiarla, también la actual. KryptoPass la guarda cifrada **antes** de entregarla.
3. El agente la escribe y recuerda qué campos la tienen (`fresh`), en su mundo aislado.
4. `observe` vigila la página diez minutos y avisa con `spoke` de que dice otra cosa, sin
   decir qué. El trabajador vuelve a leer y pide `adjust` con el motivo.
5. KryptoPass comprueba si la que hay cumple. La cambia sin preguntar una sola vez, y solo
   si la nueva es fuerte; después abre «Ajustar».

Nunca se envía el formulario por la persona. Si escribe otra a mano, se deja de vigilar.

**Aceptarla no tiene un mensaje propio.** Cuando la página avanza, `save-flow` la ofrece como
cualquier acceso, y KryptoPass reconoce la de un vale vivo: la guarda sin preguntar, aunque
falte el usuario. Un registro que acaba en la página de entrar cuenta como aceptado; uno que
vuelve a pedir una contraseña nueva, no.

## Guardado

El script de envío no examina el documento al cargar ni observa mutaciones.
Solo marca los campos de contraseña editados mediante eventos de confianza y
recuerda cuál fue el último campo de texto editado.
Al enviar comprueba el grupo activado y la confirmación del registro, si existe.
`submitted` lleva un identificador efímero y el par. El trabajador descarta
mensajes privados o de submarcos y usa el origen que certifica el navegador.

Si un paso solo pide el usuario, `named` lo envía sin contraseña. El trabajador lo
guarda cinco minutos en `storage.session`, ligado a la pestaña y al origen: en
memoria, fuera del alcance de las páginas y a salvo de que el trabajador se duerma.
Es el único valor de un formulario que se guarda ahí; la contraseña, nunca. Se borra
al cerrar la pestaña o cuando termina el plazo de la pregunta.

Cuando la contraseña llega sin un campo de usuario visible, el usuario sale, por orden, de:

1. un campo oculto o ya relleno junto a la contraseña;
2. el paso anterior;
3. el único correo que muestra la página.

No se ofrece nada si la página muestra varios usuarios o si el correo del paso
anterior no es el que se ve, porque se pudo elegir otra cuenta.

Cada pestaña sigue su intento en memoria, con la máquina de `save-flow`. Durante 15 segundos, `progress`
pregunta al marco principal de esa pestaña si desapareció el campo o cambió
el documento. El primer avance inicia una espera de 400 ms que las redirecciones
no reinician. Si vuelve el acceso en el origen inicial durante ese plazo, se
descarta el par. En caso contrario, `offer` lo entrega al host local una sola vez.
`withdraw` retira la pregunta si reaparece el acceso, si llega otro intento en la
misma pestaña o si hay que preguntar por el de otra: solo hay una a la vez.
Cerrar la pestaña antes de avanzar descarta el par; después de avanzar, tanto
el envío pendiente como la pregunta nativa sobreviven al cierre.
El acuse `done` no revela si existe la cuenta ni qué decidió la persona.
