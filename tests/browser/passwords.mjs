// New passwords: what KryptoPass is asked, what the page holds and what is saved.
import { EMAIL, PASSWORD, wait } from './cases.mjs';

const secrets = (me) => me.page.locator('input[type=password]').evaluateAll((all) => all.map(({ value }) => value));
/** The host makes them of 20 characters, or of what the page asks. */
const LONG = 'nueva-inventada-xyz0';
const SHORT = 'nueva-inventada1';

/** The same in every field, also those in plain text. */
const inAll = (me, expected) => holds(me, expected, () =>
  me.page.locator('input').evaluateAll((all) => all.map(({ value }) => value)));

/** Waits for the page to hold these passwords, and says which it holds. */
async function holds(me, expected, read = secrets) {
  let now;
  for (let left = 80; left; left--) {
    now = await read(me).catch(() => undefined);
    if (JSON.stringify(now) === JSON.stringify(expected)) break;
    await wait(100);
  }
  return now;
}

async function begin(me, world, path, first = [LONG, LONG]) {
  await me.open(path);
  await me.user(EMAIL);
  await wait(300);
  await world.gesture(me);
  return holds(me, first);
}

/** Sends it, and what is offered at the end. */
async function sent(me, world) {
  await me.press('Crear cuenta');
  await me.page.waitForURL('**/{dentro,codigo}.html');
  await wait(1500);
  return world.standing();
}

/** From the address on, a sign-up in steps that never says whose the password is. */
async function inSteps(me, world) {
  await me.press('Continuar');
  await me.type('input[autocomplete="one-time-code"]', '123456');
  await me.press('Continuar');
  await me.page.locator('input[type=password]').first().click();
  await world.gesture(me);
  const page = await holds(me, [LONG, LONG]);
  const shown = (await world.requests()).find(({ type }) => type === 'propose')?.shown;
  await me.press('Regístrate con tu correo electrónico');
  await me.page.waitForURL('**/dentro.html');
  await wait(1500);
  return { page, shown, offer: await world.standing() };
}
const STEPS = { page: [LONG, LONG], shown: EMAIL, offer: { username: EMAIL, password: LONG } };

