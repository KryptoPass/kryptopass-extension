// Runs the built extension in Chromium, one new profile per case, with a host
// that takes notes and gives an invented account. Usage: node tests/browser/run.mjs [part of a name]
import { access, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from 'playwright-core';
import { cases as saves, EMAIL, idle, PASSWORD, Person, sleep } from './cases.mjs';
import { fills } from './fills.mjs';
import { passwords } from './passwords.mjs';
import { serve } from './server.mjs';

const built = process.env.KRYPTOPASS_TEST_EXTENSION ?? join(import.meta.dirname, '../../.output/chrome-mv3');
const executablePath = process.env.KRYPTOPASS_TEST_BROWSER ?? chromium.executablePath();
const extension = 'kdfmfcgdjajalkodhdolglbckmonopai';
const HOST = 'org.kryptopass.fill';
/** Enough to advance, wait for a rejection and offer. */
const SETTLED_MS = 2500;

/** Nothing of the user nor of the site may reach the log. */
async function checkLog(context, secrets) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extension}/log.html`);
  const { log } = await page.evaluate(() => chrome.storage.session.get('log'));
  await page.close();
  if (!log?.length) throw new Error('nothing was noted');
  const text = JSON.stringify(log);
  if (secrets.some((secret) => text.includes(secret))) throw new Error('the log says too much');
}

/** What is still being asked once everything the host was told is applied. */
function standing(log) {
  let asked = null;
  for (const line of log.split('\n').filter(Boolean)) {
    const { type, username, password } = JSON.parse(line);
    if (type === 'offer') asked = { username, password };
    if (type === 'withdraw') asked = null;
  }
  return asked;
}

/** What the host was told, once there are as many as `least`. */
async function told(file, least = 0) {
  for (let left = 100; ; left--) {
    const types = (await readFile(file, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line).type);
    if (types.length >= least || !left) return types;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function notes(context) {
  const { log = [] } = await context.serviceWorkers()[0].evaluate(() => chrome.storage.session.get('log'));
  return log;
}

/** The flow of each form that was read, from the log. */
async function flows(context) {
  return (await notes(context)).filter(({ what }) => what === 'planned').map(({ fields }) => fields.flow);
}

/** The same as a click on the icon, which a page of the browser cannot do. */
async function gesture(context, person) {
  await person.page.bringToFront();
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    chrome.action.onClicked.dispatch(tab);
  });
}

async function attempt(act, sites) {
  const profile = await mkdtemp(join(tmpdir(), 'kryptopass-test-'));
  const log = join(profile, 'host.log');
  let context;
  try {
    await writeFile(log, '');
    await mkdir(join(profile, 'NativeMessagingHosts'));
    await writeFile(join(profile, 'NativeMessagingHosts', `${HOST}.json`), JSON.stringify({
      name: HOST, description: 'KryptoPass', type: 'stdio', path: join(import.meta.dirname, 'host.py'),
      allowed_origins: [`chrome-extension://${extension}/`],
    }));
    context = await chromium.launchPersistentContext(profile, {
      executablePath, headless: false, env: { ...process.env, KRYPTOPASS_TEST_LOG: log },
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--headless=new', `--disable-extensions-except=${copy}`, `--load-extension=${copy}`],
    });
    context.setDefaultTimeout(8000);
    if (!context.serviceWorkers().length) await context.waitForEvent('serviceworker');
    const world = { context, extension, person: async () => new Person(await context.newPage(), sites),
      gesture: (person) => gesture(context, person), asked: (least) => told(log, least),
      flows: () => flows(context),
      requests: async () => (await readFile(log, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line)),
      standing: async () => standing(await readFile(log, 'utf8')),
      noted: async (name) => (await notes(context)).filter(({ what }) => what === name).length,
      gestures: async () => (await readFile(log, 'utf8')).split('\n').filter(Boolean)
        .map((line) => JSON.parse(line).gesture).filter(Boolean), hold: () => writeFile(join(profile, 'hold'), ''),
      noAccounts: () => writeFile(join(profile, 'none'), ''),
      release: () => rm(join(profile, 'hold')), sleep: () => sleep(world) };
    const seen = await act(new Person(context.pages()[0], sites), world);
    if (seen !== undefined) {
      await checkLog(context, [EMAIL, PASSWORD, 'inventada', 'localhost', 'http']);
      return seen;
    }
    await idle(context);
    await new Promise((resolve) => setTimeout(resolve, SETTLED_MS));
    await checkLog(context, [EMAIL, PASSWORD, 'localhost', 'http']);
    return standing(await readFile(log, 'utf8'));
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

await access(join(built, 'manifest.json')).catch(() => {
  throw new Error('Build the extension first: pnpm build');
});
await access(executablePath).catch(() => {
  throw new Error(`No Chromium in ${executablePath}. Set KRYPTOPASS_TEST_BROWSER or run: pnpm exec playwright-core install chromium`);
});
// Only a real gesture lets the extension into the page. This copy may always
// enter the test pages, because no program can make that gesture.
const copy = await mkdtemp(join(tmpdir(), 'kryptopass-extension-'));
await cp(built, copy, { recursive: true });
const manifest = JSON.parse(await readFile(join(copy, 'manifest.json'), 'utf8'));
manifest.host_permissions = [...(manifest.host_permissions ?? []), 'http://localhost/*', 'http://*.localhost/*'];
await writeFile(join(copy, 'manifest.json'), JSON.stringify(manifest));
const sites = await serve();
const queue = [...fills, ...passwords, ...saves].filter(([name]) => name.includes(process.argv[2] ?? ''));
const total = queue.length;
let failed = 0;
async function work() {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, expected, act] = next;
    let problem;
    try {
      const got = await attempt(act, sites);
      if (!isDeepStrictEqual(got, expected)) {
        problem = `got ${JSON.stringify(got)}, not ${JSON.stringify(expected)}`;
      }
    } catch (error) {
      problem = error.message.split('\n').slice(0, 3).join(' ');
    }
    if (problem) failed++;
    console.log(problem ? `✗ ${name}: ${problem}` : `✓ ${name}`);
  }
}
await Promise.all(Array.from({ length: Math.min(6, Math.ceil(availableParallelism() / 2)) }, work));
console.log(`${total - failed} of ${total}`);
await rm(copy, { recursive: true, force: true });
process.exit(failed || !total ? 1 : 0);
