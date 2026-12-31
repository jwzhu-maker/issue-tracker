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
    <p>Private 31-day archive. Choose the UTC date and hour when the logs were saved.</p>
    <form class="traffic-bar" autocomplete="off">
      <label>Archive date (UTC)<input type="date" name="date" required value="${today}" min="${oldest}" max="${today}"></label>
      <label>Hour (UTC)<select name="hour"><option value="">All day</option>
        ${hours.map(hour=>`<option value="${hour}" ${+hour===now.getUTCHours()?'selected':''}>${hour}:00 – ${hour}:59</option>`).join('')}</select></label>
      <button class="primary" type="submit">View logs</button>
    </form>
    <p role="status"></p>
    <div data-results hidden>
      <div class="traffic-bar" data-groups hidden>
        <p></p>
        <button type="button" class="outline" data-earlier>Previous group</button>
        <button type="button" class="outline" data-later>Next group</button>
      </div>
      <div class="traffic-bar" data-filters>
        <label>Search<input type="search" autocomplete="off" placeholder="IP, route, request ID…" maxlength="200"></label>
        <label>Method<select name="method"><option value="">All</option>${methods.map(m=>`<option value="${m}">${m}</option>`).join('')}</select></label>
        <label>Source<select name="layer"><option value="">All</option><option value="worker">Worker</option><option value="vercel">Vercel</option></select></label>
        <label>Status<select name="status"><option value="">All</option>${[1,2,3,4,5].map(n=>`<option value="${n}">${n}xx</option>`).join('')}</select></label>
      </div>
      <div class="traffic-bar traffic-summary">
        <span aria-live="polite"></span>
        <button class="outline" data-download type="button">${ic('download',16)}Download matches (NDJSON)</button>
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
  let records = [], matches = [], page = 0, cursors = [null], group = 0, nextCursor = null;
  let request = 0;
  const current = id=>request===id && panel.isConnected && active();

  function showPage() {
    const start = page*pageSize, rows = find('tbody');
    const headings = find('thead tr').cells;
    rows.replaceChildren();
    for (const r of matches.slice(start,start+pageSize)) {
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
    find('table').hidden = !matches.length;
    find('.traffic-pages').hidden = matches.length<=pageSize;
    find('[data-prev]').disabled = page===0;
    find('[data-next]').disabled = start+pageSize>=matches.length;
    find('.traffic-pages span').textContent = (page+1)+' / '+Math.ceil(matches.length/pageSize);
    find('.traffic-table').scrollTop = 0;
  }

  function filter() {
    const query = search.value.trim().toLowerCase();
    const verb = method.value, source = layer.value, family = code.value;
    matches = records.filter(r=>
      (!verb || verb===r.method) && (!source || source===r.layer) &&
      (!family || String(r.status).startsWith(family)) &&
      (!query || Object.values(r).join(' ').toLowerCase().includes(query)));
    page = 0;
    find('.traffic-summary span').textContent = tf('Matches in loaded records · {count} / {total}',{count:matches.length,total:records.length});
    download.disabled = !matches.length;
    showPage();
  }

  function clear() {
    request++;
    records = []; matches = []; cursors = [null];
    find('tbody').replaceChildren();
    results.hidden = close.hidden = true;
    status.textContent = '';
    form.querySelector('button').disabled = false;
  }

  async function load(index) {
    const id = ++request;
    const params = new URLSearchParams({records:'1',date:form.elements.date.value});
    if (form.elements.hour.value) params.set('hour',form.elements.hour.value);
    let cursor = cursors[index];
    const loaded = [];
    results.hidden = true;
    close.hidden = false;
    form.querySelector('button').disabled = true;
    status.textContent = t('Loading…');
    try {
      // Limit automatic reads on busy days. More groups are always explicit.
      for (let i=0; i<40 && loaded.length<20000; i++) {
        if (cursor) params.set('cursor',cursor);
        const data = await api('admin/traffic-logs?'+params,{isCurrent:()=>current(id),cache:'no-store'});
        if (!current(id)) return;
        loaded.push(...data.records);
        cursor = data.nextCursor;
        if (!cursor) break;
        status.textContent = t('Loading…')+' '+loaded.length;
      }
      group = index;
      nextCursor = cursor;
      records = loaded.sort((a,b)=>b.time.localeCompare(a.time));
      filter();
      find('[data-groups]').hidden = !group && !cursor;
      find('[data-groups] p').textContent = tf('Group {number}. Search and download apply to this group only.',{number:group+1});
      find('[data-earlier]').disabled = !group;
      find('[data-later]').disabled = !cursor;
      results.hidden = false;
      status.textContent = '';
    } catch {
      if (!current(id)) return;
      clear();
      status.textContent = t('Request failed.');
    } finally {
      if (current(id)) form.querySelector('button').disabled = false;
    }
  }

  form.onsubmit = event=>{
    event.preventDefault();
    cursors = [null];
    void load(0);
  };
  form.onchange = form.oninput = clear;
  close.onclick = ()=>{
    clear();
    search.value = method.value = layer.value = code.value = '';
    form.querySelector('button').focus();
  };
  search.oninput = method.onchange = layer.onchange = code.onchange = filter;
  find('[data-prev]').onclick = ()=>{page--;showPage();};
  find('[data-next]').onclick = ()=>{page++;showPage();};
  find('[data-earlier]').onclick = ()=>load(group-1);
  find('[data-later]').onclick = ()=>{cursors[group+1]=nextCursor;return load(group+1);};
  download.onclick = async ()=>{
    const id = request, selected = matches;
    download.disabled = true;
    try {
      if (!await verifyOwner(()=>current(id))) throw Error();
      if (!current(id) || selected!==matches) return;
      const blob = new Blob(selected.map(r=>JSON.stringify(r)+'\n'),{type:'application/x-ndjson'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'traffic-'+form.elements.date.value+'-'+(form.elements.hour.value||'day')+'-'+(group+1)+'.ndjson';
      link.click();
      window.setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    } catch {
      if (!current(id)) return;
      clear();
      status.textContent = t('Request failed.');
    } finally {
      if (current(id)) download.disabled = !matches.length;
    }
  };
}
