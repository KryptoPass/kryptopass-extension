# @kryptopass/password-flow

Una contraseña nueva, desde el gesto hasta que la página la acepta. Es una máquina de
estados de XState:

```text
finding ─▶ looking ─▶ judging ─▶ asking ─▶ writing ─▶ written ─▶ settling ─┐
              ▲          └─ nada que hacer ─▶ keeping ─▶ over              │
              └────────────────────────────────────────────────────────────┘
```

- `looking`: lee qué pide la página y qué dice de la contraseña.
- `judging`: compara con lo último que se leyó y decide el motivo (`Reason`).
- `asking`: KryptoPass contesta en el acto, o enseña su panel el tiempo que haga falta.
- `writing`: vuelve a leer la página, y solo escribe si pide lo mismo.
- `settling`: muchos sitios avisan al escribir; espera un momento y vuelve a mirar.
- `keeping`: no hay más que hacer. La página avisará si dice otra cosa.

| Motivo | Cuándo |
|---|---|
| `new` | No había ninguna |
| `rules` | La página enseña otras reglas |
| `refused` | Marca el campo como inválido, y antes no |
| `emptied` | Vació los campos. Se repite una sola vez |
| `gesture` | La persona repite el gesto |

`PasswordFlows` tiene cuatro entradas: `begin` (el gesto), `spoke` (la página dice otra
cosa), `arrived` (ha cargado otra) y `forget` (ya no hace falta).

Al crear una cuenta con el usuario vacío, lo pide junto con la contraseña y lo escribe en el
mismo paso. No lee los usuarios de nadie: los sugiere KryptoPass en su panel.

No decide si una contraseña cumple las reglas: eso lo sabe KryptoPass, que la tiene. Una
regla que solo aparece mientras se incumple se recuerda aunque su aviso desaparezca.
Tras un cambio de contraseña, una página vacía no es un rechazo: puede haberla aceptado.

No conoce el navegador ni el host: recibe `Ports`. La sesión lleva el vale y lo que dijo
la página, nunca la contraseña. Comparte los turnos de cada pestaña con `fill-flow`.

`pnpm --filter @kryptopass/password-flow test`
