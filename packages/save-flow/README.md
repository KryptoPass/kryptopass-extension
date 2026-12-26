# @kryptopass/save-flow

El ciclo de un acceso enviado, desde el botón hasta que termina la pregunta de guardar.
Es una máquina de estados de XState, una por pestaña:

```text
submitted ──avanza──▶ advanced ──400 ms──▶ naming ──hay usuario──▶ offered ──60 s──▶ over
```

- `submitted`: pregunta a la página cada 400 ms. Si en 15 s no avanza, termina.
- `advanced`: deja que el sitio vuelva a mostrar el acceso antes de preguntar.
- `naming`: espera el usuario. Si no está claro, termina.
- `offered`: KryptoPass pregunta. Si el acceso reaparece, se retira.

`SaveFlows` reparte las pruebas (`gone`, `arrived`, `returned`) entre las pestañas.
Solo hay una pregunta a la vez: la más reciente retira la anterior, pero no afecta a los
accesos que siguen a medias en otras pestañas.

No conoce el navegador ni el host: recibe `Ports` y, en las pruebas, un reloj simulado.
La contraseña va en un `Secret`, que la entrega una sola vez y la mantiene fuera del
contexto de la máquina. No se debe guardar el estado de esta máquina.

`pnpm --filter @kryptopass/save-flow test`
