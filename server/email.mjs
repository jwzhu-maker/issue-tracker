// Project and member names reach subjects and bodies. Drop control, invisible and direction-changing
// characters, so a name cannot break a header or make a message read differently from what it says.
const hidden = /[\p{Cc}\u{2028}\u{2029}\u{200B}\u{2060}\u{FEFF}\u{61C}\u{200E}\u{200F}\u{202A}-\u{202E}\u{2066}-\u{2069}]/gu;
export const emailSubject = text => String(text).replace(hidden, '');
export const emailText = text => String(text).replace(hidden, character => character === '\n' ? character : '');

// Resolves to 'sent', 'rejected' when the provider permanently refuses this message
// (for example an undeliverable recipient address), or 'failed' when a retry may succeed.
export async function deliverTrackerEmail(env, message, idempotencyKey) {
  message = {...message, subject: emailSubject(message.subject), text: emailText(message.text)};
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
