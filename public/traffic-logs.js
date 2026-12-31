import {readRange,filterRange,rangePage} from './traffic-range.js';
import {t,tf} from './i18n.js';
import {ic} from './visuals.js';

const pageSize = 25;
const methods = ['GET','POST','PATCH','PUT','DELETE','HEAD','OPTIONS','OTHER'];
const hours = Array.from({length:24},(_,i)=>String(i).padStart(2,'0'));

export function trafficPanel() {
  const now = new Date();
  const today = now.toISOString().slice(0,10);
  const oldest = new Date(now.getTime()-31*86400000).toISOString().slice(0,10);
  return `<section class="panel traffic" aria-labelledby="traffic-heading">
    <div class="traffic-bar"><h2 id="traffic-heading">Traffic Logs</h2>
      <button type="button" class="text-btn" data-close hidden>Close</button></div>
    <p>Choose when logs were archived in UTC. Both dates are included. The hour applies to each day.</p>
    <form class="traffic-bar" autocomplete="off">
      <label>From (UTC)<input type="date" name="from" required value="${today}" min="${oldest}" max="${today}"></label>
      <label>Through (UTC)<input type="date" name="to" required value="${today}" min="${oldest}" max="${today}"></label>
      <label>Hour (UTC)<select name="hour"><option value="">All day</option>
        ${hours.map(hour=>`<option value="${hour}">${hour}:00 – ${hour}:59</option>`).join('')}</select></label>
      <button class="primary" type="submit">View logs</button>
    </form>
    <p role="status"></p>
    <div data-results hidden>
      <div class="traffic-bar" data-filters>
        <label>Search<input type="search" autocomplete="off" placeholder="IP, route, request ID…" maxlength="200"></label>
        <label>Method<select name="method"><option value="">All</option>${methods.map(m=>`<option value="${m}">${m}</option>`).join('')}</select></label>
        <label>Source<select name="layer"><option value="">All</option><option value="worker">Worker</option><option value="vercel">Vercel</option></select></label>
        <label>Status<select name="status"><option value="">All</option>${[1,2,3,4,5].map(n=>`<option value="${n}">${n}xx</option>`).join('')}</select></label>
      </div>
      <div class="traffic-bar traffic-summary">
        <span aria-live="polite"></span>
        <button class="outline" data-download type="button" disabled>${ic('download',16)}Download matches (NDJSON)</button>
      </div>
      <div class="traffic-table" tabindex="0" role="region" aria-labelledby="traffic-heading">
        <table><thead><tr><th>Time (UTC)</th><th>Request</th><th>Status</th><th>IP</th><th>Client</th><th>Request ID</th></tr></thead>
          <tbody data-no-i18n dir="ltr"></tbody></table>
      </div>
      <div class="traffic-bar traffic-pages">
        <button class="outline" type="button" data-prev>Previous</button>
        <span dir="ltr"></span>
        <button class="outline" type="button" data-next>Next</button>
      </div>
    </div>
  </section>`;
}

