# @kryptopass/page-parser

`PageParser` observa un documento. `scan()` genera una captura sin valores;
`changed()` indica si aparecen otros controles utilizables. `resolve()` vuelve
a comprobar los nodos y su grupo antes de escribir. Las referencias solo sirven
para la última captura de esa instancia. El identificador de grupo permanece
mientras sea el mismo elemento raíz del documento. `release()` suelta los nodos.

El recorrido y el tamaño de las descripciones tienen límites. `incomplete`
indica que puede faltar un grupo; `truncated` afecta solo al grupo marcado.
El paquete no conoce cuentas ni decide qué se debe rellenar.
