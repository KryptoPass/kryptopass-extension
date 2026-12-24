# @kryptopass/heuristics

`classify(input, manual)` interpreta una captura validada. Devuelve `abstain`,
`offerUsername` o `match`, con motivos fijos y referencias de la captura.
El foco desempata entre grupos válidos. Un correo aislado con foco puede
ofrecerse al usuario; la sesión decide cuándo preguntar.

Las reglas reconocen principalmente formularios en español e inglés. No usan
DOM, red, historial ni datos de la bóveda. El resultado no autoriza entregas.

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
Las decisiones sobre los campos y los vetos están en `src/index.ts`.

Al añadir una frase, comprueba también un caso cercano donde no deba coincidir,
por ejemplo «Accede a promociones». Ejecuta `pnpm --filter @kryptopass/heuristics typecheck`
y compara los resultados de relleno y guardado con los formularios de referencia.
