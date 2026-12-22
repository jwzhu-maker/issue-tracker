import { locale, t, tf } from './i18n.js';

const gibibyte = 1024 ** 3;
const credits = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export function storageEstimate(usage, requests, allowance, unitPrice) {
  if (usage.databaseBytes === null || [requests, allowance, unitPrice].some(n => !Number.isFinite(n) || n < 0)) return null;
  const storage = 25 + usage.databaseBytes / gibibyte * 150 +
    (usage.imageBytes + usage.videoBytes + (usage.otherBytes || 0)) / gibibyte * 3.75;
  const total = storage + requests / 100000 * 16;
  const overage = Math.max(0, total - allowance);
  return { storage, total, overage, dollars: overage * unitPrice };
}

export function size(bytes) {
  if (bytes === null) return 'Unavailable';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let i = 0;
  while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }
  return credits.format(bytes) + ' ' + units[i];
}

export function storagePanel(usage, state='ready') {
  const loading=state==='loading', failed=state==='failed'||(!usage&&!loading);
  const feedback=loading?'Loading storage usage…':failed?'Usage could not be loaded.':'';
  const button=`<button type="button" class="outline" data-action="refresh-storage" ${loading?'disabled':''}>${failed?t('Retry'):t('Refresh usage')}</button>`;
  if (!usage) return `<section class="panel storage"><h2>${t('Storage summary')}</h2><p role="status" ${failed?'data-message="error"':'class="loading-note"'}>${t(feedback)}</p>${failed?button:''}</section>`;
  const cards = [
    ['Database', usage.databaseBytes, 'Estimated row data'],
    ['Screenshots and images', usage.imageBytes, tf(usage.imageCount === 1 ? '{count} file' : '{count} files',{count:usage.imageCount})],
    ['Videos', usage.videoBytes, tf(usage.videoCount === 1 ? '{count} file' : '{count} files',{count:usage.videoCount})],
    ['Other files', usage.otherBytes || 0, tf((usage.otherCount || 0) === 1 ? '{count} file' : '{count} files',{count:usage.otherCount || 0})]
  ];
  const freePeriod = Date.parse(usage.measuredAt) < Date.UTC(2027, 0, 1);
  return `<section class="panel storage" aria-labelledby="storage-title">
    <div class="storage-heading"><h2 id="storage-title">Storage summary</h2>
    ${button}</div>
    <p data-storage-refresh-state role="status" ${failed?'data-message="error"':'class="loading-note"'} ${feedback?'':'hidden'}>${t(feedback)}</p>
    <p data-storage-measured>${tf('Attachment sizes and estimated database usage across all workspaces as of {date}.',{date:new Date(usage.measuredAt).toLocaleString(locale(),{dateStyle:'medium',timeStyle:'short'})})}</p>
    <div class="storage-cards">${cards.map(([name,bytes,note]) => `<div><h3>${t(name)}</h3><strong>${size(bytes)}</strong><small>${note}</small></div>`).join('')}</div>
    <section class="storage-forecast" aria-labelledby="forecast-title">
    <h3 id="forecast-title">Monthly hosting estimate</h3>
    <div data-storage-period>${freePeriod ? `<p class="free-period">${t('Current Sites hosting charge: US$0 through December 31, 2026.')}</p>` : ''}</div>
    <p>Forecast at the proposed January 2027 Sites rates, holding today’s storage constant for a full month. Enter expected traffic and the credits available to this site after other sites use their share.</p>
    <div class="storage-inputs">
      <label>Expected requests / month<input id="storage-requests" type="number" min="0" step="1" value="50000"></label>
      <label>Available credits / month<input id="storage-allowance" type="number" min="0" step="any" value="0"></label>
      <label>USD per excess credit (optional)<input id="storage-price" type="number" min="0" step="any" placeholder="Your contracted rate"></label>
    </div>
    <output id="storage-estimate" aria-live="polite"></output>
    <details><summary>Rates and assumptions</summary>
      <p>${t('25 base credits + 150 per GiB-month of database space + 3.75 per GiB-month of files + 16 per 100,000 requests. The database estimate excludes shared indexes and database overhead. The base fee is shared across projects and should be counted once for the entire site. The shared monthly allowances are 125 credits for Plus, 375 for Pro and 125 per Business seat. Enterprise terms vary. This forecast excludes subscription fees, taxes, custom domains and Vercel charges.')}</p>
      <a href="https://learn.chatgpt.com/docs/sites#pricing" target="_blank" rel="noopener noreferrer">${t('OpenAI Sites pricing')}</a></details>
    </section>
    </section>`;
}

export function updateEstimate(usage) {
  const out = document.getElementById('storage-estimate');
  if (!out || !usage) return;
  const fields = ['requests','allowance','price'].map(name => document.getElementById('storage-' + name));
  const [requests, allowance, price] = fields;
  if (fields.some(input => !input.validity.valid) || !requests.value || !allowance.value) {
    out.dataset.message='error';
    out.textContent = t('Enter nonnegative values for requests and available credits.'); return;
  }
  const estimate = storageEstimate(usage, Number(requests.value), Number(allowance.value), Number(price.value));
  if (!estimate) { out.dataset.message='warning'; out.textContent = t('The database measurement is unavailable. Refresh usage to calculate a forecast.'); return; }
  delete out.dataset.message;
  const formatted = n => credits.format(n);
  const costs = [tf('{total} credits/month',{total:formatted(estimate.total)}), tf('{storage} for storage and base fee',{storage:formatted(estimate.storage)}), tf('{overage} above allowance',{overage:formatted(estimate.overage)})];
  if (price.value || estimate.overage === 0) costs.push(tf('US${dollars} estimated overage',{dollars:estimate.dollars.toFixed(2)}));
  out.textContent = costs.join(' · ');
}
