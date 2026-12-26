# @kryptopass/session

Lo que pide la página, menos lo que ya se entregó (`docs/arquitectura.md`, «La página manda»).
`asked` lee la operación y los campos del veredicto; `decide` resta y elige qué hacer.

Reglas de un acceso iniciado por un gesto. Recibe un veredicto, la ubicación
del documento y la hora. Devuelve una decisión y el estado que puede conservar
la extensión por pestaña. Solo maneja nombres de campos; nunca recibe valores.
La aplicación decide la cuenta y la validez del vale.

Una abstención espera dentro del plazo. Una segunda oferta, otro origen o el
vencimiento terminan el acceso. Un campo ausente no se vuelve a pedir.
