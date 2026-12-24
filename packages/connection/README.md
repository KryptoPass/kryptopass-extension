# @kryptopass/connection

`Connection` recibe una fábrica de puertos y un temporizador. `request` envía
`start`, `continue`, `cancel`, `notice`, `offer` o `withdraw` y devuelve una respuesta validada para esa
petición. El vale es opaco. No hay lista de cuentas ni reenvío automático.
Si se pierde el puerto fallan sus peticiones pendientes. El siguiente gesto
o paso abre otro puerto; nunca se reproduce una operación anterior.
