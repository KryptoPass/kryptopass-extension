// Runs the built extension in Chromium, one new profile per case, with a host
// that only takes notes. Usage: node tests/browser/run.mjs [part of a name]
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from 'playwright-core';
import { cases, EMAIL, PASSWORD, Person } from './cases.mjs';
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
      args: ['--headless=new', `--disable-extensions-except=${built}`, `--load-extension=${built}`],
    });
    context.setDefaultTimeout(8000);
    if (!context.serviceWorkers().length) await context.waitForEvent('serviceworker');
    const world = { context, extension, person: async () => new Person(await context.newPage(), sites) };
    await act(new Person(context.pages()[0], sites), world);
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
const sites = await serve();
const queue = cases.filter(([name]) => name.includes(process.argv[2] ?? ''));
const total = queue.length;
let failed = 0;
async function work() {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, expected, act] = next;
    let problem;
    try {
      const got = await attempt(act, sites);
      if (!isDeepStrictEqual(got, expected)) {
        problem = `offered ${JSON.stringify(got)}, not ${JSON.stringify(expected)}`;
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
process.exit(failed || !total ? 1 : 0);
