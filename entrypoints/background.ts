import { answer, begin, forget, resume } from '../lib/background/login';
import type { Offer } from '../lib/protocol';

const MENU = 'fill';

async function showStatus(problem?: string): Promise<void> {
  const commands = await browser.commands.getAll();
  const shortcut = commands.find(({ name }) => name === 'fill')?.shortcut;
  const title = shortcut
    ? browser.i18n.getMessage('fillShortcut', shortcut)
    : browser.i18n.getMessage('fillNoShortcut');
  await browser.action.setBadgeText({ text: problem ? '!' : '' });
  await browser.action.setTitle({ title: problem ?? title });
}

function gesture(tab: Browser.tabs.Tab | undefined): void {
  if (tab?.id === undefined) return;
  begin(tab.id).then(
    () => showStatus(),
    (error: unknown) => {
      console.error('fill failed', error);
      return showStatus(browser.i18n.getMessage('hostMissing'));
    },
  );
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.create({
      id: MENU,
      title: browser.i18n.getMessage('fill'),
      contexts: ['editable'],
    });
    void showStatus();
  });
  browser.runtime.onStartup.addListener(() => void showStatus());

  browser.action.onClicked.addListener(gesture);
  browser.commands.onCommand.addListener((_command, tab) => gesture(tab));
  browser.contextMenus.onClicked.addListener((_info, tab) => gesture(tab));

  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status === 'complete') void resume(tabId);
  });
  browser.tabs.onRemoved.addListener((tabId) => void forget(tabId));

  browser.runtime.onMessage.addListener((message: Offer, sender, respond) => {
    const tabId = sender.tab?.id;
    if (message.type !== 'offer' || tabId === undefined || !sender.origin) return;
    if (sender.frameId !== 0) return;
    answer(tabId, sender.origin, message.hints).then(respond, () => respond({}));
    return true;
  });
});
