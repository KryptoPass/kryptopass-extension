// What KryptoPass is asked and what the page ends up with after the gesture.
import { ALIAS, PASSWORD, wait } from './cases.mjs';

const CODE = '123456';
const values = (me, selector = 'input:visible') => me.page.locator(selector).evaluateAll((all) => all.map(({ value }) => value));

/** Waits for the page to hold this, and says what it holds in the end. */
async function holds(me, expected) {
  let now;
  for (let left = 40; left; left--) {
    now = await values(me);
    if (JSON.stringify(now) === JSON.stringify(expected)) break;
    await wait(100);
  }
  return now;
}

export const fills = [
  ['rellenar un acceso', { page: [ALIAS, PASSWORD], asked: ['start'] }, async (me, { gesture, asked }) => {
    await me.open('login.html');
    await gesture(me);
    return { page: (await holds(me, [ALIAS, PASSWORD])).slice(0, 2), asked: await asked() };
  }],
  ['rellenar dos páginas y el código', { pages: [[ALIAS], [PASSWORD], [CODE]], asked: ['start', 'continue', 'continue'] },
    async (me, { gesture, asked }) => {
      await me.open('paginas.html');
      await gesture(me);
      const pages = [await holds(me, [ALIAS])];
      await me.press('Siguiente');
      await me.page.waitForURL('**/clave.html');
      pages.push(await holds(me, [PASSWORD]));
      await me.press('Entrar');
      await me.page.waitForURL('**/codigo.html');
      pages.push(await holds(me, [CODE]));
      return { pages, asked: await asked() };
    }],
  ['rellenar dos páginas, con el trabajador dormido', [PASSWORD], async (me, { gesture, sleep }) => {
    await me.open('paginas.html');
    await gesture(me);
    await holds(me, [ALIAS]);
    await wait(300);
    await sleep();
    await me.page.bringToFront();
    await me.press('Siguiente');
    await me.page.waitForURL('**/clave.html');
    return holds(me, [PASSWORD]);
  }],
  ['rellenar pasos en el mismo documento', { page: [ALIAS, PASSWORD], asked: ['start', 'continue'] }, async (me, { gesture, asked }) => {
    await me.open('pasos.html');
    await gesture(me);
    await holds(me, [ALIAS]);
    await wait(300);
    await me.press('Siguiente');
    return { page: await holds(me, [ALIAS, PASSWORD]), asked: await asked() };
  }],
  ['otro gesto en otra pestaña retira la pregunta', { first: ['', ''], second: [ALIAS, PASSWORD], asked: ['start', 'cancel', 'start'] },
    async (me, { gesture, hold, person, asked }) => {
      await me.open('login.html');
      await hold();
      await gesture(me);
      await asked(1);
      const other = await person();
      await other.open('login.html');
      await gesture(other);
      const second = (await holds(other, [ALIAS, PASSWORD])).slice(0, 2);
      return { first: (await values(me)).slice(0, 2), second, asked: await asked() };
    }],
  ['cambiar de página retira la pregunta', { page: [''], asked: ['start', 'cancel'] }, async (me, { gesture, hold, asked }) => {
    await me.open('login.html');
    await hold();
    await gesture(me);
    await asked(1);
    await me.open('clave.html');
    await asked(2);
    await wait(500);
    return { page: await values(me), asked: await asked() };
  }],
  ['un registro no se rellena', { asked: ['notice'], empty: true }, async (me, { gesture, asked }) => {
    await me.open('registro.html');
    await gesture(me);
    return { asked: await asked(1), empty: (await values(me)).every((value) => value === '' || value === 'on') };
  }],
];
