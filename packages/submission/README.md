# @kryptopass/submission

Reconoce en la página qué ha enviado el usuario. Zona de la página; sin APIs de extensión.

| Pieza | Responsabilidad |
|---|---|
| `Gestures` | Qué eventos son un gesto real que puede enviar un formulario |
| `Edits` | Qué campos editó el usuario, sin guardar sus valores |
| `readSending` | Qué se envía: un usuario o una cuenta |
| `Attempt` | Si los campos enviados siguen pidiendo lo mismo, aunque React los reutilice |
| `watchReturn` | Si el acceso vuelve a aparecer |
