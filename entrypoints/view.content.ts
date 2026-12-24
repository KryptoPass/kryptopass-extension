import { view } from '../lib/page/view';

// Only in the `view` build (see wxt.config.ts).
export default defineContentScript({
  matches: ['https://*/*', 'http://localhost/*', 'http://*.localhost/*'],
  allFrames: false,
  runAt: 'document_idle',
  main: view,
});
