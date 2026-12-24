# @kryptopass/form-model

`FormModel.read(group, path)` devuelve para qué cree el modelo que es un formulario y con
qué confianza (de 0 a 1). No decide si se rellena.

`path` es la ruta de la página (`/signup`), sin la consulta: a menudo es lo único que
distingue entrar de crear cuenta cuando solo se pide el correo.

El paquete escribe el formulario en el formato del modelo y lee su respuesta. Quien
lo usa aporta el vocabulario y la función que ejecuta la red. Los textos de la
página nunca se convierten en marcas del formato, aunque digan `[FLD]`.

## El modelo

[Zap](https://github.com/c0yrlos/Zap), con licencia MIT: 21 MB en int8. No está en
Git. `tools/fetch-model.sh` lo descarga en `public/model/`, en una revisión fija, y
comprueba su SHA-256. Para cambiarlo hay que cambiar la revisión y `tools/model.sha256`.
Sin esos archivos la extensión rellena igual y no anota nada.

## Medida del 2026-12-24

359 formularios etiquetados, con el mismo código y el modelo int8. Donde las reglas
no rellenan, a partir del 90 % de confianza: 13 accesos ganados y 1 error nuevo.
Con el 95 %: 10 y 0. Hay pocos casos en español (12) y parte de las páginas pudo
estar en su entrenamiento.
