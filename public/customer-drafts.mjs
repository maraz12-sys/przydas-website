const MAX_DRAFT_BYTES = 24 * 1024;
const RESUME_KEY = /^[a-f0-9]{32}$/;
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function validDraft(value) {
  return value && Number.isSafeInteger(value.revision) && value.revision > 0
    && value.data && typeof value.data === 'object' && !Array.isArray(value.data)
    && typeof value.updatedAt === 'string';
}

function format(value) {
  if (value === true) return 'Tak';
  if (value === false) return 'Nie';
  if (Array.isArray(value)) return value.join(', ') || 'Brak wpisu';
  return value === undefined || value === null || value === '' ? 'Brak wpisu' : String(value);
}

export function mountCustomerDraft(host, {kind, token, send, read, apply, fields, submit, hasEdited = () => false, onSubmitted}) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const make = (tag, text, className) => {
    const node = doc.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const button = (text, action) => {
    const node = make('button', text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  };
  const tell = (message, focus = false) => {
    status.textContent = message;
    if (focus) status.focus();
  };

  let key = '';
  let revision = 0;
  let pending = null;
  let busy = false;
  let blocked = false;
  let disposed = false;
  let submitting = false;
  const initial = read();
  const matches = (a, b) => fields.every(([name]) => equal(a[name], b[name]));
  const form = host.closest('form');
  const panel = make('section', '', 'customer-draft');
  panel.setAttribute('aria-label', 'Szkic');
  const controls = make('div', '', 'draft-actions');
  const consentLabel = make('label', '', 'draft-consent');
  const consent = make('input');
  consent.type = 'checkbox';
  consent.autocomplete = 'off';
  consent.addEventListener('change', sync);
  consentLabel.append(consent, make('span', 'Chcę zapisać treść szkicu na serwerze Przydasia na okres do 7 dni od ostatniego zapisu.'));
  const save = button('Zapisz szkic', () => void store());
  const open = button('Wznów wypełnianie', () => {
    editor.hidden = false;
    open.setAttribute('aria-expanded', 'true');
    input.focus();
  });
  open.setAttribute('aria-expanded', 'false');
  controls.append(save, open);
  const status = make('p', '', 'draft-status');
  status.setAttribute('role', 'status');
  status.tabIndex = -1;

  const codeBox = make('div', '', 'draft-code');
  codeBox.hidden = true;
  const codeLabel = make('label', 'Twój kod wznowienia');
  const code = make('input');
  code.type = 'text';
  code.readOnly = true;
  code.autocomplete = 'off';
  code.spellcheck = false;
  code.addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
  codeLabel.append(code);
  const copy = button('Skopiuj kod', async () => {
    const visibleKey = code.value;
    try {
      await win.navigator.clipboard.writeText(visibleKey);
      if (!disposed && code.value === visibleKey) tell('Skopiowano kod wznowienia.');
    } catch {
      if (!disposed && code.value === visibleKey) {
        code.select();
        tell('Kod jest zaznaczony. Skopiuj go ręcznie.');
      }
    }
  });
  codeBox.append(codeLabel, copy, make('p', 'Zachowaj kod prywatnie. Do otwarcia szkicu na innym urządzeniu potrzebujesz kodu i linku z wiadomości.'));

  const editor = make('div', '', 'draft-resume');
  editor.hidden = true;
  const label = make('label', 'Kod wznowienia');
  const input = make('input');
  input.type = 'password';
  input.autocomplete = 'off';
  input.spellcheck = false;
  label.append(input);
  const load = button('Otwórz szkic', () => void resume());
  const closeEditor = () => {
    editor.hidden = true;
    input.value = '';
    open.setAttribute('aria-expanded', 'false');
  };
  const cancel = button('Anuluj', () => {
    closeEditor();
    open.focus();
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!load.disabled) void resume();
    }
  });
  editor.append(label, load, cancel);

  const conflict = make('section', '', 'draft-conflict');
  conflict.hidden = true;
  const title = make('h3', 'Porównaj wersje szkicu');
  title.tabIndex = -1;
  const different = make('div', '', 'draft-differences');
  const keep = button('Zapisz moją wersję', () => {
    if (pending) void store(pending);
  });
  const restore = button('Wczytaj zapisany szkic', () => {
    if (pending) accept(pending);
  });
  const compareActions = make('div', '', 'draft-actions');
  compareActions.append(keep, restore);
  conflict.append(title, make('p', 'Wybierz, które dane chcesz zachować. Poniżej są tylko różniące się pola.'), different, compareActions);
  const storageNotice = make('p', 'Szkic zapisuje się po kliknięciu „Zapisz szkic”. Zachowaj kod wznowienia u siebie.', 'draft-notice');
  panel.append(storageNotice, consentLabel, controls, status, codeBox, editor, conflict);
  host.append(panel);

  const buttons = [save, open, load, cancel, keep, restore];
  function sync() {
    for (const control of buttons) control.disabled = busy || blocked || submitting;
    copy.disabled = !code.value || (!blocked && (busy || submitting));
    input.disabled = busy || blocked || submitting;
    consent.disabled = busy || blocked || submitting;
    save.disabled ||= !consent.checked || Boolean(pending);
    keep.disabled ||= !consent.checked;
    open.disabled ||= Boolean(pending);
    panel.toggleAttribute('aria-busy', busy);
  }

  function showKey(value) {
    code.value = value;
    codeBox.hidden = !value;
  }

  function compare() {
    if (!pending) return;
    const local = read();
    const remote = pending.server.data;
    const rows = [];
    for (const [name, label, describe] of fields) {
      if (equal(local[name], remote[name])) continue;
      const row = make('div', '', 'draft-difference');
      row.append(make('strong', label));
      for (const [heading, value] of [['W tej karcie', local[name]], ['Zapisany szkic', remote[name]]]) {
        const cell = make('div');
        cell.append(make('small', heading), make('p', typeof describe==='function' ? describe(value) : format(value)));
        row.append(cell);
      }
      rows.push(row);
    }
    different.replaceChildren(...(rows.length ? rows : [make('p', 'Wartości w obu wersjach są takie same.')]));
  }

  function present(server, resumeKey, fromSave) {
    pending = {server, key: resumeKey};
    closeEditor();
    conflict.hidden = false;
    compareActions.before(consentLabel);
    compare();
    tell(fromSave ? 'Zapisany szkic zmienił się od ostatniego zapisu.' : 'W tej karcie są już wpisane dane.');
    title.focus();
  }

  function finish(version, resumeKey) {
    key = resumeKey;
    revision = version;
    pending = null;
    consent.checked = false;
    controls.before(consentLabel);
    conflict.hidden = true;
    different.replaceChildren();
    closeEditor();
    showKey(key);
    sync();
  }

  function accept({server, key: resumeKey}) {
    apply(server.data);
    finish(server.revision, resumeKey);
    tell('Wczytano zapisany szkic. Możesz kontynuować wypełnianie.', true);
  }

  function suspend() {
    if (disposed) return;
    blocked = true;
    pending = null;
    consent.checked = false;
    controls.before(consentLabel);
    conflict.hidden = true;
    different.replaceChildren();
    closeEditor();
    sync();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    key = '';
    pending = null;
    code.value = '';
    input.value = '';
    different.replaceChildren();
    form.removeEventListener('input', compare);
    form.removeEventListener('change', compare);
    panel.remove();
  }

  async function request(action, resumeKey, changes) {
    const response = await send({action, kind, token, resumeKey, ...changes});
    const data = await response.json();
    if (response.ok && data?.ok === true && (data.draft === null || validDraft(data.draft))) return {draft: data.draft};
    if (response.status === 409 && data?.ok === false && data.code === 'draft_conflict' && validDraft(data.draft)) return {conflict: data.draft};
    if (response.status === 409 && data?.ok === false && data.code === 'draft_submitted') return {submitted: true};
    if (response.status === 410) return {expired: true};
    if (response.status === 403 && data?.ok === false && data.code === 'draft_unavailable') return {unavailable: true};
    if (response.status === 413) return {tooLarge: true};
    throw new Error('Public draft request failed');
  }

  function stop(result) {
    if (result.submitted) {
      dispose();
      onSubmitted();
      return true;
    }
    if (result.expired) {
      suspend();
      submit.disabled = true;
      tell('Link wygasł. Wpisane dane są w tej karcie. Poproś organizatora o nowy link.', true);
      return true;
    }
    return false;
  }

  async function store(candidate) {
    if (busy || blocked || submitting || disposed || !consent.checked) return;
    const draft = read();
    if (new TextEncoder().encode(JSON.stringify(draft)).length > MAX_DRAFT_BYTES) {
      tell('Szkic jest za duży. Skróć dłuższe wpisy i zapisz ponownie.', true);
      return;
    }
    if (!candidate && !key) {
      const entropy = win.crypto.getRandomValues(new Uint8Array(16));
      key = Array.from(entropy, value => value.toString(16).padStart(2, '0')).join('');
      showKey(key);
    }
    const resumeKey = candidate?.key || key;
    const expected = candidate?.server.revision ?? revision;
    consent.checked = false;
    busy = true;
    sync();
    tell('Zapisywanie szkicu…');
    try {
      const result = await request('draft_save', resumeKey, {revision: expected, draft, consent: true});
      if (disposed || stop(result)) return;
      if (result.conflict && result.conflict.revision !== expected) present(result.conflict, resumeKey, true);
      else if (result.draft) {
        finish(result.draft.revision, resumeKey);
        tell(matches(draft, read()) ? 'Szkic zapisano.' : 'Szkic zapisano. Nowsze zmiany są nadal w tej karcie.', true);
      } else if (result.unavailable) tell('Nie udało się zapisać szkicu dla tego linku i kodu. Wpisane dane są w tej karcie.', true);
      else if (result.tooLarge) tell('Szkic jest za duży. Skróć dłuższe wpisy i zapisz ponownie.', true);
      else throw new Error('Unexpected public draft save result');
    } catch {
      if (!disposed) tell('Nie mamy potwierdzenia zapisu szkicu. Zachowaj kod i spróbuj ponownie.', true);
    } finally {
      busy = false;
      if (!disposed) sync();
    }
  }

  async function resume() {
    if (busy || blocked || submitting || disposed) return;
    const entered = input.value.trim().toLowerCase();
    if (!RESUME_KEY.test(entered)) {
      tell('Wpisz pełny, 32-znakowy kod wznowienia.');
      input.focus();
      return;
    }
    busy = true;
    sync();
    tell('Otwieranie szkicu…');
    try {
      const result = await request('draft_read', entered);
      if (disposed || stop(result)) return;
      if (!result.draft) {
        tell('Nie można otworzyć szkicu. Sprawdź link i kod wznowienia.', true);
      } else {
        const local = read();
        if ((hasEdited() || !matches(local, initial)) && !matches(local, result.draft.data)) present(result.draft, entered, false);
        else accept({server: result.draft, key: entered});
      }
    } catch {
      if (!disposed) tell('Nie udało się pobrać szkicu. Sprawdź połączenie i spróbuj ponownie.', true);
    } finally {
      busy = false;
      if (!disposed) sync();
    }
  }

  form.addEventListener('input', compare);
  form.addEventListener('change', compare);
  sync();
  return {
    get busy() { return busy; },
    setSubmitting(value) { submitting = value; if (!disposed) sync(); },
    suspend,
    dispose,
  };
}
