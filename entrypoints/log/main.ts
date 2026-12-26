import { line, type Entry } from '@kryptopass/log';
import { LOG } from '../../lib/background/log';

const lines = document.querySelector<HTMLPreElement>('#lines')!;
const copy = document.querySelector<HTMLButtonElement>('#copy')!;

async function show(): Promise<void> {
  const kept = (await browser.storage.session.get(LOG))[LOG] as Entry[] | undefined;
  lines.textContent = kept?.map(line).join('\n') ?? '';
}

document.title = browser.i18n.getMessage('log');
copy.textContent = browser.i18n.getMessage('copy');
copy.addEventListener('click', () => void navigator.clipboard.writeText(lines.textContent ?? ''));
browser.storage.session.onChanged.addListener((changes) => { if (LOG in changes) void show(); });
void show();
