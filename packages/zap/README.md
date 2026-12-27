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

`Zap.marks(title, texts)` usa la **segunda cabeza**, entrenada por nosotros en
`kryptopass-form-model/rules`: marca qué palabras de los textos de alrededor de una
contraseña dicen una regla («8», «mayúscula», «solo»). `@kryptopass/password-rules` las
convierte en reglas para el generador. Su formato está en `rules.ts` y tiene que ser el
mismo que el de `rules/learn.py`; `test/rules-reference.json` lo comprueba.

## Los archivos

| Archivo | Qué es | MB |
|---|---|---:|
| `trunk.onnx` | Las dos primeras capas de Zap, comunes a las dos cabezas | 10 |
| `forms.onnx` | El resto de Zap, sin tocar | 11 |
| `rules.onnx` | La segunda cabeza; se abre la primera vez que hace falta | 10 |

Los crea `rules/export.py` (`kryptopass-form-model`), que comprueba que Zap partido
responde exactamente lo mismo que entero. No están en Git: `tools/fetch-zap.sh` los deja
en `public/zap/` y comprueba su SHA-256 con `tools/zap.sha256`. Zap tiene licencia MIT.
Quien usa el paquete le pasa los archivos ya abiertos. Sin ellos deciden las reglas.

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
