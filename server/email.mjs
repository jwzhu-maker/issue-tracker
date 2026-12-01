// Resolves to 'sent', 'rejected' when the provider permanently refuses this message
// (for example an undeliverable recipient address), or 'failed' when a retry may succeed.
export async function deliverTrackerEmail(env, message, idempotencyKey) {
  const headers = {Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'};
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const body = JSON.stringify({from:env.WORKSPACE_EMAIL_FROM,...message});
  // A confirmation follows a committed signup. Retry a transient failure once with the same key.
  const attempts = idempotencyKey ? 2 : 1;
  for (let attempt=0; attempt<attempts; attempt++) {
    try {
      const response = await fetch('https://api.resend.com/emails',{method:'POST',headers,body,signal:AbortSignal.timeout(5000)});
      if (response.ok) return 'sent';
      if (response.status === 422) return 'rejected';
      if (response.status < 500 && response.status !== 429) return 'failed';
    } catch { /* The provider may have accepted the request before the connection failed. */ }
  }
  return 'failed';
}

export async function sendTrackerEmail(env, message, idempotencyKey) {
  return await deliverTrackerEmail(env, message, idempotencyKey) === 'sent';
}
