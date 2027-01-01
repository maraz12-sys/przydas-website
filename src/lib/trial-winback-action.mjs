const messages = {
  invalid: 'Link jest nieprawidłowy lub wygasł. Otwórz najnowszą wiadomość od Przydasia. Jeśli to już najnowsza wiadomość, wybierz „Kontakt z Przydasiem”.',
  retry: 'Nie udało się teraz połączyć z Przydasiem. Spróbuj ponownie za chwilę.',
  activated: 'Dodatkowe 30 dni dostępu do Przydasia jest już aktywne.',
  already_active: 'Dodatkowy dostęp do Przydasia jest już aktywny.',
  unsubscribed: 'Zgodę na marketing e-mailowy wycofano.',
};

const validStatuses = {
  activate: ['activated', 'already_active'],
  unsubscribe: ['unsubscribed'],
};

const endDateFormatter = new Intl.DateTimeFormat('pl-PL', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Warsaw',
});

const january = {
 title: 'Włącz pakiet BIZNES za 0 zł',
 description: 'Potwierdź do końca 15 stycznia 2027 r. Z Przydasia możesz korzystać bezpłatnie do końca 31 stycznia. Nie potrzebujesz karty.',
 button: 'Włącz pakiet BIZNES',
 success: 'Pakiet BIZNES jest aktywny. Możesz z niego korzystać do 31 stycznia 2027 r. włącznie.',
 expired: 'Promocja zakończyła się 15 stycznia 2027 r. Jeśli pakiet jest już aktywny, zaloguj się do Przydasia.'
};

// This read-only proof is tied to the activation link, but cannot activate a
// subscription. Only a deliberate click submits the actual signed token.
async function inspectOffer(token, endpoint, request) {
  const id = token.split('.')[0];
  const bytes = new TextEncoder().encode('przydas:offer-view:v1:' + token);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const proof = id + '.' + Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
  const response = await request(endpoint, {
    method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
    referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000),
    headers: { 'X-Przydas-Offer': proof }
  });
  if (response.status === 400) return 'invalid';
  if (!response.ok) throw new Error('Offer view unavailable');
  const body = await response.json();
  if (body?.ok !== true || !['standard','january','january_expired','january_active'].includes(body.status)) {
    throw new Error('Unknown offer');
  }
  return body.status;
}

export function mountTrialWinbackAction(root, pageLocation, request) {
  const button = root.querySelector('[data-winback-submit]');
  const status = root.querySelector('[data-winback-status]');
  const appLink = root.querySelector('[data-winback-app]');
  const { action, endpoint } = root.dataset;

  function showStatus(kind, text) {
    status.dataset.kind = kind;
    status.textContent = text;
  }

  const tokens = new URLSearchParams(pageLocation.hash.slice(1)).getAll('t');
  const token = tokens.length === 1 ? tokens[0] : '';
  if (!/^[A-Za-z0-9._~-]{16,512}$/.test(token)) {
    button.hidden = true;
    showStatus('error', messages.invalid);
    return;
  }

  const inspect = action === 'activate' && root.hasAttribute('data-offer-lookup');
  const title = root.querySelector('h1');
  const description = root.querySelector('.description');
  const standardButton = button.textContent;
  const standardTitle = title?.textContent;
  const standardDescription = description?.textContent;
  let presented = 'standard';
  let checking = false;

  function januaryResult(active) {
    title.hidden = false;
    title.textContent = active ? 'Pakiet BIZNES już działa' : 'Styczniowa promocja';
    root.ownerDocument.title = title.textContent + ' | Przydaś';
    description.hidden = button.hidden = button.disabled = true;
    showStatus(active ? 'success' : 'error', active ? january.success : january.expired);
    appLink.hidden = false;
  }

  async function loadOffer(refresh = false) {
    if (checking) return;
    checking = true;
    button.disabled = true;
    button.hidden = true;
    showStatus('pending', 'Sprawdzamy link…');
    try {
      const current = await inspectOffer(token, endpoint, request);
      if (current === 'invalid' || (refresh && current === presented)) {
        showStatus('error', messages.invalid);
        return;
      }
      presented = current;
      if (current === 'january_expired' || current === 'january_active') {
        januaryResult(current === 'january_active');
        return;
      }
      if (current === 'january') {
        title.textContent = january.title;
        description.textContent = january.description;
        button.textContent = january.button;
      } else {
        title.textContent = standardTitle;
        description.textContent = standardDescription;
        button.textContent = standardButton;
      }
      title.hidden = description.hidden = button.hidden = button.disabled = false;
      root.ownerDocument.title = title.textContent + ' | Przydaś';
      status.textContent = '';
      delete status.dataset.kind;
    } catch {
      presented = 'retry';
      button.textContent = 'Spróbuj ponownie';
      button.disabled = button.hidden = false;
      showStatus('error', messages.retry);
    } finally {
      checking = false;
    }
  }
  if (inspect) {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.[0-9a-f]{64}$/.test(token)) {
      button.disabled = button.hidden = true;
      showStatus('error', messages.invalid);
      return;
    }
    void loadOffer();
  } else {
    button.disabled = false;
  }
  button.addEventListener('click', async () => {
    if (button.disabled || button.hidden || checking) return;
    if (presented === 'retry') return loadOffer();
    button.disabled = true;
    showStatus('pending', 'Sprawdzamy link…');

    try {
      const response = await request(endpoint, {
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: presented === 'january' ? 'activate_january' : action, token }),
      });

      if (response.status === 429 || response.status >= 500) {
        throw new Error('Temporarily unavailable');
      }

      const result = response.ok ? await response.json() : null;
      if (result?.ok !== true || !validStatuses[action].includes(result.status)) {
        if (inspect && response.status === 400) return loadOffer(true);
        button.hidden = true;
        showStatus('error', messages.invalid);
        status.focus();
        return;
      }

      if (presented === 'january') {
        if (Date.parse(result.ends_at) !== Date.UTC(2027, 0, 31, 23)) throw new Error('Offer changed');
        januaryResult(true);
        status.focus();
        return;
      }
      let text = messages[result.status];
      if (action === 'activate') {
        const endsAt = typeof result.ends_at === 'string' ? Date.parse(result.ends_at) : NaN;
        if (Number.isFinite(endsAt)) {
          text += ' Dostęp jest ważny do ' + endDateFormatter.format(endsAt) + '.';
        }
        appLink.hidden = false;
      }

      button.hidden = true;
      showStatus('success', text);
      status.focus();
    } catch {
      showStatus('error', messages.retry);
      button.disabled = false;
    }
  });
}
