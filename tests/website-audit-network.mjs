// Oba testy używają lokalnej strony. Odpowiedzi formularza ustala test na stronie.
const local = 'http://127.0.0.1:4173';

export async function isolateFormAudit(browser, options) {
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === local) return route.continue();
    if (url.protocol === 'https:' && url.pathname === '/functions/v1/client-drafts-public') {
      const headers = {
        'access-control-allow-origin': local,
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type',
      };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (request.method() === 'POST' && request.postDataJSON()?.action === 'draft_availability') {
        return route.fulfill({ status: 200, headers, json: { ok: true, draftSupported: false } });
      }
    }
    return route.abort('blockedbyclient');
  });
  return context;
}
