# @kryptopass/heuristics

`classify(input, manual)` interpreta una captura validada. Devuelve `abstain`,
`offerUsername` o `match`, con motivos fijos y referencias de la captura.
El foco desempata entre grupos válidos. Un correo aislado con foco puede
ofrecerse al usuario; la sesión decide cuándo preguntar.

Las reglas reconocen principalmente formularios en español e inglés. No usan
DOM, red, historial ni datos de la bóveda. El resultado no autoriza entregas.

| Archivo | Qué hace |
|---|---|
| `fields.ts` | Qué dice cada campo de sí mismo |
| `secret.ts` | Si un campo pide una contraseña, aunque esté a la vista |
| `evidence.ts` | Qué dice el formulario entero, reunido una sola vez |
| `vetoes.ts` | Reglas que lo descartan, en orden: la primera da el motivo |
| `targets.ts` | Si nada lo descarta, qué campos se rellenan |
| `code.ts` | Códigos con un campo por cifra |
| `saving.ts` | Qué cuenta se guarda de un formulario enviado |
| `words.json` | Las frases, por idioma |

Un caso nuevo que descarte formularios es una función más en la lista de `vetoes.ts`,
con su prueba en `test/rules.test.ts`.

Para guardar, `accountFields` elige el usuario y la contraseña de un formulario
enviado; `usernames` queda vacío si el usuario se dio en un paso anterior.
`usernameStep` reconoce ese paso, el que solo pide el usuario.

## Prioridad de `autocomplete`

Una declaración válida y compatible con el tipo del campo fija su función:
`username`, `current-password`, `new-password` o `one-time-code`. Se admiten
`section-…`, `shipping` o `billing` y el sufijo `webauthn` en el orden de HTML.
`off` no identifica una función. Cuando falta una declaración clara, se usan
las etiquetas y la disposición de los campos.

Identificar el campo no confirma el propósito del formulario. Se mantienen
los vetos de registro, recuperación, cambio de contraseña y datos de pago.
Tampoco vale contra la etiqueta: hay registros que declaran `current-password` en
«Choose a password», y ahí no se rellena.
Una contraseña con `new-password` impide el relleno aunque el botón diga
«Entrar». `accountFields` excluye los códigos de un solo uso del guardado.

## Añadir una frase o un idioma

Edita `src/words.json`. Cada idioma agrupa frases por intención. Por ejemplo,
para reconocer «Iniciar sesión» en francés, añade una entrada al mismo nivel
que `en` y `es`:

```json
"fr": { "login": ["se connecter"] }
```

Para ampliar un idioma existente, añade la frase a la lista correspondiente.
Usa texto normal con sus acentos. `und` agrupa siglas y nombres compartidos.
Se consultan todos los idiomas porque un botón traducido puede convivir con
identificadores en inglés.

`src/words.ts` normaliza tildes, mayúsculas, puntuación e identificadores como
`firstName`. `loginOnly` exige la etiqueta completa («Accede»); `login` también
coincide dentro de una frase. Entre las palabras de `createAccount` se admiten
hasta tres términos de `accountModifier`, como en «Create a new account».

Al añadir una frase, comprueba también un caso cercano donde no deba coincidir,
por ejemplo «Accede a promociones». Ejecuta `pnpm --filter @kryptopass/heuristics typecheck`
y compara los resultados de relleno y guardado con los formularios de referencia.
