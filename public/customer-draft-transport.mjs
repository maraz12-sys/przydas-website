const api = 'https://jyzajgbgkqlczjpoxxzt.supabase.co/functions/v1/client-drafts-public';

export async function connectCustomerDraft({kind, token, onSubmitted}, request = globalThis.fetch.bind(globalThis)) {
  const post = payload => request(api, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({...payload, kind, token}),
  });
  try {
    const response = await post({action: 'draft_availability'});
    if (!response.ok) {
      // Only a form receipt for this link is conclusive. Unavailability alone is not.
      if (kind === 'form' && response.status === 409 && typeof onSubmitted === 'function') {
        const data = await response.json();
        if (data?.ok === false && data.code === 'draft_submitted') onSubmitted();
      }
      return null;
    }
    const data = await response.json();
    if (data?.ok === true && data.draftSupported === true) return post;
  } catch {
    // Availability must not interrupt the regular public form.
  }
  return null;
}
