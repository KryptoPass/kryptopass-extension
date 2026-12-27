# @kryptopass/decision

`judge(input, manual, read)` elige el formulario de la página y dice qué hacer con él.
Quien lo usa aporta `read`, que pregunta al modelo.

`resolve(group, verdict, opinion)` junta lo que dicen las reglas y el modelo, y devuelve
`fill`, `ask` o `nothing`, con el propósito y el motivo (`why`). Con `opinion` a `null`
deciden las reglas, y se pregunta si no hay ninguna pista de acceso.

Son funciones puras: no conocen el navegador, el sitio ni las cuentas. La tabla de
decisiones está en `docs/arquitectura.md`.

## Qué pide la página

`understand` (`src/reading.ts`) junta las reglas y el modelo y devuelve una `Reading`: la
operación, el flujo, qué hay en cada campo y si es seguro. No decide si se rellena: eso
sigue en `resolve`, y hoy solo se rellenan `signIn` y `code`.

| Flujo | Operación | Cuándo |
| --- | --- | --- |
| `signIn` | iniciar sesión | |
| `create` | crear cuenta | |
| `changePassword` | actualizar | pide la actual y la nueva |
| `setPassword` | actualizar | solo la nueva: el sitio ya sabe quién es |
| `recover` | actualizar | solo de quién es la contraseña olvidada |
| `code` | la página no la dice | solo un código |
| `profile` | ninguna | dirección o tarjeta, sin cuenta |

Es segura (`sure`) si las reglas y el modelo coinciden, o si el modelo pasa del 90 % y las
reglas no ven otra operación. Sin modelo nunca lo es.

Medido el 2026-12-26 con 483 formularios etiquetados. Aciertos de los que dice cada uno:

| Operación | Con el modelo | Con el modelo, segura | Solo reglas |
| --- | --- | --- | --- |
| Iniciar sesión, de 244 | 238 de 245 | 224 de 229 | 214 de 221 |
| Crear cuenta, de 117 | 105 de 124 | 91 de 95 | 97 de 139 |
| Actualizar, de 23 | 22 de 25 | 18 de 20 | 18 de 29 |

En los campos de contraseña, el modelo toma por nueva 1 de 189 en los accesos y reconoce
145 de 150 en los registros (umbral del 20 %). Falta medir de verdad el cambio de
contraseña: solo hay un formulario etiquetado y ninguno de recuperar con contraseña nueva.
Recuperar ofrece el usuario en 17 de 22 (9 sin Zap) y en 2 de 461 que no lo eran.

## Zap primero (2026-12-26)

Antes decidían las reglas y el modelo frenaba o proponía. Con 483 formularios, de ellos
246 accesos o códigos, tras un gesto:

| | Reglas primero | Zap primero |
| --- | --- | --- |
| Accesos que rellena | 212 | 227 |
| Accesos que pregunta | 15 | 8 |
| Accesos que deja | 19 | 11 |
| Rellena sin ser acceso | 2 | 2 |
| Pregunta sin ser acceso | 5 | 9 |

Sin el modelo no cambia nada: 153 rellenados y 61 preguntados. Las reglas se ajustaron
con parte de estas páginas, así que su cifra es optimista.

## Medida del 2026-12-24

359 formularios etiquetados, 166 de ellos accesos. Comparado con las reglas solas:

| | Reglas | Decisión |
| --- | --- | --- |
| Accesos que rellena | 143 | 143 |
| Accesos que pregunta | 0 | 8 |
| Rellena donde no debe | 4 | 3, y 1 pregunta |

Los umbrales y los indicios débiles se ajustaron mirando estos mismos formularios:
falta medirlos con páginas nuevas antes de publicar.

## Medida del 2026-12-26

Preguntar si nada dice que sea un acceso y el modelo no llega al 90 %. 441 formularios
etiquetados, 227 de ellos accesos, sin la ruta de la página:

| | Antes | Ahora |
| --- | --- | --- |
| Accesos que rellena | 198 | 192 |
| Accesos que pregunta | 9 | 15 |
| Rellena sin ser acceso según la etiqueta | 4 | 2 |

Esos 2 dicen «Sign In» y «Sign On»: la etiqueta parece equivocada. Sin el modelo como
segundo testigo habrían preguntado 74 accesos.
