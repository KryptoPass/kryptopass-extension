// What KryptoPass is asked and what the page ends up with after the gesture.
import { ALIAS, PASSWORD, wait } from './cases.mjs';

const CODE = '123456';
const values = (me, selector = 'input:visible') => me.page.locator(selector).evaluateAll((all) => all.map(({ value }) => value));

/** Waits for the page to hold this, and says what it holds in the end. */
async function holds(me, expected) {
  let now;
  for (let left = 100; left; left--) {
    now = await values(me);
    if (JSON.stringify(now) === JSON.stringify(expected)) break;
    await wait(100);
  }
  return now;
}

/** The first two fields once they hold this and stay so. */
async function stays(me, expected) {
  let now;
  for (let left = 100, still = 0; left && still < 10; left--) {
    now = (await values(me)).slice(0, 2);
    still = JSON.stringify(now) === JSON.stringify(expected) ? still + 1 : 0;
    await wait(100);
  }
  return now;
}

/** What each page holds after the gesture, and how KryptoPass is asked when it
 * is repeated. */
const table = {
  'login.html': [ALIAS, PASSWORD], 'clave.html': [PASSWORD], 'paginas.html': [ALIAS], 'pasos.html': [ALIAS],
  'sin-formulario.html': [ALIAS, ''], 'un-formulario.html': [ALIAS, ''], 'componente.html': [ALIAS], 'acceso.html': [ALIAS],
  'react/user?modo=desmonta': [ALIAS], 'react/user?modo=reutiliza': [ALIAS],
  'codigo.html': [CODE], 'casillas.html': [...CODE],
  'recuperar.html': [ALIAS], 'boletin.html': null, 'marco.html': null,
};
const once = Object.entries(table).map(([path, expected]) => [`gesto en ${path}`,
  expected ? { page: expected, again: expected, asked: ['start', 'start'] } : { page: true, again: true, asked: ['notice', 'notice'] },
  async (me, { gesture, asked }) => {
    const seen = async () => {
      const now = await (expected ? holds(me, expected) : values(me));
      return expected ? now.slice(0, expected.length) : now.every((value) => value === '');
    };
    await me.open(path);
    await wait(300);
    await gesture(me);
    await asked(1);
    const page = await seen();
    await wait(300);
    await gesture(me);
    const all = await asked(2);
    await wait(300);
    return { page, again: await seen(), asked: all };
  }]);

const reads = Object.entries({
  'login.html': 'signIn', 'registro.html': 'create', 'cambiar.html': 'changePassword', 'recuperar.html': 'recover',
  'codigo.html': 'code', 'boletin.html': 'none',
}).map(([path, flow]) => [`flujo de ${path}`, [flow], async (me, { gesture, asked, flows }) => {
  await me.open(path);
  await wait(1500);
  await gesture(me);
  await asked(1);
  await wait(600);
  return flows();
}]);

/** What the page does while the user chooses the account, and how it ends. */
const redraws = [
  ['redibuja el formulario', [ALIAS, PASSWORD], () => {
    const form = document.querySelector('form');
    form.replaceWith(form.cloneNode(true));
  }],
  ['lo quita y lo trae de vuelta', [ALIAS, PASSWORD], () => {
    const form = document.querySelector('form');
    const next = form.cloneNode(true);
    form.replaceWith('Cargando');
    setTimeout(() => document.body.append(next), 600);
  }],
  ['lo redibuja con un aviso y otros textos', [ALIAS, PASSWORD], () => {
    const form = document.querySelector('form');
    const next = form.cloneNode(true);
    next.prepend('La sesión caducó');
    next.querySelector('input').placeholder = 'Tu usuario';
    form.replaceWith(next);
  }],
  ['lo cambia por un registro', ['', ''], () => {
    const form = document.querySelector('form');
    const next = form.cloneNode(true);
    next.querySelector('button').textContent = 'Crear cuenta';
    next.querySelector('[type=password]').autocomplete = 'new-password';
    document.querySelectorAll('h1, h2').forEach((title) => { title.textContent = 'Crear cuenta'; });
    form.replaceWith(next);
  }],
  ['lo redibuja y alguien escribe en él', ['otra', ''], () => {
    const form = document.querySelector('form');
    const next = form.cloneNode(true);
    form.replaceWith(next);
    next.querySelector('input').value = 'otra';
  }],
].map(([name, expected, change]) => [`durante la pregunta, la página ${name}`, expected,
  async (me, { gesture, hold, release, asked }) => {
    await me.open('login.html');
    await hold();
    await gesture(me);
    await asked(1);
    await me.page.evaluate(change);
    await release();
    await wait(2500);
    return (await values(me)).slice(0, 2);
  }]);

