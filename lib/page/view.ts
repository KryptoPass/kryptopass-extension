import { browser } from 'wxt/browser';
import type { Snapshot } from '@kryptopass/page-messages';
import { PageParser } from '@kryptopass/page-parser';
import type { Answer, Seen } from '../background/view';

const LOOK_MS = 700;
const purposes: Record<string, string> = {
  login: 'Entrar', signup: 'Crear cuenta', passwordChange: 'Cambiar contraseña', recovery: 'Recuperar',
  oneTimeCode: 'Código', payment: 'Pago', address: 'Dirección', newsletter: 'Boletín', contact: 'Contacto',
  search: 'Búsqueda', other: 'Otro',
};
const roles: Record<string, string> = {
  username: 'usuario', email: 'correo', currentPassword: 'contraseña actual', newPassword: 'contraseña nueva',
  oneTimeCode: 'código', tel: 'teléfono', name: 'nombre completo', givenName: 'nombre', familyName: 'apellido',
  organization: 'empresa', street: 'calle', address2: 'dirección 2', city: 'ciudad', region: 'región',
  postalCode: 'código postal', country: 'país', cardName: 'titular', cardNumber: 'n.º de tarjeta',
  cardExpiry: 'caducidad', cardMonth: 'mes', cardYear: 'año', cardCode: 'CVV', birthday: 'nacimiento',
  search: 'búsqueda', captcha: 'captcha', other: 'otro',
};
const rules: Record<string, string> = {
  match: 'rellenan', offerUsername: 'preguntan', abstain: 'no rellenan',
};
const actions: Record<string, string> = { fill: 'Rellena', ask: 'Pregunta', nothing: 'No rellena' };
const whys: Record<string, string> = {
  agreed: 'los dos coinciden', rulesOnly: 'lo dicen las reglas', modelDisagrees: 'el modelo no está de acuerdo',
  noCue: 'nada dice que sea un acceso y el modelo no lo confirma',
  modelOnly: 'lo dice el modelo', pageDenies: 'el modelo lo dice, pero la página declara otra cosa',
  forgotten: 'solo pide el usuario', modelProposes: 'lo propone el modelo', ruledOut: 'el modelo ve otra cosa', notEligible: 'no se puede rellenar',
  unclear: 'no está claro',
};
const flows: Record<string, string> = {
  signIn: 'iniciar sesión', code: 'código', create: 'crear cuenta', changePassword: 'cambiar contraseña',
  setPassword: 'contraseña nueva', recover: 'recuperar', profile: 'datos personales',
};
const targets: Record<string, string> = { username: 'usuario', password: 'contraseña', oneTimeCode: 'código' };
const colors: Record<string, string> = { fill: '#1a7f37', ask: '#9a6700', nothing: '#57606a' };
const percent = (value: number) => `${Math.round(value * 100)} %`;

const css = `
  :host { all: initial; }
  * { box-sizing: border-box; font: 12px/1.35 system-ui, sans-serif; }
  .form, .field { position: fixed; border: 2px dashed var(--c); border-radius: 6px; pointer-events: none; }
  .field { border: 1px solid var(--c); border-radius: 3px; }
  button { border: 0; cursor: pointer; }
  .tag, .role, .all { background: var(--c); color: #fff; border-radius: 4px; padding: 2px 6px; white-space: nowrap; }
  .tag, .role { position: fixed; }
  .tag { pointer-events: auto; font-weight: 600; }
  .role { font-size: 11px; padding: 0 5px; pointer-events: none; opacity: .92; }
  .all { --c: #24292f; position: fixed; left: 8px; bottom: 8px; padding: 4px 8px; pointer-events: auto; }
  .more { position: fixed; right: 8px; bottom: 8px; width: min(560px, 95vw); max-height: 60vh; overflow: auto;
    background: #fff; color: #1f2328; border: 2px solid var(--c); border-radius: 8px; padding: 10px; pointer-events: auto; }
  .more pre { font: 11px/1.45 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; margin: 6px 0; }
  .more b { font-weight: 600; } .more button { background: #24292f; color: #fff; border-radius: 4px; padding: 3px 8px; }
`;

