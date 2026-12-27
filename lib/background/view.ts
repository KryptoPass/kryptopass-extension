import { browser } from 'wxt/browser';
import { resolve, understand, type Decision, type Opinion, type Reading } from '@kryptopass/decision';
import { classify, type Verdict } from '@kryptopass/heuristics';
import { readPageMessage } from '@kryptopass/page-messages';
import { explain } from '@kryptopass/zap/format';
import { read } from './model';

/** Only for the `view` build: what the model and the rules say of each form, and what both would do. */
export type Seen = Readonly<{ id: number; opinion: Opinion; verdict: Verdict; decision: Decision; reading: Reading; text: readonly string[] }>;
export type Answer = Readonly<{ capture: number; ms: number; incomplete: boolean; forms: readonly Seen[]; error?: string }>;

const size = (text: string) => new TextEncoder().encode(text).length;

export function showOpinions(): void {
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== 'view' || port.sender?.id !== browser.runtime.id) return;
    port.onMessage.addListener(async (raw: { path?: unknown; snapshot?: unknown }) => {
      const path = typeof raw?.path === 'string' ? raw.path.slice(0, 200) : '';
      const result = readPageMessage(raw?.snapshot, size);
      if (!result.ok || result.message.type !== 'snapshot') return;
      const { capture, input } = result.message;
      const started = performance.now();
      const forms: Seen[] = [];
      let error: string | undefined;
      try {
        for (const group of input.groups) {
          if (!group.fields.some(({ visible }) => visible)) continue;
          const verdict = classify({ groups: [group], incomplete: input.incomplete }, true);
          const opinion = await read(group, path);
          forms.push({ id: group.id, opinion, verdict, decision: resolve(group, verdict, opinion),
            reading: understand(group, verdict, opinion), text: explain(group, path) });
        }
      } catch (problem) {
        error = problem instanceof Error ? problem.message : 'unknown';
      }
      const answer: Answer = { capture, ms: Math.round(performance.now() - started), incomplete: input.incomplete, forms, error };
      try { port.postMessage(answer); } catch { /* the page is gone */ }
    });
  });
}
