// Checked by `tsc`: what must not compile, and what must.
import { logger } from '../src/index.ts';

declare const typed: string;
declare const role: 'username' | 'password';
const log = logger('fill');

log.info('asked', { tab: 1, fields: [role], reason: role, ms: 1.5, asks: true });
// @ts-expect-error A text of the page or of the user.
log.info('asked', { reason: typed });
// @ts-expect-error A list of texts.
log.info('asked', { fields: [typed] });
// @ts-expect-error A text as the name of the event.
log.info(typed);
// @ts-expect-error Nobody may note a site.
log.info('asked', { origin: 'example' });
