# @kryptopass/decision

`judge(input, manual, read)` elige el formulario de la página y dice qué hacer con él.
Quien lo usa aporta `read`, que pregunta al modelo.

`resolve(group, verdict, opinion)` junta lo que dicen las reglas y el modelo, y devuelve
`fill`, `ask` o `nothing`, con el propósito y el motivo (`why`). Con `opinion` a `null`
deciden las reglas.

Son funciones puras: no conocen el navegador, el sitio ni las cuentas. La tabla de
decisiones está en `docs/arquitectura.md`.

## Medida del 2026-12-24

359 formularios etiquetados, 166 de ellos accesos. Comparado con las reglas solas:

| | Reglas | Decisión |
| --- | --- | --- |
| Accesos que rellena | 143 | 143 |
| Accesos que pregunta | 0 | 8 |
| Rellena donde no debe | 4 | 3, y 1 pregunta |

Los umbrales y los indicios débiles se ajustaron mirando estos mismos formularios:
falta medirlos con páginas nuevas antes de publicar.
