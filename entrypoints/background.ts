import { logger } from '@kryptopass/log';
import { reasonOf } from '../lib/background/fault';
import { startLog } from '../lib/background/log';
import { arrived, begin, forget, forgetNew, navigating, resume, spoke } from '../lib/background/login';
import { HostUnavailable } from '../lib/background/host';
import { listen } from '../lib/background/page';
import { warm } from '../lib/background/zap';
import { NEAR } from '../lib/page/announce';
import { showOpinions } from '../lib/background/view';
import { progress, saving, tabClosed } from '../lib/background/save';

const MENU = 'fill';
const LOG_MENU = 'log';
const log = logger('fill');

async function showStatus(problem?: string): Promise<void> {
  const commands = await browser.commands.getAll();
  const shortcut = commands.find(({ name }) => name === 'fill')?.shortcut;
  const title = shortcut
    ? browser.i18n.getMessage('fillShortcut', shortcut)
    : browser.i18n.getMessage('fillNoShortcut');
  await browser.action.setBadgeText({ text: problem ? '!' : '' });
  await browser.action.setTitle({ title: problem ?? title });
}

function report(error: unknown) {
  log.error('failed', { reason: reasonOf(error) });
  return showStatus(browser.i18n.getMessage(error instanceof HostUnavailable ? 'hostMissing' : 'pageChanged'));
}

function gesture(tab: Browser.tabs.Tab | undefined): void {
  if (tab?.id !== undefined) void begin(tab.id).then(() => showStatus(), report);
}

export default defineBackground(() => {
  startLog();
  log.debug('awake');
  if (import.meta.env.MODE === 'view') showOpinions();
  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.create({
      id: MENU,
      title: browser.i18n.getMessage('fill'),
      contexts: ['editable'],
    });
    browser.contextMenus.create({
      id: LOG_MENU,
      title: browser.i18n.getMessage('log'),
      contexts: ['action'],
    });
    void showStatus();
  });
  browser.runtime.onMessage.addListener((raw: unknown, sender) => {
    if (raw === NEAR && sender.id === browser.runtime.id) warm();
  });
  browser.runtime.onStartup.addListener(() => void showStatus());

  browser.action.onClicked.addListener(gesture);
  browser.commands.onCommand.addListener((_command, tab) => gesture(tab));
  browser.contextMenus.onClicked.addListener(({ menuItemId }, tab) => {
    if (menuItemId === LOG_MENU) void browser.tabs.create({ url: browser.runtime.getURL('/log.html') });
    else gesture(tab);
  });

  const scheduled = new Map<number, ReturnType<typeof setTimeout>>();
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status === 'loading') void navigating(tabId);
    if (change.status === 'complete') {
      progress(tabId);
      void navigating(tabId).then(() => resume(tabId)).then(() => arrived(tabId)).catch(report);
    }
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    tabClosed(tabId);
    clearTimeout(scheduled.get(tabId));
    scheduled.delete(tabId);
    // Session storage can already be unavailable during browser shutdown.
    void forget(tabId).catch(() => {});
    void forgetNew(tabId).catch(() => {});
  });
  listen((address, origin, step) => {
    const { tabId } = address;
    if (scheduled.has(tabId)) return;
    scheduled.set(tabId, setTimeout(() => {
      void resume(tabId, { ...address, origin, step }).catch(report).finally(() => scheduled.delete(tabId));
    }, 100));
  }, (tabId, ours) => void spoke(tabId, ours).catch(report), saving);
});
