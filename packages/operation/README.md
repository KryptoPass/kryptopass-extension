# @kryptopass/operation

El vocabulario de lo que se hace con una cuenta. Es el único sitio donde se nombra.

| Operación | Piezas que la página puede pedir |
|---|---|
| `signIn`: iniciar sesión | identidad, prueba |
| `create`: crear cuenta | identidad, prueba nueva, perfil, prueba |
| `update`: actualizar | prueba, prueba nueva, identidad, perfil |

Una pieza puede pedirse sin que se vea la operación, como un código para confirmar un
pago. No es otra operación: se entrega la pieza y no se toca ninguna cuenta.

`Value` es cada dato que KryptoPass sabe entregar hoy: usuario, contraseña y código. Para
entregar otro, se añade aquí con su pieza y se acepta también en `host/src/messages.rs`,
que valida por su cuenta. Todavía no hay valores de prueba nueva ni de perfil, así que
`create` y `update` se reconocen pero no se rellenan.

Aquí no hay pasos ni orden: eso lo dice la página (`docs/arquitectura.md`, «La página manda»).
