import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isolateFormAudit } from './website-audit-network.mjs';
import { connectCustomerDraft } from '../public/customer-draft-transport.mjs';

async function setup() {
  let handler;
  const context = { route: async (matcher, fn) => { assert.equal(matcher, '**/*'); handler = fn; } };
  const browser = { newContext: async options => {
    assert.deepEqual(options, { locale: 'pl-PL', serviceWorkers: 'block' });
    return context;
  } };
  assert.equal(await isolateFormAudit(browser, { locale: 'pl-PL' }), context);
  return (url, method = 'GET', body = null) => handler({
    request: () => ({ url: () => url, method: () => method, postDataJSON: () => body }),
    abort: reason => ({ blocked: reason }),
    continue: () => 'local',
    fulfill: result => result,
  });
}

test('tylko lokalna strona może skorzystać z sieci w teście formularza', async () => {
  const route = await setup();
  assert.equal(await route('http://127.0.0.1:4173/formularz/'), 'local');
  for (const url of ['http://127.0.0.1:4000/', 'https://example.invalid/', 'http://127.0.0.1.example.invalid/', 'https://example.invalid/functions/v1/client-drafts-public']) {
    assert.deepEqual(await route(url, 'POST', { action: 'save' }), { blocked: 'blockedbyclient' });
  }
});

test('pytanie o dostępność szkicu kończy się lokalną odpowiedzią', async () => {
  const route = await setup();
  const url = 'https://example.invalid/functions/v1/client-drafts-public';
  assert.equal((await route(url, 'OPTIONS')).status, 204);
  const mock = await route(url, 'POST', { action: 'draft_availability' });
  assert.equal(mock.status, 200);
  assert.deepEqual(mock.json, { ok: true, draftSupported: false });
  let calls = 0;
  let status;
  const result = await connectCustomerDraft({ kind: 'form', token: 'demo' }, async (target, options) => {
    calls++;
    const response = await route(target, options.method, JSON.parse(options.body));
    status = response.status;
    return Response.json(response.json, { status });
  });
  assert.equal(calls, 1);
  assert.equal(status, 200);
  assert.equal(result, null);
});

for (const name of ['payment-audit', 'visual-audit']) test(name + ' izoluje kontekst przed otwarciem formularza', () => {
  const text = readFileSync(new URL('../.github/workflows/' + name + '.yml', import.meta.url), 'utf8');
  assert.match(text, /import \{ isolateFormAudit \} from '\.\/tests\/website-audit-network\.mjs'/);
  assert.doesNotMatch(text, /browser\.newContext\(/);
  const idx = text.indexOf('await isolateFormAudit(browser,');
  assert.ok(idx > 0 && idx < text.indexOf('context.newPage('));
  assert.ok(text.indexOf('await page.route(') < text.indexOf('await page.goto('));
  assert.ok(text.includes('**/functions/v1/formularz-rezerwacyjny-publiczny'));
});
