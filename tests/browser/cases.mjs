// What a person does in each page, and the account that KryptoPass must end up
// offering to save: `null` if none.
export const EMAIL = 'ana@example.org';
export const ALIAS = 'ana';
export const PASSWORD = 'inventada-123';
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One tab and the hands on it. */
export class Person {
  constructor(page, [site, other]) {
    Object.assign(this, { page, site, other });
  }
  open(path, site = this.site) { return this.page.goto(site + path); }
  async type(selector, text) {
    const field = this.page.locator(selector);
    await field.click();
    await field.pressSequentially(text);
  }
  user(name) { return this.type('input[autocomplete^="username"]', name); }
  password(text = PASSWORD) { return this.type('input[type="password"]:visible', text); }
  code() { return this.type('input[name="code"]', '123456'); }
  asksCode() { return this.page.locator('input[name="code"]').waitFor(); }
  press(name) { return this.page.getByRole('button', { name, exact: true }).click(); }
  /** The first of two pages, up to the second. */
  async firstPage(name) {
    await this.open('paginas.html');
    await this.user(name);
    await this.press('Siguiente');
    await this.page.waitForURL('**/clave.html');
  }
  /** Every field of the form. `differ` types a different password in each. */
  async wholeForm(name, differ = false) {
    let count = 0;
    for (const field of await this.page.locator('form input:visible').all()) {
      const type = await field.getAttribute('type');
      if (['checkbox', 'radio', 'submit', 'button'].includes(type)) continue;
      await field.click();
      await field.pressSequentially(type === 'password' ? PASSWORD + (differ ? count++ : '') : name);
    }
  }
  send() { return this.page.locator('form button:visible').last().click(); }
}