// All records and search terms stay local to this instance of Site management.
export function bindTraffic(panel,api,active,verifyOwner) {
  const find = selector=>panel.querySelector(selector);
  const form = find('form'), status = find('[role=status]'), results = find('[data-results]');
  const download = find('[data-download]'), close = find('[data-close]');
  const search = find('[type=search]'), method = find('[name=method]'), layer = find('[name=layer]'), code = find('[name=status]');
  const {from,to,hour} = form.elements;
  const submit = form.querySelector('button');
  const summary = find('.traffic-summary span');
  let range, matches, page, controller;
  let revision = 0;
  const current = id=>revision===id && panel.isConnected && active();

  function clear() {
    revision++;
    controller?.abort();
    range = matches = null;
    find('tbody').replaceChildren();
    results.hidden = close.hidden = true;
    download.disabled = true;
    submit.disabled = false;
    status.textContent = summary.textContent = '';
  }

  function failed(id) {
    if (!current(id)) return;
    clear();
    status.textContent = t('Request failed.');
  }

  async function showPage(index) {
    const id = revision, selected = matches;
    const start = index*pageSize, rows = find('tbody');
    page = index;
    find('[data-prev]').disabled = index===0;
    find('[data-next]').disabled = start+pageSize>=selected.count;
    let records;
    try {
      records = await rangePage(selected,start,pageSize);
    } catch {
      if (index===page) failed(id);
      return;
    }
    if (!current(id) || index!==page) return;
    const headings = find('thead tr').cells;
    rows.replaceChildren();
    for (const r of records) {
      const row = rows.insertRow();
      const cell = (value,detail)=>{
        const td = row.insertCell();
        td.dataset.label = headings[td.cellIndex].textContent;
        td.textContent = value ?? '—';
        if (detail) {
          const small = document.createElement('small');
          small.textContent = detail;
          td.append(small);
        }
      };
      cell(r.time.slice(11,23),r.time.slice(0,10));
      cell(r.method+' '+r.route,r.layer);
      cell(r.status,r.durationMs==null ? '' : r.durationMs+' ms');
      cell(r.ip,r.ipSource);
      cell(r.browser,r.os);
      cell(r.requestId);
    }
    find('table').hidden = !selected.count;
    find('.traffic-pages').hidden = selected.count<=pageSize;
    find('.traffic-pages span').textContent = (page+1)+' / '+Math.ceil(selected.count/pageSize);
    find('.traffic-table').scrollTop = 0;
  }

  async function filter() {
    if (!range) return;
    const id = ++revision;
    download.disabled = true;
    find('.traffic-pages').hidden = find('table').hidden = true;
    summary.textContent = t('Loading…');
    try {
      const selected = await filterRange(range,{
        query:search.value.trim().toLowerCase(),method:method.value,layer:layer.value,status:code.value,
      },()=>current(id));
      if (!current(id)) return;
      matches = selected;
      summary.textContent = tf('Matches in date range · {count} / {total}',{count:matches.count,total:range.count});
      download.disabled = !matches.count;
      await showPage(0);
    } catch {
      failed(id);
    }
  }

  form.onsubmit = async event=>{
    event.preventDefault();
    if (from.value>to.value || submit.disabled) return;
    clear();
    const id = revision;
    controller = new AbortController();
    const options = {isCurrent:()=>current(id),cache:'no-store',signal:controller.signal};
    const read = async params=>{
      if (!current(id)) throw Error();
      const data = await api('admin/traffic-logs?'+new URLSearchParams(params),options);
      if (!current(id)) throw Error();
      return data;
    };
    close.hidden = false;
    submit.disabled = true;
    try {
      const loaded = await readRange({from:from.value,to:to.value,hour:hour.value},read,(date,done,total,count)=>{
        status.textContent = total ? tf('{date} · {done} / {total} batches · {count} records',{date,done,total,count}) : t('Loading…')+' '+date;
      });
      if (!current(id)) return;
      range = loaded;
      results.hidden = false;
      submit.disabled = false;
      status.textContent = '';
      await filter();
    } catch {
      failed(id);
    }
  };
  form.onchange = form.oninput = ()=>{
    clear();
    to.min = from.value || from.min;
  };
  close.onclick = ()=>{
    clear();
    search.value = method.value = layer.value = code.value = '';
    submit.focus();
  };
  search.oninput = method.onchange = layer.onchange = code.onchange = filter;
  find('[data-prev]').onclick = ()=>showPage(page-1);
  find('[data-next]').onclick = ()=>showPage(page+1);
  download.onclick = async ()=>{
    const id = revision;
    download.disabled = true;
    try {
      if (!await verifyOwner(()=>current(id))) throw Error();
      if (!current(id)) return;
      const blob = new Blob(matches.blocks.map(part=>part.blob),{type:'application/x-ndjson'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'traffic-'+from.value+'-to-'+to.value+(hour.value?'-'+hour.value+'UTC':'')+'.ndjson';
      link.click();
      window.setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    } catch {
      failed(id);
    } finally {
      if (current(id)) download.disabled = !matches.count;
    }
  };
}