export const passwords = [
  ['registro por pasos', STEPS, async (me, world) => {
    await me.open('registro-por-pasos.html?registro');
    await me.type('input[type=email]', EMAIL);
    return inSteps(me, world);
  }],
  ['registro por pasos con el correo del acceso', STEPS, async (me, world) => {
    await world.noAccounts();
    await me.open('registro-por-pasos.html');
    await me.type('input[type=email]', EMAIL);
    await world.gesture(me);
    await world.asked(1);
    await me.page.locator('#alta').click();
    return inSteps(me, world);
  }],
  ['registro por pasos con el correo ya puesto', STEPS, async (me, world) => {
    await me.open('registro-por-pasos.html');
    await me.type('input[type=email]', EMAIL);
    await me.page.locator('#alta').click();
    return inSteps(me, world);
  }],
  ['otro registro en la misma pestaña no cambia la contraseña del anterior', {
    asked: [['propose', EMAIL], ['propose', 'beto@example.org']],
  }, async (me, world) => {
    for (const address of [EMAIL, 'beto@example.org']) {
      await me.open('registro-por-pasos.html?registro');
      await me.type('input[type=email]', address);
      await me.press('Continuar');
      await me.type('input[autocomplete="one-time-code"]', '123456');
      await me.press('Continuar');
      await me.page.locator('input[type=password]').first().click();
      await world.gesture(me);
      await holds(me, [LONG, LONG]);
    }
    return { asked: (await world.requests()).map(({ type, shown }) => [type, shown]) };
  }],
  ['crear una cuenta', { asked: ['propose'], offer: { username: EMAIL, password: LONG } }, async (me, world) => {
    await me.open('registro.html');
    await me.type('input[type=email]', EMAIL);
    await world.gesture(me);
    await holds(me, [LONG, LONG]);
    const asked = await world.asked(1);
    return { asked, offer: await sent(me, world) };
  }],
  ['crear una cuenta con las reglas de la página', { rules: true, user: EMAIL, operation: 'create' }, async (me, world) => {
    await me.open('reglas.html');
    await me.user(EMAIL);
    await world.gesture(me);
    await world.asked(1);
    const [{ page, shown, operation }] = await world.requests();
    return { rules: /minlength: 10/.test(page.rules) && /maxlength: 20;/.test(page.rules), user: shown, operation };
  }],
  ['crear una cuenta desde el usuario vacío', {
    user: 'name', beside: true, username: 'ana', page: [LONG, LONG], offer: { username: 'ana', password: LONG },
  }, async (me, world) => {
    await me.open('reglas.html');
    await me.page.locator('input[name=user]').focus();
    const box = await me.page.locator('input[name=user]').boundingBox();
    await world.gesture(me);
    const page = await holds(me, [LONG, LONG]);
    const username = await me.page.locator('input[name=user]').inputValue();
    const [{ user, place }] = await world.requests();
    return { user, beside: Math.abs(place.height - box.height) < 2, username, page, offer: await sent(me, world) };
  }],
  ['el panel sale junto al campo donde se está', { beside: [true, true, true] }, async (me, world) => {
    await me.open('reglas.html');
    const beside = [];
    for (const name of ['p1', 'p2', 'user']) {
      const field = me.page.locator(`input[name=${name}]`);
      await field.click();
      const box = await field.boundingBox();
      await world.gesture(me);
      const { place } = (await world.asked(beside.length + 1), await world.requests()).at(-1);
      beside.push(Math.abs(place.y - box.y) < 2 && Math.abs(place.height - box.height) < 2);
      await wait(1500);
    }
    return { beside };
  }],
  ['repetir el gesto en el usuario lo cambia', { users: ['name', 'name', null], reasons: ['gesture', 'gesture'] }, async (me, world) => {
    await me.open('reglas.html');
    await me.page.locator('input[name=user]').focus();
    await world.gesture(me);
    await holds(me, [LONG, LONG]);
    await wait(900);
    await me.page.locator('input[name=user]').click();
    await world.gesture(me);
    await world.asked(2);
    await wait(1500);
    await me.page.locator('input[name=p1]').click();
    await world.gesture(me);
    await world.asked(3);
    const all = await world.requests();
    return { users: all.map(({ user }) => user), reasons: all.flatMap(({ reason }) => reason ?? []) };
  }],
  ['un correo vacío pide un correo', { user: 'email' }, async (me, world) => {
    await me.open('registro.html');
    await me.page.locator('input[type=password]').first().focus();
    await world.gesture(me);
    await world.asked(1);
    const [{ user }] = await world.requests();
    return { user };
  }],
  ['cambiar la contraseña con una nueva', { page: [PASSWORD, LONG, LONG], operation: 'change', offer: { username: '', password: LONG } },
    async (me, world) => {
      await me.open('cambiar.html');
      await wait(300);
      await world.gesture(me);
      const page = await holds(me, [PASSWORD, LONG, LONG]);
      const [{ operation }] = await world.requests();
      await me.press('Guardar cambios');
      await me.page.waitForURL('**/dentro.html');
      await wait(1500);
      return { page, operation, offer: await world.standing() };
    }],
  ['la página la rechaza al enviar y se corrige sola', { page: [SHORT, SHORT], offer: { username: EMAIL, password: SHORT } },
    async (me, world) => {
      await begin(me, world, 'rechazo.html');
      await me.press('Crear cuenta');
      const page = await holds(me, [SHORT, SHORT]);
      return { page, offer: await sent(me, world) };
    }],
  ['la página la rechaza al escribirla', { page: [SHORT, SHORT], asked: ['propose', 'adjust'] }, async (me, world) => {
    const page = await begin(me, world, 'rechazo.html?vivo', [SHORT, SHORT]);
    await wait(1500);
    return { page, asked: await world.asked(2) };
  }],
  ['la página la rechaza y vacía los campos', { page: [SHORT, SHORT], offer: { username: EMAIL, password: SHORT } }, async (me, world) => {
    await begin(me, world, 'rechazo.html?vacia');
    await me.press('Crear cuenta');
    const page = await holds(me, [SHORT, SHORT]);
    return { page, offer: await sent(me, world) };
  }],
  ['la página la rechaza en otra carga', { page: [SHORT, SHORT], offer: null }, async (me, world) => {
    await begin(me, world, 'rechazo.html?servidor');
    await me.press('Crear cuenta');
    await me.page.waitForURL('**/rechazo.html?servidor-error');
    const page = await holds(me, [SHORT, SHORT]);
    return { page, offer: await world.standing() };
  }],
  ['la página la rechaza sin decir por qué', { reasons: ['refused'] }, async (me, world) => {
    await begin(me, world, 'rechazo.html?mudo');
    await me.press('Crear cuenta');
    await world.asked(2);
    return { reasons: (await world.requests()).flatMap(({ reason }) => reason ?? []) };
  }],
  ['rechaza el correo y no la contraseña', { page: [LONG, LONG], asked: ['propose'] }, async (me, world) => {
    await begin(me, world, 'rechazo.html?ocupado');
    await me.press('Crear cuenta');
    await wait(2500);
    return { page: await secrets(me), asked: await world.asked(1) };
  }],
  ['repetir el gesto pide otra', { reasons: ['gesture'], page: ['nueva-inventada-xyz1', 'nueva-inventada-xyz1'] }, async (me, world) => {
    await begin(me, world, 'rechazo.html');
    await wait(900);
    await world.gesture(me);
    const page = await holds(me, ['nueva-inventada-xyz1', 'nueva-inventada-xyz1']);
    return { reasons: (await world.requests()).flatMap(({ reason }) => reason ?? []), page };
  }],
  // "Show password" leaves plain text fields, and Google begins that way.
  ['una contraseña nueva a la vista', { page: [LONG, LONG], asked: ['propose'], offer: LONG }, async (me, world) => {
    await me.open('a-la-vista.html');
    await wait(300);
    await world.gesture(me);
    const page = await inAll(me, [LONG, LONG]);
    const asked = await world.asked(1);
    await me.press('Cambiar la contraseña');
    await me.page.waitForURL('**/dentro.html');
    await wait(1500);
    return { page, asked, offer: (await world.standing())?.password };
  }],
  ['ocultarla mientras se pregunta', { page: [LONG, LONG] }, async (me, world) => {
    await me.open('a-la-vista.html');
    await wait(300);
    await world.hold();
    await world.gesture(me);
    await world.asked(1);
    await me.page.locator('.eye').first().click();
    await world.release();
    return { page: await inAll(me, [LONG, LONG]) };
  }],
  ['escribir otra a mano', { asked: ['propose'], offer: { username: EMAIL, password: PASSWORD } }, async (me, world) => {
    await begin(me, world, 'rechazo.html?ocupado');
    for (const name of ['p1', 'p2']) {
      await me.page.locator(`input[name=${name}]`).fill('');
      await me.type(`input[name=${name}]`, PASSWORD);
    }
    await wait(1000);
    await me.press('Crear cuenta');
    await wait(500);
    const offer = await sent(me, world);
    return { asked: (await world.asked(1)).filter((type) => type !== 'offer'), offer };
  }],
];
