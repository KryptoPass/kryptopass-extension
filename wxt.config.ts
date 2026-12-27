import { defineConfig } from 'wxt';

// The engine is a file of its own (see packages/zap/src/engine.ts). Without this,
// Vite also copies it twice inside the script, as text.
const engineApart = {
  name: 'engine-apart',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!id.includes('onnxruntime-web')) return;
    return code.replaceAll(/new URL\("ort-wasm-simd-threaded\.wasm",\s*import\.meta\.url\)/g,
      'new URL("/zap/ort.wasm",location.origin)');
  },
};

export default defineConfig({
  vite: () => ({ plugins: [engineApart], worker: { format: 'es' as const, plugins: () => [engineApart] } }),
  // `pnpm build:view` draws what the model sees over every page. It takes the
  // place of the normal build, which never contains that script.
  outDirTemplate: '{{browser}}-mv{{manifestVersion}}',
  hooks: {
    'entrypoints:found': (wxt, found) => {
      if (wxt.config.mode === 'view') return;
      found.splice(0, found.length, ...found.filter(({ name }) => name !== 'view'));
    },
  },
  webExt: { disabled: true },
  manifest: {
    name: '__MSG_name__',
    description: '__MSG_description__',
    default_locale: 'en',
    // Public key only: it fixes the id, which is the one the native host accepts.
    // `tools/sign-extension.sh` signs with the private one.
    // Id: kdfmfcgdjajalkodhdolglbckmonopai
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqJbapAdeNtBgyk5TroX5gLckmJdO5URV0FF28NLQVoFxaW5Gy7BwRjBqVmLcXf3pbirz3BDkkFqHfeLOJTxpI6mYwXs+ylNqAMUoGVdMJxm9DVrp8s1yUbOSYL+Ygru99yLBhHFUUUf0mzhQ7+XSaH1WUmfpnYhDFjbppauDl8frdozgLbOpa7xQ5D7ybFRDCFJ6sikfZSTc3TK8sSqA5yiWGfuY3uQ5YNnqJGgDQAWsoqQD1GZKdqiPlGiB8nLcIfZylFozq6OLZJ4AuiH/u0ix4TSPD4o4Gs8lBptSyx9hh6oCxn0zYcRfbCRgZDLsjnQSwOwq53IgrLhnzPXRXQIDAQAB',
    // `runtime.getContexts`, to find the page of the model.
    minimum_chrome_version: '116',
    // The save listener declares its matches separately. Filling uses activeTab.
    permissions: ['activeTab', 'contextMenus', 'nativeMessaging', 'offscreen', 'scripting', 'storage'],
    // The form model runs on WebAssembly, inside the extension.
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
    action: { default_title: '__MSG_fill__' },
    commands: {
      fill: { suggested_key: { default: 'Alt+K' }, description: '__MSG_fill__' },
    },
  },
});