/** What the page does with what was just written, and how it ends. */
const erasures = [
  ['vacía los campos al rato', [ALIAS, PASSWORD], () => {
    document.addEventListener('change', () => setTimeout(() => {
      document.querySelectorAll('input').forEach((field) => { field.value = ''; });
    }, 80), { once: true });
  }],
  ['redibuja el formulario al recibir el usuario', [ALIAS, PASSWORD], () => {
    document.addEventListener('input', ({ target }) => {
      const form = document.querySelector('form');
      const next = form.cloneNode(true);
      next.querySelector('input').value = target.value;
      form.replaceWith(next);
    }, { once: true });
  }],
  ['vacía la contraseña al enfocarla', [ALIAS, PASSWORD], () => {
    document.querySelector('[type=password]').addEventListener('focus', ({ target }) => { target.value = ''; }, { once: true });
  }],
  ['la cambia por la de otra persona', ['otra', ''], () => {
    document.addEventListener('change', () => setTimeout(() => {
      const [user, password] = document.querySelectorAll('input');
      user.value = 'otra';
      password.value = '';
    }, 80), { once: true });
  }],
].map(([name, expected, prepare]) => [`tras rellenar, la página ${name}`, expected, async (me, { gesture, asked }) => {
  await me.open('login.html');
  await me.page.evaluate(prepare);
  await gesture(me);
  await asked(1);
  return stays(me, expected);
}]);

export const fills = [
  ...once,
  ...reads,
  ...redraws,
  ...erasures,
  ['tras rellenar, la página vacía siempre los campos', { page: ['', ''], writes: 2 }, async (me, { gesture, asked }) => {
    await me.open('login.html');
    await me.page.evaluate(() => {
      window.writes = 0;
      document.addEventListener('change', ({ target }) => {
        if (target.type === 'password') window.writes++;
        setTimeout(() => { target.value = ''; }, 50);
      });
    });
    await gesture(me);
    await asked(1);
    await me.page.waitForFunction(() => window.writes > 1);
    await wait(1200);
    return { page: (await values(me)).slice(0, 2), writes: await me.page.evaluate(() => window.writes) };
  }],
  ['un acceso dudoso solo se pregunta una vez', ['change', 'login'], async (me, { gesture, gestures }) => {
    for (let visit = 0; visit < 2; visit++) {
      await me.open('dudoso.html');
      await wait(300);
      await gesture(me);
      await holds(me, [ALIAS, PASSWORD]);
      await wait(400);
    }
    return gestures();
  }],
  ['dos gestos seguidos', { page: [ALIAS, PASSWORD], sane: true }, async (me, { gesture, asked }) => {
    await me.open('login.html');
    await Promise.all([gesture(me), gesture(me)]);
    const page = (await holds(me, [ALIAS, PASSWORD])).slice(0, 2);
    await wait(500);
    const starts = (await asked()).filter((type) => type === 'start').length;
    return { page, sane: starts >= 1 && starts <= 2 };
  }],
  ['rellenar un acceso', { page: [ALIAS, PASSWORD], asked: ['start'] }, async (me, { gesture, asked }) => {
    await me.open('login.html');
    await gesture(me);
    return { page: (await holds(me, [ALIAS, PASSWORD])).slice(0, 2), asked: await asked() };
  }],
  ['rellenar un acceso con la contraseña a la vista', [ALIAS, PASSWORD], async (me, { gesture }) => {
    await me.open('a-la-vista.html?entrar');
    await gesture(me);
    return holds(me, [ALIAS, PASSWORD]);
  }],
  ['rellenar solo la contraseña, a la vista', [PASSWORD], async (me, { gesture }) => {
    await me.open('a-la-vista.html?paso');
    await gesture(me);
    return holds(me, [PASSWORD]);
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
  ['el modelo sigue cargado cuando el trabajador duerme', { page: [ALIAS, PASSWORD], loaded: 1, decided: 1 },
    async (me, { gesture, sleep, noted }) => {
      await me.open('login.html');
      await me.page.locator('[type=password]').focus();
      while (!await noted('loaded')) await wait(100);
      await sleep();
      await gesture(me);
      const page = await stays(me, [ALIAS, PASSWORD]);
      return { page, loaded: await noted('loaded'), decided: await noted('decided') };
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
  ['un registro nunca recibe la contraseña guardada', { asked: ['propose'], saved: false }, async (me, { gesture, asked }) => {
    await me.open('registro.html');
    await gesture(me);
    const all = await asked(1);
    await wait(500);
    return { asked: all, saved: (await values(me)).includes(PASSWORD) };
  }],
];
