# @kryptopass/page-parser

`PageParser` observa un documento. `scan(manual)` genera una captura sin valores;
`changed()` indica si aparecen otros controles utilizables. `resolve()` vuelve
a comprobar los nodos y su grupo antes de escribir. Las referencias solo sirven
para la última captura de esa instancia. El identificador de grupo permanece
mientras sea el mismo elemento en el mismo árbol. `release()` suelta los nodos.

La lectura descubre hasta 128 raíces de shadow DOM abiertas, con un recorrido
total de hasta 60 000 elementos. Cada raíz mantiene su propio foco, sus
etiquetas y sus formularios. El agente observa las raíces durante la sesión y
comprueba cada dos segundos si se ha abierto alguna sin una mutación visible.

El recorrido y el tamaño de las descripciones tienen límites. `incomplete`
indica que puede faltar un grupo; `truncated` afecta solo al grupo marcado.
El paquete no conoce cuentas ni decide qué se debe rellenar.

Una contraseña a la vista se describe con `type: "password"`: cuenta lo que pide el
campo, no cómo se dibuja en ese momento. Lo decide `asksPassword`, de `heuristics`.
