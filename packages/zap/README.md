# @kryptopass/zap

`Zap.read(group, path)` devuelve para qué cree [Zap](https://github.com/c0yrlos/Zap) que
es un formulario y con qué confianza (de 0 a 1), en el formato `Opinion` de
`@kryptopass/decision`. No decide si se rellena. Todo lo propio de este modelo está aquí:

| Archivo | Qué hace |
|---|---|
| `format.ts` | Escribe el formulario como lo espera Zap, en ventanas de 512 |
| `wordpiece.ts` | Convierte ese texto en números |
| `engine.ts` | Ejecuta la red con ONNX Runtime |
| `index.ts` | Lee la respuesta |

`path` es la ruta de la página (`/signup`), sin la consulta: es la pista que más pesa
después de los campos. Los textos de la página nunca se convierten en marcas del
formato, aunque digan `[FLD]`.

## Los archivos

Zap tiene licencia MIT y ocupa 21 MB en int8. No está en Git. `tools/fetch-zap.sh` lo
descarga en `public/zap/`, en una revisión fija, y comprueba su SHA-256. Para cambiarlo
hay que cambiar la revisión y `tools/zap.sha256`. Quien usa el paquete le pasa los
archivos ya abiertos. Sin ellos deciden las reglas.

## Comparado con el código del autor (2026-12-26)

El autor publica `zap-extract.js` y `zap-infer.js`. El formato, los límites, las ventanas
y la lectura de la respuesta son los mismos.

**Tokenizador.** De 66 867 textos de páginas reales, dos salían distintos del oficial,
por la sigma final griega. Está corregido. `test/reference.json` guarda respuestas del
oficial (`tokenizers` 0.21.1).

**Extractor.** El suyo da más pistas: título, enlaces, texto cercano, clases, campos
ocultos, si es obligatorio… Medido con los mismos campos, 441 formularios etiquetados y
otros 42 de los lotes 2 y 3 de la visita:

| | Nuestro | Nuestro sin la ruta | Con todas sus pistas | Enlaces, texto cercano y subdominio |
|---|---:|---:|---:|---:|
| Acierta para qué es | 93,2 % | 90,2 % | 93,9 % | 94,6 % |
| Acierta, en los 42 | 90,5 % | 78,6 % | 95,2 % | 90,5 % |
| Accesos que se rellenan, de 227 | 196 | 192 | 197 | 198 |
| Se rellena sin ser acceso | 2 | 2 | 4 | 3 |

Salvo la ruta, que ya se envía, las diferencias son de muy pocos formularios. Todas las
pistas juntas ganan un acceso y añaden dos rellenos malos; el texto cercano, solo, gana
uno sin añadir ninguno. Es poco para decidir, así que no se copió. Además, su extractor
no entra en los componentes web. Repetir con más páginas etiquetadas, empezando por el
texto cercano y los enlaces.

## Medida del 2026-12-24

359 formularios etiquetados, con el mismo código y el modelo int8. Donde las reglas
no rellenan, a partir del 90 % de confianza: 13 accesos ganados y 1 error nuevo.
Con el 95 %: 10 y 0. Hay pocos casos en español (12) y parte de las páginas pudo
estar en su entrenamiento.
