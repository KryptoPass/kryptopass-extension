# @kryptopass/log

Registro de la extensión con [LogTape](https://logtape.org) (MIT, sin dependencias).

```ts
const log = logger('host');
log.warn('lost', { reason: 'hostNotInstalled' });
```

`logger(part)` anota sucesos de una parte. `start(kept)` se llama una vez en el service
worker: todo va a la consola y a `kept`. `recent(store, wait)` crea ese segundo destino,
que conserva los 400 últimos sucesos aunque el trabajador se duerma.

## Qué se puede anotar

Solo números, sí o no, y **palabras escritas en nuestro código**. Un `string` cualquiera
no compila: ni usuarios, ni sitios, ni textos de la página, ni el mensaje de un error.
Los datos posibles están en `src/safe.ts`. Al ejecutarse se vuelve a filtrar: lo que no
parezca una palabra sale como `?`, y un dato desconocido se descarta.

`types/safe.ts` comprueba con `tsc` lo que no debe compilar.

No se usa en los content scripts, porque su consola es la de la página, ni en los
paquetes de lógica, que devuelven su motivo a quien los llama.
