# @kryptopass/heuristics

`classify(input)` interpreta una captura validada. Devuelve `abstain`,
`offerUsername` o `match`, con motivos fijos y referencias de la captura.
El foco desempata entre grupos válidos. Un correo aislado con foco puede
ofrecerse al usuario; la sesión decide cuándo preguntar.

Las reglas reconocen principalmente formularios en español e inglés. No usan
DOM, red, historial ni datos de la bóveda. El resultado no autoriza entregas.
