# @kryptopass/page-messages

Contrato JSON entre el agente y la extensión. Los validadores reciben `unknown`
y devuelven el mensaje tipado o un motivo fijo. Sin DOM ni APIs de extensión.

`scan` solicita una captura. `snapshot` viaja por `runtime.sendMessage` para que
el navegador identifique origen, pestaña, marco y documento. `prepare` comprueba
referencias antes de entregar valores con `fill`. `watch` limita la observación;
`changed` solo pide otra lectura. Un `watch` con plazo vencido desconecta el
observador. `prepared` y `filled` solo se aceptan para la captura pendiente.
`filled` informa de lo escrito y nunca permite repetir una entrega.
El número de captura es local al documento.
Ningún mensaje acredita un sitio, una cuenta ni permiso de entrega.

`size` se inyecta para medir los bytes UTF-8 del JSON sin depender del DOM.
Los límites de texto descriptivo cuentan unidades UTF-16 y no recortan secretos.