/** Puts the service worker to sleep, as the browser does between two steps. */
export async function sleep({ context, extension }) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extension}/manifest.json`);
  const session = await context.newCDPSession(page);
  let status;
  session.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
    for (const version of versions) status = version.runningStatus;
  });
  await session.send('ServiceWorker.enable');
  await wait(300);
  await session.send('ServiceWorker.stopAllWorkers');
  await wait(800);
  await page.close();
  if (status !== 'stopped') throw new Error('the worker is still running');
}

async function react(me, query, name = ALIAS) {
  await me.open(`react/user?modo=${query}`);
  await me.user(name);
  await me.press('Siguiente');
}

const saves = (username) => ({ username, password: PASSWORD });
export const cases = [
  ['como Google', saves(EMAIL), async (me) => {
    await me.open('sin-formulario.html');
    await me.user(EMAIL);
    await me.press('Siguiente');
    await me.password();
    await me.press('Siguiente');
  }],
  ['como Google, con un alias', saves(ALIAS), async (me) => {
    await me.open('sin-formulario.html');
    await me.user(ALIAS);
    await me.press('Siguiente');
    await me.password();
    await me.press('Siguiente');
  }],
  ['como Google, desde la contraseña', saves(EMAIL), async (me) => {
    await me.open(`sin-formulario.html?muestra=${EMAIL}`);
    await me.password();
    await me.press('Siguiente');
  }],
  ['como Google, a recuperar la contraseña', null, async (me) => {
    await me.open(`sin-formulario.html?muestra=${EMAIL}`);
    await me.password();
    await me.press('¿Olvidaste la contraseña?');
    await wait(300);
    await me.open('dentro.html');
  }],
  ['como Microsoft', saves(EMAIL), async (me) => {
    await me.open('un-formulario.html');
    await me.user(EMAIL);
    await me.press('Siguiente');
    await me.password();
    await me.press('Iniciar sesión');
  }],
  ['como Microsoft, con pantalla intermedia y Enter', saves(EMAIL), async (me) => {
    await me.open('un-formulario.html?intermedia');
    await me.user(EMAIL);
    await me.page.keyboard.press('Enter');
    await me.press('Usar mi contraseña');
    await me.password();
    await me.page.keyboard.press('Enter');
  }],
  ['pasos en el mismo formulario', saves(EMAIL), async (me) => {
    await me.open('pasos.html');
    await me.user(EMAIL);
    await me.press('Siguiente');
    await me.password();
    await me.press('Siguiente');
  }],
  ['dos páginas', saves(ALIAS), async (me) => {
    await me.firstPage(ALIAS);
    await me.password();
    await me.press('Entrar');
  }],
  ['dos páginas, con el trabajador dormido', saves(ALIAS), async (me, world) => {
    await me.firstPage(ALIAS);
    await wait(300);
    await sleep(world);
    await me.page.bringToFront();
    await me.password();
    await me.press('Entrar');
  }],
  ['contraseña errónea y otro intento', saves(ALIAS), async (me) => {
    await me.firstPage(ALIAS);
    await me.open('mal.html');
    await me.password('errónea');
    await me.press('Entrar');
    await me.page.waitForURL('**/clave.html');
    await wait(1200);
    await me.password();
    await me.press('Entrar');
  }],
  ['contraseña sin usuario', null, async (me) => {
    await me.open('clave.html');
    await me.password();
    await me.press('Entrar');
  }],
  ['la página muestra dos correos', null, async (me) => {
    await me.firstPage(EMAIL);
    await me.open('dos-correos.html');
    await me.password();
    await me.press('Entrar');
  }],
  ['la página muestra otro correo', null, async (me) => {
    await me.firstPage(EMAIL);
    await me.open('otro-correo.html');
    await me.password();
    await me.press('Entrar');
  }],
  ['la contraseña va en otro origen', null, async (me) => {
    await me.firstPage(EMAIL);
    await me.open('clave.html', me.other);
    await me.password();
    await me.press('Entrar');
  }],
  ['React, desmonta los campos', saves(ALIAS), async (me) => {
    await react(me, 'desmonta');
    await me.password();
    await me.press('Entrar');
    await me.asksCode();
  }],
  ['React, sin formulario', saves(ALIAS), async (me) => {
    await react(me, 'suelto');
    await me.password();
    await me.press('Entrar');
    await me.asksCode();
  }],
  ['React, reutiliza el campo', saves(ALIAS), async (me) => {
    await react(me, 'reutiliza');
    await me.password();
    await me.press('Entrar');
    await me.asksCode();
  }],
  ['React, reutiliza el campo y se escribe el código', saves(ALIAS), async (me) => {
    await react(me, 'reutiliza');
    await me.password();
    await me.press('Entrar');
    await me.code();
  }],
  ['React, reutiliza el campo sin pedir código', saves(ALIAS), async (me) => {
    await react(me, 'reutiliza&directo');
    await me.password();
    await me.press('Entrar');
    await me.page.getByText('Dentro').waitFor();
  }],
  ...['desmonta', 'reutiliza'].map((mode) => [`React, ${mode}: contraseña errónea y otro intento`, saves(ALIAS), async (me) => {
    await react(me, `${mode}&mal`);
    await me.password('errónea');
    await me.press('Entrar');
    await wait(1500);
    await me.password();
    await me.press('Entrar');
    await me.asksCode();
  }]),
  ['React, el campo del usuario pasa a ser el código', saves(ALIAS), async (me) => {
    await me.open('react/user?modo=completo');
    await me.user(ALIAS);
    await me.password();
    await me.press('Entrar');
    await me.asksCode();
    await wait(1500);
    await me.code();
  }],
  ['mostrar la contraseña no es avanzar', null, async (me) => {
    await me.open('login.html');
    await me.wholeForm(ALIAS);
    await me.page.evaluate(() => document.querySelector('form').addEventListener('submit', (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      document.querySelector('input[type="password"]').type = 'text';
    }, true));
    await me.send();
  }],
  ['un acceso a medias en otra pestaña', saves(ALIAS), async (me, world) => {
    await me.open('react/user?modo=completo&espera=4000');
    await me.user(ALIAS);
    await me.password();
    await me.press('Entrar');
    const meanwhile = await world.person();
    await meanwhile.open('login.html');
    await meanwhile.wholeForm('beto');
    await meanwhile.send();
    await wait(1000);
    await me.page.bringToFront();
    await me.asksCode();
  }],
  ['acceso normal', saves(ALIAS), async (me) => {
    await me.open('login.html');
    await me.wholeForm(ALIAS);
    await me.send();
  }],
  ['registro', saves(EMAIL), async (me) => {
    await me.open('registro.html');
    await me.wholeForm(EMAIL);
    await me.send();
  }],
  ['cambiar la contraseña', null, async (me) => {
    await me.open('cambiar.html');
    await me.wholeForm(EMAIL, true);
    await me.send();
  }],
  ['recuperar la contraseña', null, async (me) => {
    await me.open('recuperar.html');
    await me.wholeForm(EMAIL);
    await me.send();
  }],
  ['el correo de un boletín no es un usuario', null, async (me) => {
    await me.open('boletin.html');
    await me.wholeForm(EMAIL);
    await me.send();
    await wait(300);
    await me.open('clave.html');
    await me.password();
    await me.press('Entrar');
  }],
];
