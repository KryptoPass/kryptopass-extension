# @kryptopass/fill-flow

Un relleno, desde el gesto hasta la última escritura. Es una máquina de estados de XState:

```text
finding ─▶ opening ─▶ reading ─▶ preparing ─▶ claiming ─▶ asking ─▶ checking ─▶ keeping ─▶ writing ─▶ mending ─▶ watching
                         └─ este paso no pide nada ─▶ waiting
```

- `finding`: busca el acceso que esperaba en la pestaña. Un gesto nuevo lo termina.
- `reading`: reglas, modelo y `session` deciden qué se pide.
- `claiming`: borra el acceso guardado antes de continuar. Si el trabajador muere durante
  la pregunta, no puede pedir dos veces lo mismo.
- `asking`: espera a KryptoPass, a veces minutos. Es el único paso que se corta a medias.
- `checking`: vuelve a leer la página. Si sigue pidiendo lo mismo se rellena, aunque haya
  redibujado el formulario; si no está, vuelve a mirar durante un segundo. No escribe si
  ahora pide otra cosa, si muestra otro usuario o si alguien escribió mientras tanto.
- `keeping`: guarda qué se entregó antes de escribirlo.
- `writing`: si la página se redibujó justo antes y no entró nada, busca los campos una
  vez más. Nunca escribe dos veces.
- `mending`: mira dos veces más, en medio segundo. Si la página vació lo escrito y lo
  vuelve a pedir, se lo da **una** vez más; si lo vacía otra vez, termina con `erased`.
  Nunca repite un código ni toca lo que escribió otra persona.
- Todo lo que falla o se interrumpe pasa por `stopping`, que borra los valores y suelta la página.

| Archivo | Qué hace |
|---|---|
| `machine.ts` | Los estados y el orden |
| `steps.ts` | Qué hace cada paso |
| `turns.ts` | Un relleno a la vez por pestaña |
| `index.ts` | `FillFlows`: un solo gesto y una sola pregunta entre todas las pestañas |
| `ports.ts` | Lo que necesita de fuera: página, host, almacén, modelo y registro |

No conoce el navegador. Los valores van en un `Once`, que los entrega una sola vez y los
mantiene fuera del contexto de la máquina. No se debe guardar el estado de esta máquina.

`pnpm --filter @kryptopass/fill-flow test`