function element(name: string, className: string, text = ''): HTMLElement {
  const node = document.createElement(name);
  node.className = className;
  node.textContent = text;
  return node;
}

/** What could change the opinion. Typing or moving the focus does not. */
const meaning = (input: Snapshot['input']) => JSON.stringify(input, (key, value) =>
  ['focused', 'empty', 'written', 'ref'].includes(key) ? undefined : value);

/** Draws over the page how the model and the rules understand each form. */
export function view(): void {
  const parser = new PageParser(document, () => false);
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  host.popover = 'manual';
  host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:none;pointer-events:none;overflow:hidden';
  const style = element('style', '', css);
  const layer = element('div', '');
  const more = element('div', 'more');
  const all = element('button', 'all', 'KryptoPass mira…');
  more.hidden = true;
  root.append(style, layer, more, all);

  let port: ReturnType<typeof browser.runtime.connect> | undefined;
  let last = '';
  let capture = 0;
  let hidden = false;
  let dialogs = 0;
  let boxes: { nodes: HTMLElement[]; place: (nodes: HTMLElement[]) => void }[] = [];

  function open(form: Seen) {
    more.style.setProperty('--c', colors[form.decision.action]!);
    const { decision } = form;
    const gives = decision.action === 'nothing' ? '' : `: ${decision.targets.map(({ role }) => targets[role]).join(' y ')}`;
    const text = [
      `Decisión: ${actions[decision.action]}${gives} · ${whys[decision.why]}`,
      `Flujo: ${form.reading.flow ? flows[form.reading.flow] : 'ninguno'} · ${form.reading.sure ? 'seguro' : 'dudoso'}`,
      `Modelo: ${form.opinion.purposes.slice(0, 3).map(({ is, confidence }) => `${purposes[is]} ${percent(confidence)}`).join(' · ')}`,
      `Reglas: ${rules[form.verdict.kind]} · ${form.verdict.intent} · ${form.verdict.reasons.join(', ')}`,
      '', 'Lo que lee el modelo:', ...form.text,
      ...form.password ? ['', `Contraseña nueva: ${form.password.rules.text || 'sin reglas'} · acentos: ${form.password.rules.accents} · ${percent(form.password.rules.confidence)}`,
        ...form.password.around.texts.map(({ text, other }, at) => `${other ? '(otro campo) ' : ''}${text}${form.password!.marks
          .filter((mark) => mark.text === at).map(({ kind, quote, confidence }) => ` [${kind} «${quote}» ${percent(confidence)}]`).join('')}`)] : [],
      '', 'Campos:', ...form.opinion.fields.map(({ is, confidence }, i) => `${i + 1}. ${roles[is]} ${percent(confidence)}`),
    ].join('\n');
    const copy = element('button', '', 'Copiar');
    copy.onclick = () => void navigator.clipboard.writeText(text).then(() => { copy.textContent = 'Copiado'; });
    const close = element('button', '', 'Cerrar');
    close.onclick = () => { more.hidden = true; };
    more.replaceChildren(element('pre', '', text), copy, ' ', close);
    more.hidden = false;
  }

  function draw({ forms, ms, incomplete, error }: Answer) {
    layer.replaceChildren();
    more.hidden = true;
    boxes = forms.map((form) => {
      const [first] = form.opinion.purposes;
      const color = colors[form.decision.action]!;
      const frame = element('div', 'form');
      const tag = element('button', 'tag',
        `${actions[form.decision.action]} · ${whys[form.decision.why]} · modelo: ${purposes[first!.is]} ${percent(first!.confidence)}`);
      tag.onclick = () => open(form);
      const fields = form.opinion.fields.map(({ ref, is, confidence }) => ({
        ref, box: element('div', 'field'), role: element('span', 'role', `${roles[is]} ${percent(confidence)}`),
      }));
      const nodes = [frame, tag, ...fields.flatMap(({ box, role }) => [box, role])];
      for (const node of nodes) node.style.setProperty('--c', color);
      layer.append(...nodes);
      const inputs = fields.map(({ ref }) => parser.node(ref));
      return { nodes, place() {
        const rects = inputs.map((node) => node?.isConnected ? node.getBoundingClientRect() : undefined);
        const shown = rects.filter((rect) => rect?.width && rect.height) as DOMRect[];
        for (const node of nodes) node.style.display = shown.length ? '' : 'none';
        if (!shown.length) return;
        const put = (node: HTMLElement, left: number, top: number, width?: number, height?: number) => {
          Object.assign(node.style, { left: `${left}px`, top: `${top}px` });
          if (width !== undefined) Object.assign(node.style, { width: `${width}px`, height: `${height}px` });
        };
        const left = Math.min(...shown.map((r) => r.left)) - 10;
        const top = Math.min(...shown.map((r) => r.top)) - 10;
        const right = Math.max(...shown.map((r) => r.right)) + 10;
        put(frame, left, top, right - left,
          Math.max(...shown.map((r) => r.bottom)) - top + 10);
        // The names of the fields are usually on the left.
        put(tag, Math.max(0, right - tag.offsetWidth), Math.max(0, top - 24));
        fields.forEach(({ box, role }, i) => {
          const rect = rects[i];
          box.style.display = role.style.display = rect?.width ? '' : 'none';
          if (!rect) return;
          put(box, rect.left, rect.top, rect.width, rect.height);
          put(role, rect.right - role.offsetWidth, rect.bottom - 7);
        });
      } };
    });
    const frames = [...document.querySelectorAll('iframe')].filter((f) => f.offsetWidth > 60 && f.offsetHeight > 40).length;
    all.textContent = error ? `KryptoPass: el modelo falló (${error})`
      : incomplete ? 'KryptoPass no pudo leer esta página entera'
      : `KryptoPass ve ${forms.length} ${forms.length === 1 ? 'formulario' : 'formularios'} · ${ms} ms`
        + (frames ? ` · ${frames} ${frames === 1 ? 'marco' : 'marcos'} sin mirar` : '');
    place();
  }

  const place = () => boxes.forEach((box) => box.place(box.nodes));

  function look() {
    if (!host.isConnected) document.documentElement.append(host);
    // The last one opened is on top, also over the page's own dialogs.
    const modal = document.querySelectorAll('dialog:modal').length;
    if (modal !== dialogs || !host.matches(':popover-open')) {
      if (host.matches(':popover-open')) host.hidePopover();
      host.showPopover();
      dialogs = modal;
    }
    place();
    if (hidden || document.visibilityState !== 'visible') return;
    const snapshot = parser.scan(true);
    const now = location.pathname + meaning(snapshot.input);
    if (now === last) return;
    if (!port) {
      port = browser.runtime.connect({ name: 'view' });
      port.onMessage.addListener((answer: Answer) => { if (answer.capture === capture) draw(answer); });
      port.onDisconnect.addListener(() => { port = undefined; });
    }
    last = now;
    capture = snapshot.capture;
    // Which passwords are new is for the model to say.
    const around = snapshot.input.groups.flatMap(({ id, fields }) => {
      const near = parser.around(capture, fields.filter(({ type, visible }) => type === 'password' && visible).map(({ ref }) => ref));
      return near ? [[id, near] as const] : [];
    });
    port.postMessage({ path: location.pathname, snapshot, around });
  }

  all.onclick = () => {
    hidden = !hidden;
    layer.style.display = hidden ? 'none' : '';
    if (hidden) more.hidden = true;
  };
  const timer = window.setInterval(() => {
    // After the extension reloads, this copy can no longer talk to it.
    if (browser.runtime?.id) return look();
    window.clearInterval(timer);
    host.remove();
  }, LOOK_MS);
  for (const type of ['scroll', 'resize']) window.addEventListener(type, () => requestAnimationFrame(place), { capture: true, passive: true });
  look();
}
