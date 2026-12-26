// A sign-in by steps, in React. `modo`:
//   desmonta  each step has fields of its own, and the address changes
//   reutiliza the same <input> becomes the field of the next step
//   suelto    like the first, without a <form>
//   completo  user and password together; the user's <input> becomes the code
// `mal` rejects the first password; `espera` is what each step takes, in ms;
// `directo` asks for no code.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

const query = new URLSearchParams(location.search);
const mode = query.get('modo') ?? 'desmonta';
const delay = Number(query.get('espera') ?? 400);
const steps = query.has('directo') ? ['user', 'password', 'inside'] : ['user', 'password', 'code', 'inside'];
const asks = {
  user: { label: 'Correo o usuario', name: 'username', type: 'text', autoComplete: 'username', button: 'Siguiente' },
  password: { label: 'Contraseña', name: 'password', type: 'password', autoComplete: 'current-password', button: 'Entrar' },
  code: { label: 'Código de verificación', name: 'code', type: 'text', autoComplete: 'one-time-code', button: 'Verificar' },
};

function Field({ step, value, change }) {
  const { label, button, ...input } = asks[step];
  return <label>{label}<input {...input} value={value} onChange={(event) => change(event.target.value)} /></label>;
}

function Steps() {
  const [step, go] = useState('user');
  const [value, change] = useState('');
  const [busy, wait] = useState(false);
  const [rejects, reject] = useState(query.has('mal'));
  const keeps = mode === 'reutiliza';
  function next(event) {
    event.preventDefault();
    wait(true);
    setTimeout(() => {
      wait(false);
      change('');
      if (step === 'password' && rejects) return reject(false);
      const to = steps[steps.indexOf(step) + 1];
      if (!keeps) history.pushState({}, '', `/react/${to}${location.search}`);
      go(to);
    }, delay);
  }
  if (step === 'inside') return <h1>Dentro</h1>;
  if (busy && !keeps) return <p>Cargando…</p>;
  const field = <Field key={keeps ? 'same' : step} step={step} value={value} change={change} />;
  const { button } = asks[step];
  return <><h1>Iniciar sesión</h1>{mode === 'suelto'
    ? <><div>{field}</div><button type="button" onClick={next}>{button}</button></>
    : <form onSubmit={next}>{field}<button>{button}</button></form>}</>;
}

function Together() {
  const [code, ask] = useState(false);
  const [first, changeFirst] = useState('');
  const [password, changePassword] = useState('');
  function next(event) {
    event.preventDefault();
    setTimeout(() => { changeFirst(''); ask(true); }, delay);
  }
  return <><h1>Iniciar sesión</h1><form onSubmit={next}>
    <Field step={code ? 'code' : 'user'} value={first} change={changeFirst} />
    {!code && <Field step="password" value={password} change={changePassword} />}
    <button>{code ? 'Verificar' : 'Entrar'}</button>
  </form></>;
}

createRoot(document.querySelector('main')).render(mode === 'completo' ? <Together /> : <Steps />);
