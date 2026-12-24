import {hasHiddenCharacters,hiddenCharactersGlobal} from './hidden-characters.mjs';

// The tracker stores one mailbox per account. The provider also accepts address lists
// and display names, which must never be interpreted as part of a member's address.
export function isMailbox(value) {
  return typeof value==='string' && value.length<=254 && !hasHiddenCharacters(value)
    && /^[^\s@,;<>:"\\]+@[^\s@,;<>:"\\]+\.[^\s@,;<>:"\\]+$/.test(value);
}

// Project and member names reach subjects and bodies. Drop control, invisible and direction-changing
// characters, so a name cannot break a header or make a message read differently from what it says.
export const emailSubject = text => String(text).replace(hiddenCharactersGlobal, '');
export const emailText = text => String(text).replace(hiddenCharactersGlobal, character => character === '\n' ? character : '');

// Resolves to 'sent'; 'rejected' when the provider refuses this recipient (HTTP 422, for example an
// undeliverable address); 'failed' when it refuses the request for another reason, such as a
// configuration error; or 'unknown' when no answer arrived or the provider was overloaded (a timeout,
// a network error, HTTP 429 or 5xx), so the message may still have been sent. A caller that keeps a
// code or link for an 'unknown' outcome lets a message that does arrive still work.
export async function deliverTrackerEmail(env, message, idempotencyKey, {retry=true,refused}={}) {
  // Check stored addresses too, including accounts created before mailbox validation.
  if(!message.to.every(isMailbox) || (message.cc && !message.cc.every(isMailbox))
    || (message.bcc && !message.bcc.every(isMailbox)))return 'rejected';
  message = {...message, subject: emailSubject(message.subject), text: emailText(message.text)};
  const headers = {Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'};
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const body = JSON.stringify({from:env.WORKSPACE_EMAIL_FROM,...message});
  // A confirmation follows a committed signup. Retry a transient failure once with the same key.
  const attempts = retry && idempotencyKey ? 2 : 1;
  for (let attempt=0; attempt<attempts; attempt++) {
    try {
      const response = await fetch('https://api.resend.com/emails',{method:'POST',headers,body,signal:AbortSignal.timeout(5000)});
      if (response.ok) return 'sent';
      refused?.(response.status);
      if (response.status === 422) return 'rejected';
      if (response.status < 500 && response.status !== 429) return 'failed';
    } catch { /* The provider may have accepted the request before the connection failed. */ }
  }
  return 'unknown';
}

export async function sendTrackerEmail(env, message, idempotencyKey) {
  return await deliverTrackerEmail(env, message, idempotencyKey) === 'sent';
}
