# Pruebas en el navegador

`pnpm build && pnpm test:browser` abre la extensión compilada en Chromium, con un perfil
nuevo por caso y un host que anota y da una cuenta inventada. No usa KryptoPass ni cuentas reales. Con un
argumento, solo ejecuta los casos cuyo nombre lo contiene:
`pnpm test:browser "como Google"`.

El navegador es el de Playwright (`pnpm exec playwright-core install chromium`) o el
Chromium que indique `KRYPTOPASS_TEST_BROWSER`. Cada caso de `cases.mjs` dice qué hace
la persona y qué cuenta se debe ofrecer guardar. Los de `fills.mjs` dicen cómo queda la
página tras el gesto de rellenar y qué se le preguntó a KryptoPass. Los de `passwords.mjs`
prueban las contraseñas nuevas: qué se pide, qué se escribe y qué pasa si la página la rechaza.

Un programa no puede hacer un gesto que dé `activeTab`. Por eso se prueba una copia de la
extensión con permiso para las páginas de prueba; `Alt+K` se comprueba a mano.
