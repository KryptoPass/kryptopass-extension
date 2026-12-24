import { defineConfig } from 'wxt';

// The engine is a file of its own (see lib/background/model.ts). Without this,
// Vite also copies it twice inside the script, as text.
const engineApart = {
  name: 'engine-apart',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!id.includes('onnxruntime-web')) return;
    return code.replaceAll(/new URL\("ort-wasm-simd-threaded\.wasm",\s*import\.meta\.url\)/g,
      'new URL("/model/ort.wasm",location.origin)');
  },
};

export default defineConfig({
  vite: () => ({ plugins: [engineApart] }),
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
    // Public key only: it fixes the extension id that the native host accepts.
    // Id: gggicpphoadjfahmibceegdcckkadgdh
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArcP6xnF4F8YA50OAyxMpLuDiiUrTcOtIIEcDdV8JzANqVamRKF/qnD5pHLViaYXuzzixsarHYcuEjWBllml+9geV9z5YDdXX0Q9IyOpmmMqqQI4RgAj83Mo6S8n/b+58xenuwzqThqUqXTc4OB8svunn6qpVLI9+yCSrN5baF9VmLvIz87C3WOi4IdxDRBTcIeW2Zd05Ofi+f0t30iBtSpjEhdmv6cSS3XC3vVOUnu4vHknZU0zxxbkZ62bKV+ix1M0wZCgHgpOLKnQIU87gF+L9QR0cjYxCHur7p01DQDC5WBXgaUzZCd1A+3eEDxOiioxADVyXCEmh+gOVuU4FwQIDAQAB',
    // The save listener declares its matches separately. Filling uses activeTab.
    permissions: ['activeTab', 'contextMenus', 'nativeMessaging', 'scripting', 'storage'],
    // The form model runs on WebAssembly, inside the extension.
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
    action: { default_title: '__MSG_fill__' },
    commands: {
      fill: { suggested_key: { default: 'Alt+K' }, description: '__MSG_fill__' },
    },
  },
});
