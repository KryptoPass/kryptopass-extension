import { announceSignIn } from '../lib/page/announce';
import { listenForSubmissions } from '../lib/page/submission';

export default defineContentScript({
  matches: ['https://*/*', 'http://localhost/*'],
  allFrames: false,
  runAt: 'document_start',
  main() {
    if (browser.extension.inIncognitoContext || window !== window.top) return;
    listenForSubmissions();
    announceSignIn();
  },
});
