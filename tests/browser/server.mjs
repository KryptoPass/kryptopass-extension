// The pages of `pages/`, a sign-in in React and a few that only make sense here.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { build } from 'vite';

const pages = join(import.meta.dirname, '../../pages');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

const passwordStep = (next, ...shown) => `<!doctype html><html lang="es"><script src="/next.js"></script>
<h1>Iniciar sesión</h1>${shown.map((text) => `<p>${text}</p>`).join('')}
<form method="dialog" data-next="${next}"><label>Contraseña<input name="password" type="password"
autocomplete="current-password"></label><button>Entrar</button></form></html>`;
const own = {
  '/dos-correos.html': passwordStep('codigo.html', 'ana@example.org', 'otro@example.org'),
  '/otro-correo.html': passwordStep('codigo.html', 'otro@example.org'),
  '/mal.html': passwordStep('clave.html'),
};

async function bundle() {
  const { output } = await build({
    configFile: false, logLevel: 'error', root: import.meta.dirname,
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, rollupOptions: { input: join(import.meta.dirname, 'login.jsx') } },
  });
  return output[0].code;
}

/** Two origins with the same content. */
export async function serve() {
  const react = await bundle();
  async function answer(request, response) {
    const path = normalize(new URL(request.url, 'http://localhost').pathname);
    const send = (type, body) => response.setHeader('content-type', type).end(body);
    if (path === '/react.js') return send(types['.js'], react);
    if (path.startsWith('/react/')) {
      return send(types['.html'], '<!doctype html><html lang="es"><main></main><script type="module" src="/react.js"></script></html>');
    }
    if (own[path]) return send(types['.html'], own[path]);
    try {
      send(types[extname(path)] ?? 'application/octet-stream', await readFile(join(pages, path)));
    } catch {
      response.writeHead(404).end();
    }
  }
  const listen = () => new Promise((resolve) => {
    const server = createServer(answer).listen(0, '127.0.0.1', () => resolve(`http://localhost:${server.address().port}/`));
  });
  return Promise.all([listen(), listen()]);
}
