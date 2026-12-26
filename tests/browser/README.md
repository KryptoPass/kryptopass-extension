# Pruebas en el navegador

`pnpm build && pnpm test:browser` abre la extensión compilada en Chromium, con un perfil
nuevo por caso y un host que solo anota. No usa KryptoPass ni cuentas reales. Con un
argumento, solo ejecuta los casos cuyo nombre lo contiene:
`pnpm test:browser "como Google"`.

El navegador es el de Playwright (`pnpm exec playwright-core install chromium`) o el
Chromium que indique `KRYPTOPASS_TEST_BROWSER`. Cada caso de `cases.mjs` dice qué hace
la persona y qué cuenta se debe ofrecer guardar.
