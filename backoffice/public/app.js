// The back office page. Plain JS, no build step. Everything from the database
// is put on the page as text (el() below), never as HTML.

// ---------------------------------------------------------------------------
// Access token: the server prints http://localhost:PORT/#token=…; keep it for
// this tab and take it out of the address bar.

const fromHash = location.hash.match(/token=([^&]+)/);
if (fromHash) {
  sessionStorage.setItem('token', fromHash[1]);
  history.replaceState(null, '', '#/');
}
const TOKEN = sessionStorage.getItem('token') ?? '';

async function api(path, body) {
  const res = await fetch(`/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-backoffice-token': TOKEN, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) {
    const err = new Error(data.error ?? `HTTP ${res.status}`);
    err.detail = data.detail;
    err.hint = data.hint;
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------------------
// DOM helpers

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k === 'value') node.value = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

const $ = (id) => document.getElementById(id);
const mount = (node, ...children) => node.replaceChildren(...children.flat().filter(Boolean));

function toast(text, kind = 'ok') {
  const t = $('toast');
  t.textContent = text;
  t.className = `toast ${kind}`;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), kind === 'error' ? 7000 : 3500);
}

function errorBox(e) {
  return el('div', { class: 'error' },
    el('strong', {}, e.message),
    e.detail && el('div', {}, e.detail),
    e.hint && el('div', { class: 'muted' }, e.hint));
}

const short = (s, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const fmtCount = (n) => (n == null ? '?' : Number(n).toLocaleString('en'));

/** A value as one line of text for a grid cell. */
function display(v) {
  if (v === null || v === undefined) return el('span', { class: 'null' }, 'null');
  if (typeof v === 'boolean') return el('span', { class: v ? 'yes' : 'no' }, v ? 'true' : 'false');
  if (typeof v === 'object') return el('span', { class: 'json' }, short(JSON.stringify(v)));
  return short(String(v));
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keyOf = (table, row) => Object.fromEntries(table.primaryKey.map((k) => [k, row[k]]));

// ---------------------------------------------------------------------------
// State and routing: #/t/<table>, #/dash/health, #/dash/usage, #/accounts, #/accounts/<id>, #/sql, #/changes

const state = { meta: null, tables: new Map(), view: null };

async function tableInfo(id) {
  if (!state.tables.has(id)) state.tables.set(id, await api(`tables/${encodeURIComponent(id)}`));
  return state.tables.get(id);
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function parseHash() {
  const [path, query] = location.hash.replace(/^#/, '').split('?');
  return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), params: new URLSearchParams(query ?? '') };
}

function tableHash(id, filters) {
  const q = filters?.length ? `?f=${encodeURIComponent(JSON.stringify(filters))}` : '';
  return `#/t/${encodeURIComponent(id)}${q}`;
}

async function route() {
  closePanel();
  stopRefresh();
  const { parts, params } = parseHash();
  renderNav(parts[0]);
  renderSide(parts[0] === 't' ? parts[1] : null);
  document.body.classList.toggle('wide', parts[0] === 'dash');
  const main = $('main');
  try {
    if (parts[0] === 'dash') {
      await (parts[1] === 'usage' ? renderUsage() : parts[1] === 'settings' ? renderSettings() : renderHealth());
    } else if (parts[0] === 't' && parts[1]) {
      let filters = [];
      try { filters = JSON.parse(params.get('f') ?? '[]'); } catch {}
      await renderTable(parts[1], filters);
    } else if (parts[0] === 'accounts' && state.meta.devTools) {
      await (parts[1] ? renderAccount(parts[1]) : renderAccounts());
    } else if (parts[0] === 'sql' && state.meta.devTools) {
      renderSql();
    } else if (parts[0] === 'changes') {
      await renderChanges();
    } else {
      renderHome();
    }
  } catch (e) {
    mount(main, el('div', { class: 'pad' }, errorBox(e)));
  }
}

// ---------------------------------------------------------------------------
// Frame: environment badge, navigation, table list

function renderEnv() {
  const m = state.meta;
  mount($('env'),
    el('b', { class: m.env }, m.env === 'dev' ? 'DEV' : 'PROD'),
    el('span', {}, m.target),
    !m.writes && el('em', {}, 'read-only'));
  document.body.classList.toggle('prod', m.env === 'prod');
}

function renderNav(current) {
  const link = (hash, label, key) => el('a', { href: hash, class: current === key ? 'on' : '' }, label);
  mount($('nav'),
    link('#/', 'Tables', undefined),
    link('#/dash/health', 'Dashboard', 'dash'),
    state.meta.devTools && link('#/accounts', 'Accounts', 'accounts'),
    state.meta.devTools && link('#/sql', 'SQL', 'sql'),
    link('#/changes', 'Changes', 'changes'));
}

let sideFilter = '';
function renderSide(currentTable) {
  const side = $('side');
  const list = el('div', { class: 'tables' });
  const draw = () => {
    const q = sideFilter.toLowerCase();
    mount(list, state.meta.groups.concat(['Other']).map((g) => {
      const items = state.meta.tables.filter((t) => (t.group === g || (g === 'Other' && !state.meta.groups.includes(t.group)))
        && (!q || t.id.includes(q)));
      if (!items.length) return null;
      return el('section', {},
        el('h4', {}, g),
        items.map((t) => el('a', { href: tableHash(t.id), class: t.id === currentTable ? 'on' : '', title: t.about },
          el('span', { class: 'name' }, t.id),
          (t.can.update || t.can.insert || t.can.delete) ? el('i', { class: 'dot', title: 'Some changes allowed' }) : null,
          el('span', { class: 'n' }, `${t.exact ? '' : '~'}${fmtCount(t.rows)}`))));
    }));
  };
  const search = el('input', {
    type: 'search', placeholder: 'Find a table', value: sideFilter,
    oninput: (e) => { sideFilter = e.target.value; draw(); },
  });
  draw();
  mount(side, search, list);
}

function renderHome() {
  const m = state.meta;
  const total = m.tables.reduce((s, t) => s + (t.kind === 'table' ? Number(t.rows) : 0), 0);
  mount($('main'), el('div', { class: 'pad home' },
    el('h1', {}, 'The database at a glance'),
    el('p', { class: 'muted' },
      `${m.tables.length} tables and views, about ${fmtCount(total)} rows. `,
      'Tables with a dot allow some changes; everything else is read-only. ',
      'Every change is previewed (run and rolled back) before it is applied, and logged under Changes.'),
    m.env === 'prod' && el('p', { class: 'warn' }, m.writes
      ? 'This is production, with writes on. Every change reaches real people.'
      : 'This is production: read-only. Accounts and the SQL console are only available on dev.'),
    el('div', { class: 'cards' }, m.groups.map((g) => {
      const items = m.tables.filter((t) => t.group === g);
      if (!items.length) return null;
      return el('section', { class: 'card' },
        el('h3', {}, g),
        el('ul', {}, items.map((t) => el('li', {},
          el('a', { href: tableHash(t.id) }, t.id),
          el('span', { class: 'n' }, `${t.exact ? '' : '~'}${fmtCount(t.rows)}`),
          el('div', { class: 'muted small' }, t.about)))));
    }))));
}

// ---------------------------------------------------------------------------
// A table: rows with search, filters, sort, pages; or its structure

const OPS = [
  ['eq', '='], ['neq', '≠'], ['contains', 'contains'], ['lt', '<'], ['gt', '>'], ['lte', '≤'], ['gte', '≥'],
  ['has', 'list has'], ['null', 'is null'], ['notnull', 'is not null'],
];

async function renderTable(id, filters) {
  const table = await tableInfo(id);
  const view = { table, filters, search: '', sort: null, dir: 'asc', offset: 0, limit: 50, tab: 'rows' };
  state.view = view;
  const main = $('main');
  const body = el('div', { class: 'tbody' });

  const header = el('div', { class: 'thead pad' },
    el('div', { class: 'title' },
      el('h1', {}, table.id),
      el('span', { class: 'chip' }, table.kind),
      table.can.update && el('span', { class: 'chip edit' }, 'edit'),
      table.can.insert && el('span', { class: 'chip edit' }, 'add'),
      table.can.delete && el('span', { class: 'chip danger' }, 'delete'),
      !(table.can.update || table.can.insert || table.can.delete) && el('span', { class: 'chip' }, 'read-only')),
    table.about && el('p', { class: 'muted' }, table.about),
    table.note && el('p', { class: 'note' }, table.note),
    el('div', { class: 'tabs' },
      el('button', { class: 'on', onclick: (e) => switchTab(e, 'rows') }, 'Rows'),
      el('button', { onclick: (e) => switchTab(e, 'structure') }, 'Structure')));

  function switchTab(e, tab) {
    view.tab = tab;
    for (const b of header.querySelectorAll('.tabs button')) b.classList.toggle('on', b === e.target);
    draw();
  }

  async function draw() {
    if (view.tab === 'structure') return mount(body, structure(table));
    mount(body, toolbar(), el('p', { class: 'muted pad' }, 'Loading…'));
    try {
      const data = await api(`tables/${encodeURIComponent(id)}/rows`, {
        filters: view.filters, search: view.search, sort: view.sort, dir: view.dir, limit: view.limit, offset: view.offset,
      });
      if (state.view !== view) return;
      mount(body, toolbar(), grid(data), pager(data));
    } catch (e) {
      mount(body, toolbar(), el('div', { class: 'pad' }, errorBox(e)));
    }
  }

  function toolbar() {
    const col = el('select', {}, table.columns.map((c) => el('option', { value: c.name }, c.name)));
    const op = el('select', {}, OPS.map(([v, l]) => el('option', { value: v }, l)));
    const val = el('input', { placeholder: 'value' });
    const add = () => {
      view.filters = [...view.filters, { column: col.value, op: op.value, value: val.value }];
      view.offset = 0;
      draw();
    };
    val.addEventListener('keydown', (e) => e.key === 'Enter' && add());
    const search = el('input', {
      type: 'search', placeholder: 'Search every column', value: view.search,
      onkeydown: (e) => { if (e.key === 'Enter') { view.search = e.target.value; view.offset = 0; draw(); } },
    });
    return el('div', { class: 'toolbar pad' },
      search,
      el('span', { class: 'filter-add' }, col, op, val, el('button', { onclick: add }, 'Filter')),
      view.filters.map((f, i) => el('span', { class: 'chip filter' },
        `${f.column} ${OPS.find(([v]) => v === f.op)?.[1] ?? f.op} ${f.op === 'null' || f.op === 'notnull' ? '' : f.value}`,
        el('button', { title: 'Remove', onclick: () => { view.filters = view.filters.filter((_, j) => j !== i); view.offset = 0; draw(); } }, '×'))),
      el('span', { class: 'grow' }),
      table.can.insert && state.meta.writes && el('button', { class: 'primary', onclick: () => openInsert(table, draw) }, 'Add a row'));
  }

  function grid(data) {
    const fkCols = new Map();
    for (const fk of table.foreignKeys) if (fk.columns.length === 1) fkCols.set(fk.columns[0], fk);
    const th = (c) => el('th', {
      class: view.sort === c.name ? `sorted ${view.dir}` : '',
      title: c.type,
      onclick: () => {
        if (view.sort === c.name) view.dir = view.dir === 'asc' ? 'desc' : 'asc';
        else { view.sort = c.name; view.dir = 'asc'; }
        view.offset = 0;
        draw();
      },
    }, c.name, table.primaryKey.includes(c.name) && el('span', { class: 'pk' }, 'key'));
    const td = (c, row) => {
      const v = row[c.name];
      const fk = fkCols.get(c.name);
      if (fk && v != null) {
        const label = data.labels[c.name]?.[String(v)];
        const refId = fk.refSchema === 'public' ? fk.refTable : `${fk.refSchema}.${fk.refTable}`;
        return el('td', {}, el('a', {
          class: 'fk', href: tableHash(refId, [{ column: fk.refColumns[0], op: 'eq', value: String(v) }]),
          title: `${refId}.${fk.refColumns[0]} = ${v}`, onclick: (e) => e.stopPropagation(),
        }, label ? short(label, 40) : display(v)));
      }
      return el('td', {}, display(v));
    };
    if (!data.rows.length) return el('p', { class: 'muted pad' }, 'No rows.');
    return el('div', { class: 'grid-wrap' }, el('table', { class: 'grid' },
      el('thead', {}, el('tr', {}, table.columns.map(th))),
      el('tbody', {}, data.rows.map(({ row }) => el('tr', {
        class: table.primaryKey.length ? 'clickable' : '',
        onclick: () => table.primaryKey.length && openRow(table, keyOf(table, row), draw),
      }, table.columns.map((c) => td(c, row)))))));
  }

  function pager(data) {
    const from = data.rows.length ? view.offset + 1 : 0;
    const to = view.offset + data.rows.length;
    return el('div', { class: 'pager pad' },
      el('span', { class: 'muted' }, `${fmtCount(from)}–${fmtCount(to)} of ${data.total == null ? 'many' : fmtCount(data.total)}`),
      el('button', { disabled: view.offset === 0, onclick: () => { view.offset = Math.max(0, view.offset - view.limit); draw(); } }, '← Previous'),
      el('button', { disabled: data.total != null ? to >= data.total : data.rows.length < view.limit,
        onclick: () => { view.offset += view.limit; draw(); } }, 'Next →'));
  }

  mount(main, header, body);
  draw();
}

function structure(table) {
  const editable = new Set(table.updatable);
  const locked = new Set(table.locked);
  const fkOf = (col) => table.foreignKeys.find((fk) => fk.columns.includes(col));
  return el('div', { class: 'pad structure' },
    el('table', { class: 'grid' },
      el('thead', {}, el('tr', {}, ['Column', 'Type', 'Null', 'Default', 'Links to', 'Editing'].map((h) => el('th', {}, h)))),
      el('tbody', {}, table.columns.map((c) => {
        const fk = fkOf(c.name);
        return el('tr', {},
          el('td', {}, el('b', {}, c.name), table.primaryKey.includes(c.name) && el('span', { class: 'pk' }, 'key')),
          el('td', {}, c.type, c.enumValues && el('div', { class: 'muted small' }, c.enumValues.join(' · '))),
          el('td', {}, c.nullable ? 'yes' : 'no'),
          el('td', {}, c.generated ? 'computed' : c.hasDefault ? 'yes' : ''),
          el('td', {}, fk && el('a', { href: tableHash(fk.refSchema === 'public' ? fk.refTable : `${fk.refSchema}.${fk.refTable}`) },
            `${fk.refTable}.${fk.refColumns.join(', ')}`), fk && el('div', { class: 'muted small' }, `on delete ${fk.onDelete}`)),
          el('td', {}, editable.has(c.name) ? el('span', { class: 'chip edit' }, 'editable')
            : locked.has(c.name) && table.can.update ? el('span', { class: 'chip' }, 'locked') : ''));
      }))),
    table.referencedBy.length > 0 && el('div', {},
      el('h3', {}, 'Linked from'),
      el('ul', {}, table.referencedBy.map((r) => el('li', {},
        el('a', { href: tableHash(r.table) }, r.table), ` .${r.columns.join(', ')} `,
        el('span', { class: 'muted' }, `(on delete ${r.onDelete})`))))),
    table.triggers.length > 0 && el('div', {},
      el('h3', {}, 'Triggers'),
      el('p', { class: 'muted' }, 'These run on every change made here, as they do for the app.'),
      el('ul', {}, table.triggers.map((t) => el('li', {}, el('code', {}, t))))));
}

// ---------------------------------------------------------------------------
// One row, in the side panel: its fields, editors for the editable ones, what links to it

function closePanel() {
  $('panel').hidden = true;
  $('panel').replaceChildren();
}

/** An input for a column's value; returns { node, read() } where read() throws on a bad value. */
function editor(col, value) {
  const wrap = el('div', { class: 'editor' });
  let nullBox = null;
  let input;
  let read;
  const asText = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v));
  if (col.array || col.kind === 'json') {
    input = el('textarea', { rows: Math.min(12, Math.max(2, asText(value).split('\n').length)), spellcheck: 'false' });
    input.value = asText(value);
    read = () => {
      try {
        const v = JSON.parse(input.value);
        if (col.array && !Array.isArray(v)) throw new Error();
        return v;
      } catch {
        throw new Error(col.array ? `${col.name}: write a JSON list, like ["a", "b"]` : `${col.name}: not valid JSON`);
      }
    };
  } else if (col.kind === 'boolean') {
    input = el('select', {}, el('option', { value: 'true' }, 'true'), el('option', { value: 'false' }, 'false'));
    input.value = value === false ? 'false' : 'true';
    read = () => input.value === 'true';
  } else if (col.kind === 'enum') {
    input = el('select', {}, col.enumValues.map((v) => el('option', { value: v }, v)));
    input.value = value ?? col.enumValues[0];
    read = () => input.value;
  } else {
    const long = typeof value === 'string' && value.length > 60;
    input = long ? el('textarea', { rows: 3 }) : el('input', {
      inputmode: col.kind === 'integer' || col.kind === 'number' ? 'decimal' : null,
      placeholder: col.kind === 'timestamp' ? 'YYYY-MM-DD HH:MM:SS+00' : col.kind === 'date' ? 'YYYY-MM-DD' : '',
    });
    input.value = asText(value);
    read = () => input.value;
  }
  wrap.append(input);
  if (col.nullable) {
    nullBox = el('input', { type: 'checkbox' });
    nullBox.checked = value === null;
    const sync = () => (input.disabled = nullBox.checked);
    nullBox.addEventListener('change', sync);
    sync();
    wrap.append(el('label', { class: 'null-toggle' }, nullBox, 'null'));
  }
  return { node: wrap, read: () => (nullBox?.checked ? null : read()) };
}

async function openRow(table, key, onChanged) {
  const panel = $('panel');
  panel.hidden = false;
  mount(panel, el('p', { class: 'muted pad' }, 'Loading…'));
  let data;
  try {
    data = await api(`tables/${encodeURIComponent(table.id)}/row`, { key });
  } catch (e) {
    return mount(panel, panelHead(table, key), el('div', { class: 'pad' }, errorBox(e)));
  }
  const canWrite = state.meta.writes;
  const editable = new Set(canWrite ? data.editable : []);
  const editors = new Map();

  const fields = el('dl', { class: 'fields' }, table.columns.map((c) => {
    const v = data.row[c.name];
    let value;
    if (editable.has(c.name)) {
      const ed = editor(c, v);
      editors.set(c.name, ed);
      value = ed.node;
    } else {
      const fk = table.foreignKeys.find((f) => f.columns.length === 1 && f.columns[0] === c.name);
      const label = data.labels[c.name]?.[String(v)];
      const text = v != null && typeof v === 'object' ? el('pre', {}, JSON.stringify(v, null, 2)) : display(v);
      value = fk && v != null
        ? el('a', { href: tableHash(fk.refSchema === 'public' ? fk.refTable : `${fk.refSchema}.${fk.refTable}`,
          [{ column: fk.refColumns[0], op: 'eq', value: String(v) }]) }, label ? `${label} ` : '', el('span', { class: 'muted small' }, String(v)))
        : el('div', { class: 'value' }, text);
    }
    return [el('dt', { title: c.type }, c.name, el('span', { class: 'type' }, c.type)), el('dd', {}, value)];
  }));

  const why = !canWrite ? 'Writes are off on this database.' : data.readOnlyWhy;

  const actions = el('div', { class: 'actions' },
    editors.size > 0 && el('button', { class: 'primary', onclick: review }, 'Review changes'),
    table.can.delete && canWrite && !data.readOnlyWhy && el('button', { class: 'danger', onclick: reviewDelete }, 'Delete…'));

  const refs = data.references.filter((r) => r.count > 0);
  mount(panel,
    panelHead(table, key),
    why && el('p', { class: 'note pad' }, why),
    el('div', { class: 'pad' }, fields, actions),
    refs.length > 0 && el('div', { class: 'pad refs' },
      el('h3', {}, 'Linked from'),
      el('ul', {}, refs.map((r) => el('li', {},
        el('a', { href: tableHash(r.table, r.filters) }, `${fmtCount(r.count)} in ${r.table}`),
        el('span', { class: 'muted small' }, ` .${r.columns.join(', ')}, on delete ${r.onDelete}`))))));

  function collect() {
    const changes = {};
    for (const [name, ed] of editors) {
      const v = ed.read();
      const was = data.row[name];
      // Scalars come back from the inputs as text: 100 and "100" are the same value.
      const unchanged = v !== null && was !== null && typeof v === 'string' && typeof was !== 'object'
        ? v === String(was) : same(v, was);
      if (!unchanged) changes[name] = v;
    }
    return changes;
  }

  async function review() {
    let changes;
    try {
      changes = collect();
    } catch (e) {
      return toast(e.message, 'error');
    }
    if (!Object.keys(changes).length) return toast('Nothing changed.');
    const body = { key, version: data.version, changes };
    await confirmWrite({
      title: `Change ${Object.keys(changes).length} field${Object.keys(changes).length > 1 ? 's' : ''} in ${table.id}`,
      preview: () => api(`tables/${encodeURIComponent(table.id)}/update`, body),
      apply: () => api(`tables/${encodeURIComponent(table.id)}/update`, { ...body, commit: true }),
      describe: (r) => diffTable(r.changed.map((c) => [c, r.before[c], r.after[c]])),
      done: () => { toast('Saved.'); onChanged?.(); openRow(table, key, onChanged); },
    });
  }

  async function reviewDelete() {
    const body = { key, version: data.version };
    await confirmWrite({
      title: `Delete this row from ${table.id}`,
      danger: true,
      preview: () => api(`tables/${encodeURIComponent(table.id)}/delete`, body),
      apply: () => api(`tables/${encodeURIComponent(table.id)}/delete`, { ...body, commit: true }),
      describe: () => el('p', {}, 'The row is deleted. Its values stay in the Changes log.'),
      done: () => { toast('Deleted.'); closePanel(); onChanged?.(); },
    });
  }
}

function panelHead(table, key) {
  return el('div', { class: 'panel-head pad' },
    el('div', {},
      el('div', { class: 'muted small' }, table.id),
      el('h2', {}, Object.values(key).map(String).join(' / '))),
    el('button', { class: 'ghost', title: 'Close', onclick: closePanel }, '×'));
}

function diffTable(rows) {
  return el('table', { class: 'grid diff' },
    el('thead', {}, el('tr', {}, el('th', {}, 'Column'), el('th', {}, 'Before'), el('th', {}, 'After'))),
    el('tbody', {}, rows.map(([c, a, b]) => el('tr', {},
      el('td', {}, c), el('td', { class: 'before' }, display(a)), el('td', { class: 'after' }, display(b))))));
}

function effectsList(effects) {
  if (!effects?.length) return el('p', { class: 'muted' }, 'Touches no other rows.');
  const total = effects.reduce((s, e) => s + e.inserted + e.updated + e.deleted, 0);
  return el('div', { class: 'effects' },
    el('p', {}, el('strong', {}, `Also touches ${fmtCount(total)} other row${total > 1 ? 's' : ''}`),
      ' (triggers and cascades, measured by running it):'),
    el('ul', {}, effects.map((e) => el('li', {}, el('code', {}, e.table), ': ',
      [e.inserted && `${e.inserted} added`, e.updated && `${e.updated} updated`, e.deleted && `${e.deleted} deleted`]
        .filter(Boolean).join(', ')))));
}

/**
 * The confirmation dialog every write goes through: runs the preview (which
 * rolls back), shows what it does, and applies only on a second click. A
 * change that touches other rows, or any delete, needs the table's name typed.
 */
async function confirmWrite({ title, preview, apply, describe, done, danger }) {
  const dialog = $('dialog');
  const content = el('div', { class: 'dialog-body' }, el('p', { class: 'muted' }, 'Running it in a transaction that is rolled back…'));
  mount(dialog, el('h2', {}, title), content);
  dialog.showModal();
  let result;
  try {
    result = await preview();
  } catch (e) {
    return mount(content, errorBox(e), el('div', { class: 'actions' }, el('button', { onclick: () => dialog.close() }, 'Close')));
  }
  const word = 'confirm';
  const needsTyping = danger || result.effects.length > 0;
  const typed = el('input', { placeholder: `type ${word}` });
  const go = el('button', { class: danger ? 'danger' : 'primary', disabled: needsTyping }, danger ? 'Delete' : 'Apply');
  typed.addEventListener('input', () => (go.disabled = typed.value.trim() !== word));
  go.addEventListener('click', async () => {
    go.disabled = true;
    try {
      await apply();
      dialog.close();
      done();
    } catch (e) {
      mount(content, errorBox(e), el('div', { class: 'actions' }, el('button', { onclick: () => dialog.close() }, 'Close')));
    }
  });
  mount(content,
    describe(result),
    effectsList(result.effects),
    needsTyping && el('label', { class: 'typed' }, `Type ${word} to go ahead: `, typed),
    el('div', { class: 'actions' }, el('button', { onclick: () => dialog.close() }, 'Cancel'), go));
  (needsTyping ? typed : go).focus();
}

function openInsert(table, onChanged) {
  const panel = $('panel');
  panel.hidden = false;
  const editors = new Map();
  const used = new Map();
  const fields = el('dl', { class: 'fields' }, table.columns.filter((c) => !c.generated).map((c) => {
    const ed = editor(c, c.nullable ? null : c.kind === 'boolean' ? false : '');
    const use = el('input', { type: 'checkbox' });
    use.checked = !c.hasDefault && !c.nullable;
    editors.set(c.name, ed);
    used.set(c.name, use);
    return [
      el('dt', { title: c.type }, c.name, el('span', { class: 'type' }, c.type)),
      el('dd', {}, ed.node, el('label', { class: 'muted small' }, use, c.hasDefault ? ' set it (otherwise its default)' : ' set it')),
    ];
  }));
  const submit = async () => {
    const values = {};
    try {
      for (const [name, ed] of editors) if (used.get(name).checked) values[name] = ed.read();
    } catch (e) {
      return toast(e.message, 'error');
    }
    await confirmWrite({
      title: `Add a row to ${table.id}`,
      preview: () => api(`tables/${encodeURIComponent(table.id)}/insert`, { values }),
      apply: () => api(`tables/${encodeURIComponent(table.id)}/insert`, { values, commit: true }),
      describe: (r) => diffTable(Object.entries(r.after).map(([k, v]) => [k, undefined, v])),
      done: () => { toast('Added.'); closePanel(); onChanged?.(); },
    });
  };
  mount(panel,
    el('div', { class: 'panel-head pad' }, el('div', {}, el('div', { class: 'muted small' }, table.id), el('h2', {}, 'New row')),
      el('button', { class: 'ghost', onclick: closePanel }, '×')),
    el('div', { class: 'pad' }, fields, el('div', { class: 'actions' }, el('button', { class: 'primary', onclick: submit }, 'Review'))));
}

// ---------------------------------------------------------------------------
// Accounts (dev only)

const when = (ts) => (ts ? String(ts).slice(0, 16).replace('T', ' ') : '—');

async function renderAccounts(search = '') {
  const main = $('main');
  const list = el('div', {});
  const input = el('input', {
    type: 'search', placeholder: 'Email, name, household or id', value: search,
    onkeydown: (e) => e.key === 'Enter' && load(e.target.value),
  });
  mount(main, el('div', { class: 'pad' },
    el('h1', {}, 'Accounts'),
    el('p', { class: 'muted' }, 'Everyone signed up on this dev database. Not available on production.'),
    el('div', { class: 'toolbar' }, input)), list);
  async function load(q) {
    mount(list, el('p', { class: 'muted pad' }, 'Loading…'));
    try {
      const rows = await api('accounts', { search: q });
      mount(list, el('div', { class: 'pad' }, el('p', { class: 'muted' }, `${rows.length} account${rows.length === 1 ? '' : 's'}`)),
        el('div', { class: 'grid-wrap' }, el('table', { class: 'grid' },
          el('thead', {}, el('tr', {}, ['Email', 'Name', 'Household', 'Signed up', 'Last sign-in', 'Onboarded', 'Swipes', ''].map((h) => el('th', {}, h)))),
          el('tbody', {}, rows.map((a) => el('tr', { class: 'clickable', onclick: () => go(`#/accounts/${a.id}`) },
            el('td', {}, a.email ?? el('span', { class: 'null' }, a.anonymous ? 'anonymous' : 'no email')),
            el('td', {}, a.first_name ?? ''),
            el('td', {}, a.household_name ? `${a.household_name}${a.owner ? ' (owner)' : ''} · ${a.household_size}` : el('span', { class: 'null' }, 'none')),
            el('td', {}, when(a.signed_up_at)),
            el('td', {}, when(a.last_sign_in_at)),
            el('td', {}, a.onboarded_at ? when(a.onboarded_at) : el('span', { class: 'null' }, 'not yet')),
            el('td', {}, fmtCount(a.swipes)),
            el('td', {}, a.test && el('span', { class: 'chip' }, 'test'), a.admin && el('span', { class: 'chip edit' }, 'admin'))))))));
    } catch (e) {
      mount(list, el('div', { class: 'pad' }, errorBox(e)));
    }
  }
  load(search);
}

function kv(obj, skip = []) {
  if (!obj) return el('p', { class: 'muted' }, 'None.');
  return el('dl', { class: 'fields compact' }, Object.entries(obj).filter(([k]) => !skip.includes(k)).map(([k, v]) =>
    [el('dt', {}, k), el('dd', {}, v != null && typeof v === 'object' ? el('pre', {}, JSON.stringify(v, null, 2)) : display(v))]));
}

function mini(rows, columns) {
  if (!rows.length) return el('p', { class: 'muted' }, 'None.');
  return el('table', { class: 'grid' },
    el('thead', {}, el('tr', {}, columns.map((c) => el('th', {}, c)))),
    el('tbody', {}, rows.map((r) => el('tr', {}, columns.map((c) => el('td', {}, display(r[c])))))));
}

async function renderAccount(id) {
  const a = await api(`accounts/${encodeURIComponent(id)}`);
  const action = async (what, label, sure) => {
    if (sure && !window.confirm(sure)) return;
    try {
      const r = await api(`accounts/${encodeURIComponent(id)}/action`, { action: what });
      toast(r.note);
      renderAccount(id);
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const writes = state.meta.writes;
  mount($('main'), el('div', { class: 'pad account' },
    el('a', { href: '#/accounts', class: 'muted small' }, '← Accounts'),
    el('h1', {}, a.profile?.first_name || a.user.email || a.user.id),
    el('p', { class: 'muted' }, a.user.email ?? '', ' · ', el('code', {}, a.user.id),
      a.flags.test && el('span', { class: 'chip' }, 'test account'), a.flags.admin && el('span', { class: 'chip edit' }, 'catalogue admin')),
    writes && el('div', { class: 'actions left' },
      a.flags.test
        ? [el('button', { onclick: () => action('reset', 'Reset', 'Reset this test account? Its household (if only test accounts are in it), goals, tastes, swipes and onboarding are wiped.') }, 'Reset to a fresh onboarding'),
          el('button', { onclick: () => action('unmark-test') }, 'Stop being a test account')]
        : el('button', { onclick: () => action('mark-test', '', 'Mark as a test account? From then on, every sign-in wipes its household and onboarding.') }, 'Make it a test account'),
      a.flags.admin
        ? el('button', { onclick: () => action('remove-admin') }, 'Remove catalogue admin')
        : el('button', { onclick: () => action('make-admin', '', 'Let this account edit the shared catalogue in the app?') }, 'Make catalogue admin'),
      el('a', { class: 'button', href: tableHash('profiles', [{ column: 'id', op: 'eq', value: id }]) }, 'Profile row')),
    el('div', { class: 'cards' },
      el('section', { class: 'card' }, el('h3', {}, 'Sign-in'), kv(a.user, ['id', 'email'])),
      el('section', { class: 'card' }, el('h3', {}, 'Profile'), kv(a.profile, ['id'])),
      el('section', { class: 'card' }, el('h3', {}, 'Activity'), kv(a.activity)),
      el('section', { class: 'card' }, el('h3', {}, 'Goals'), kv(a.goals, ['user_id'])),
      el('section', { class: 'card' }, el('h3', {}, 'Household'),
        a.household ? [
          el('p', {}, el('a', { href: tableHash('households', [{ column: 'id', op: 'eq', value: a.household.id }]) }, a.household.name),
            el('span', { class: 'muted' }, ` · ${a.household.region} · ${a.household.timezone}`)),
          mini(a.members, ['first_name', 'owner', 'joined_at']),
          a.eaters.length > 0 && [el('h4', {}, 'Other eaters'), mini(a.eaters, ['name', 'age_band', 'portion'])],
        ] : el('p', { class: 'muted' }, 'Not in a household.')),
      el('section', { class: 'card' }, el('h3', {}, 'Tastes'), mini(a.tasteRules, ['kind', 'value', 'group_key', 'source'])),
      el('section', { class: 'card' }, el('h3', {}, 'Allergies'), mini(a.allergies, ['allergen', 'ingredient', 'group_key'])),
      el('section', { class: 'card' }, el('h3', {}, 'Recent decks'), mini(a.decks, ['for_date', 'status', 'mood', 'matched'])),
      el('section', { class: 'card' }, el('h3', {}, 'Recent meals'), mini(a.meals, ['for_date', 'status', 'title'])))));
}

// ---------------------------------------------------------------------------
// SQL console (dev only, read-only)

let lastSql = 'select r.title, count(*) as yes\n  from swipes s join recipes r on r.id = s.recipe_id\n where s.verdict <> \'pass\'\n group by 1 order by 2 desc limit 20';
function renderSql() {
  const area = el('textarea', { class: 'sql', rows: 8, spellcheck: 'false' });
  area.value = lastSql;
  const out = el('div', {});
  const run = async () => {
    lastSql = area.value;
    mount(out, el('p', { class: 'muted pad' }, 'Running…'));
    try {
      const r = await api('sql', { sql: area.value });
      mount(out,
        el('p', { class: 'muted pad' }, `${fmtCount(r.total)} row${r.total === 1 ? '' : 's'} in ${r.ms} ms${r.truncated ? ', first 1,000 shown' : ''}`),
        r.columns.length > 0 && el('div', { class: 'grid-wrap' }, el('table', { class: 'grid' },
          el('thead', {}, el('tr', {}, r.columns.map((c) => el('th', {}, c)))),
          el('tbody', {}, r.rows.map((row) => el('tr', {}, row.map((v) => el('td', {}, display(v)))))))));
    } catch (e) {
      mount(out, el('div', { class: 'pad' }, errorBox(e)));
    }
  };
  area.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') run(); });
  mount($('main'), el('div', { class: 'pad' },
    el('h1', {}, 'SQL'),
    el('p', { class: 'muted' }, 'One statement at a time, in a read-only transaction (15 s at most): it can read anything, auth.users included, and change nothing. To change data, use the tables.'),
    area,
    el('div', { class: 'actions left' }, el('button', { class: 'primary', onclick: run }, 'Run'), el('span', { class: 'muted small' }, '⌘/Ctrl + Enter'))), out);
  area.focus();
}

// ---------------------------------------------------------------------------
// Dashboard: System health (scheduled checks of the external services, the
// database, Cloudflare) and Usage (accounts and households over time).
// Refreshes itself every minute while open.

let refreshTimer = null;
function stopRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = null;
}

const fmtBytes = (n) => {
  if (n == null) return '?';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = Number(n);
  let i = 0;
  while (v >= 1000 && i < units.length - 1) { v /= 1024; i += 1; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
};
const pct = (part, whole) => (whole ? (100 * part) / whole : 0);
const fmtPct = (v) => (v == null ? '—' : `${v >= 99.95 || v === 0 ? Math.round(v) : Number(v).toFixed(1)}%`);

/** A timestamp as Postgres writes it ("2026-12-17 13:59:16.01+00") or ISO, as a Date. */
const toDate = (ts) => new Date(String(ts).replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));

/** "4 min ago", "3 h ago", "2 days ago". */
function ago(ts, now = Date.now()) {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((now - toDate(ts).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}
const minutesSince = (ts) => (ts ? (Date.now() - toDate(ts).getTime()) / 60000 : Infinity);

const STATUS = {
  up: ['✓', 'Up'], slow: ['!', 'Slow'], down: ['✕', 'Down'], skipped: ['–', 'Skipped'], none: ['', 'No data'],
};
/** A status is never colour alone: an icon and a word go with it. */
function statusPill(status, label) {
  const [icon, word] = STATUS[status] ?? STATUS.none;
  return el('span', { class: `status ${status}` }, el('i', { 'aria-hidden': 'true' }, icon), label ?? word);
}

// One tooltip for the whole page: anything with data-tip shows it on hover or focus.
function tipAt(target, x, y) {
  const tip = $('tip');
  tip.textContent = target.dataset.tip;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(window.innerWidth - r.width - 8, Math.max(8, x - r.width / 2))}px`;
  tip.style.top = `${y - r.height - 12 < 60 ? y + 18 : y - r.height - 12}px`;
}
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest?.('[data-tip]');
  if (t) tipAt(t, e.clientX, e.clientY);
  else $('tip').hidden = true;
});
document.addEventListener('mousemove', (e) => {
  const t = e.target.closest?.('[data-tip]');
  if (t && !$('tip').hidden) tipAt(t, e.clientX, e.clientY);
});
document.addEventListener('focusin', (e) => {
  const t = e.target.closest?.('[data-tip]');
  if (!t) return;
  const r = t.getBoundingClientRect();
  tipAt(t, r.left + r.width / 2, r.top);
});
document.addEventListener('focusout', () => ($('tip').hidden = true));

function dashTabs(current) {
  return el('div', { class: 'tabs dash-tabs' },
    el('a', { href: '#/dash/health', class: current === 'health' ? 'on' : '' }, 'System health'),
    el('a', { href: '#/dash/usage', class: current === 'usage' ? 'on' : '' }, 'Usage'),
    el('a', { href: '#/dash/settings', class: current === 'settings' ? 'on' : '' }, 'Settings'));
}

/** A figure: a label, a number, a line under it, and optionally a meter against a limit. */
function tile(label, value, sub, meter) {
  const share = meter ? Math.min(100, pct(meter.used, meter.limit)) : 0;
  const level = share >= 90 ? 'danger' : share >= 70 ? 'warn' : '';
  return el('div', { class: 'tile' },
    el('div', { class: 'tile-label' }, label),
    el('div', { class: 'tile-value' }, value),
    meter && el('div', {
      class: `meter ${level}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': String(meter.limit),
      'aria-valuenow': String(meter.used), 'data-tip': `${fmtPct(pct(meter.used, meter.limit))} of ${meter.label}`, tabindex: '0',
    }, el('span', { 'data-w': String(share) })),
    sub && el('div', { class: 'tile-sub muted small' }, sub));
}
// The meters' widths: set from data-w after mounting (the page's CSP allows no inline styles in markup).
function sizeMeters(root) {
  for (const s of root.querySelectorAll('.meter span[data-w]')) s.style.width = `${Math.max(1, Number(s.dataset.w))}%`;
}

function section(title, ...children) {
  return el('section', { class: 'dash-section' }, el('h2', {}, title), ...children);
}

function smallTable(rows, columns) {
  // columns: [header, (row) => node|text, className?]
  if (!rows?.length) return el('p', { class: 'muted' }, 'None.');
  return el('div', { class: 'grid-wrap flat' }, el('table', { class: 'grid' },
    el('thead', {}, el('tr', {}, columns.map(([h, , cls]) => el('th', { class: cls ?? '' }, h)))),
    el('tbody', {}, rows.map((r) => el('tr', {}, columns.map(([, f, cls]) => el('td', { class: cls ?? '' }, f(r))))))));
}

/** A log timestamp: microseconds since 1970 (BigQuery-style) or a date string, as text. */
function logTime(ts) {
  const n = Number(ts);
  const d = Number.isFinite(n) && n > 1e14 ? new Date(n / 1000) : toDate(ts);
  return Number.isNaN(d.getTime()) ? String(ts ?? '') : when(d.toISOString());
}

const failed = (r) => (r && !r.ok ? errorBox({ message: r.error }) : null);

// ---------------------------------------------------------------------------
// System health

async function renderHealth() {
  const checksBox = el('div', {}, el('p', { class: 'muted' }, 'Loading…'));
  const dbBox = el('div', {}, el('p', { class: 'muted' }, 'Loading…'));
  const supaBox = el('div', {});
  const cfBox = el('div', {}, el('p', { class: 'muted' }, 'Loading…'));
  const stamp = el('span', { class: 'muted small' });
  const runBtn = el('button', { class: 'primary', onclick: runNow }, 'Check now');
  mount($('main'), el('div', { class: 'pad dash' },
    dashTabs('health'),
    el('div', { class: 'dash-head' },
      el('h1', {}, 'System health'),
      el('span', { class: 'grow' }), stamp, runBtn),
    section('External services', checksBox),
    section('Supabase', supaBox, dbBox),
    section('Cloudflare', cfBox)));

  const loadChecks = async () => {
    try {
      const r = await api('health/checks');
      mount(checksBox, checksView(r));
      return r;
    } catch (e) {
      mount(checksBox, errorBox(e));
    }
  };
  const loadRest = () => Promise.all([
    api('health/database').then((r) => { mount(dbBox, databaseView(r)); sizeMeters(dbBox); }, (e) => mount(dbBox, errorBox(e))),
    api('health/supabase').then((r) => mount(supaBox, supabaseView(r)), (e) => mount(supaBox, errorBox(e))),
    api('health/cloudflare').then((r) => { mount(cfBox, cloudflareView(r)); sizeMeters(cfBox); }, (e) => mount(cfBox, errorBox(e))),
  ]);
  // The page re-reads the stored results every minute; the services themselves
  // are only checked on the cron schedule (or with Check now). Say both.
  const load = async () => {
    const [r] = await Promise.all([loadChecks(), loadRest()]);
    const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const checked = r?.installed && r.intervalMin
      ? `Services checked ${everyTextOf(r.intervalMin)}${r.lastRun ? `, last ${ago(r.lastRun)}` : ''} · `
      : '';
    stamp.textContent = `${checked}page reloaded ${time}`;
    stamp.title = 'The page re-reads the latest results every minute. The services are checked on the schedule, or now with Check now.';
  };

  async function runNow() {
    runBtn.disabled = true;
    try {
      const r = await api('health/run', {});
      if (!r.requested) return toast(r.why, 'error');
      toast('Checking every service… results in about 20 seconds.');
      const since = toDate(r.at).getTime();
      for (let i = 0; i < 12; i += 1) {
        await new Promise((ok) => setTimeout(ok, 5000));
        if (!location.hash.startsWith('#/dash/health')) return;
        const c = await loadChecks();
        if (c?.lastRun && toDate(c.lastRun).getTime() >= since) return toast('Checked.');
      }
      toast('No results after a minute: see the edge function’s logs (health-check) in Supabase.', 'error');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      runBtn.disabled = false;
    }
  }

  await load();
  refreshTimer = setInterval(load, 60_000);
}

function everyTextOf(every) {
  return every >= 1440 ? (every === 1440 ? 'once a day' : `every ${Math.round(every / 1440)} days`)
    : every >= 60 ? `every ${every / 60 === 1 ? 'hour' : `${Math.round(every / 60)} hours`}` : `every ${every} minutes`;
}

function checksView(r) {
  if (!r.installed) {
    return el('p', { class: 'note' }, 'No checks on this database yet: apply the migration 20270115000001_health_checks.sql and deploy the health-check function (backoffice/README.md, Dashboard).');
  }
  const counts = { up: 0, slow: 0, down: 0, skipped: 0 };
  for (const c of r.checks) counts[c.status] += 1;
  // Late when a run is overdue by a quarter of the interval (at least 15 minutes).
  const every = r.intervalMin;
  const stale = minutesSince(r.lastRun) > every + Math.max(15, every / 4);
  const everyText = everyTextOf(every);
  const warnings = [
    !r.lastRun && 'No check has run yet. Press Check now, or wait for the schedule.',
    r.lastRun && stale && `The last check ran ${ago(r.lastRun)}, but they run ${everyText}: the schedule has stopped. Check the cron job, pg_net and the health-check function.`,
    r.scheduler?.missing && 'The cron job dineamite-health-check isn’t scheduled on this database.',
    r.scheduler && r.scheduler.active === false && 'The cron job dineamite-health-check is paused.',
    r.scheduler?.failed_7d > 0 && `The cron job failed ${r.scheduler.failed_7d} times in 7 days: ${r.scheduler.last_failure ?? ''}`,
  ].filter(Boolean);

  // The strip: one cell per hour (24) or per day (14), oldest first, ending with the current one.
  // Buckets are the database's (UTC), so the cells are counted in UTC too.
  const byDay = r.history.bucket === 'day';
  const step = byDay ? 86_400_000 : 3_600_000;
  const end = toDate(r.now);
  if (byDay) end.setUTCHours(0, 0, 0, 0);
  else end.setUTCMinutes(0, 0, 0);
  const slots = Array.from({ length: r.history.cells }, (_, i) => new Date(end.getTime() - (r.history.cells - 1 - i) * step));
  const slotLabel = (t) => (byDay
    ? t.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    : t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
  const span = byDay ? `Last ${r.history.cells} days` : 'Last 24 hours';
  const strip = (c) => {
    const by = new Map(c.cells.map((h) => [toDate(h.at).getTime(), h]));
    const bad = c.cells.filter((h) => h.status === 'down').length;
    return el('div', { class: `strip ${byDay ? 'days' : ''}`, role: 'img', 'aria-label': `${span}: ${bad} ${byDay ? 'days' : 'hours'} with a failure` },
      slots.map((t) => {
        const h = by.get(t.getTime());
        const label = slotLabel(t);
        const status = h?.status ?? 'none';
        return el('span', {
          class: `cell ${status}`,
          'data-tip': h ? `${label} · ${STATUS[status][1]} (${h.n} check${h.n > 1 ? 's' : ''})${h.errors ? ` · ${h.errors}` : ''}` : `${label} · no check`,
        });
      }));
  };
  const order = { down: 0, slow: 1, up: 2, skipped: 3 };
  // Services with a problem first, then by name.
  const worst = (s) => Math.min(...r.checks.filter((c) => c.service === s).map((c) => order[c.status]));
  const services = [...new Set(r.checks.map((c) => c.service))].sort((a, b) => worst(a) - worst(b) || a.localeCompare(b));
  return el('div', {},
    el('p', { class: 'summary' },
      counts.down > 0 ? statusPill('down', `${counts.down} down`) : statusPill('up', 'All checked services up'),
      counts.slow > 0 && statusPill('slow', `${counts.slow} slow`),
      el('span', { class: 'muted' }, ` ${counts.up} up · ${counts.skipped} not configured · last check ${ago(r.lastRun)} · scheduled ${everyText}`)),
    warnings.map((w) => el('p', { class: 'warn' }, w)),
    !r.checks.length ? el('p', { class: 'muted' }, 'No results yet.') : el('div', { class: 'grid-wrap flat' }, el('table', { class: 'grid checks' },
      el('thead', {}, el('tr', {},
        el('th', {}, 'Status'), el('th', {}, 'Check'), el('th', {}, span),
        r.history.windows.map((w) => el('th', { class: 'num' }, `Up ${w}`)),
        el('th', { class: 'num' }, 'Time'), el('th', {}, 'Checked'), el('th', {}, 'Error'))),
      el('tbody', {}, services.flatMap((s) => [
        el('tr', { class: 'group' }, el('td', { colspan: '8' }, s)),
        ...r.checks.filter((c) => c.service === s)
          .sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name))
          .map((c) => el('tr', { class: c.status === 'down' ? 'bad' : '' },
            el('td', {}, statusPill(c.status)),
            el('td', {}, c.name),
            el('td', {}, strip(c)),
            c.uptime.map((u) => el('td', { class: 'num' }, fmtPct(u))),
            el('td', { class: 'num', 'data-tip': c.median_ms != null ? `Median over ${r.history.windows[1]}: ${c.median_ms} ms` : null }, c.latency_ms != null ? `${fmtCount(c.latency_ms)} ms` : '—'),
            el('td', { class: 'muted' }, ago(c.checked_at)),
            el('td', { class: `err ${c.status === 'skipped' ? 'muted' : ''}` }, c.error ?? ''))),
      ])))));
}

function supabaseView(r) {
  if (!r.configured) return el('p', { class: 'muted small' }, `Services’ health and error logs: ${r.why}`);
  const services = r.services.ok ? r.services.value : null;
  const counts = r.counts.ok ? r.counts.value : null;
  const totalErrors = counts?.reduce((s, c) => s + Number(c.errors), 0) ?? 0;
  const SOURCES = { postgres_logs: 'Database', edge_logs: 'API gateway (5xx)', function_edge_logs: 'Edge functions (5xx)', auth_logs: 'Auth' };
  return el('div', {},
    el('h3', {}, 'Services (Supabase’s view)'),
    failed(r.services) ?? el('div', { class: 'pills' }, services.map((s) => {
      const st = s.status === 'ACTIVE_HEALTHY' ? 'up' : s.status === 'COMING_UP' ? 'slow' : 'down';
      return el('span', { 'data-tip': s.error ?? s.status, tabindex: '0' }, statusPill(st, s.name));
    })),
    el('h3', {}, 'Errors in the last 24 hours (logs)'),
    failed(r.counts) ?? el('div', { class: 'tiles' },
      tile('Total', fmtCount(totalErrors), totalErrors ? 'database errors, 5xx answers and auth errors' : 'nothing logged'),
      counts.map((c) => tile(SOURCES[c.source] ?? c.source, fmtCount(c.errors)))),
    r.recent.ok && r.recent.value.length > 0 && el('details', {},
      el('summary', {}, `The ${r.recent.value.length} latest`),
      smallTable(r.recent.value, [
        ['When', (e) => logTime(e.timestamp)],
        ['Where', (e) => SOURCES[e.source] ?? e.source],
        ['', (e) => e.severity || e.status || ''],
        ['Message', (e) => el('span', { class: 'err' }, short(`${e.path ? `${e.path} ` : ''}${e.event_message ?? ''}`, 240))],
      ])),
    !r.recent.ok && el('p', { class: 'muted small' }, `Latest errors unavailable: ${r.recent.error}`));
}

function databaseView(d) {
  const cacheHit = pct(Number(d.stats.hits), Number(d.stats.hits) + Number(d.stats.reads));
  const rollbackShare = pct(Number(d.stats.rollbacks), Number(d.stats.commits) + Number(d.stats.rollbacks));
  const cronFailed = d.cron?.reduce((s, j) => s + j.failed_24h, 0) ?? 0;
  const since = d.stats.stats_reset ? `since ${when(d.stats.stats_reset)}` : 'since the server started';
  return el('div', {},
    el('h3', {}, 'Database'),
    el('div', { class: 'tiles' },
      tile('Database size', fmtBytes(d.size), `of ${fmtBytes(d.limits.db)} (${d.limits.label})`, { used: d.size, limit: d.limits.db, label: fmtBytes(d.limits.db) }),
      d.storage && tile('File storage', fmtBytes(d.storage.bytes), `${fmtCount(d.storage.objects)} files, of ${fmtBytes(d.limits.storage)}`, { used: Number(d.storage.bytes), limit: d.limits.storage, label: fmtBytes(d.limits.storage) }),
      tile('Connections', `${d.connections.total} / ${d.connections.max}`,
        `${d.connections.active} active · ${d.connections.idle} idle${d.connections.idle_in_tx ? ` · ${d.connections.idle_in_tx} idle in a transaction` : ''}`,
        { used: d.connections.total, limit: d.connections.max, label: `${d.connections.max} connections` }),
      tile('Cache hit rate', fmtPct(cacheHit), cacheHit < 99 ? 'below 99%: the database reads from disk often' : `reads served from memory, ${since}`),
      tile('Rolled back', fmtPct(rollbackShare), `${fmtCount(d.stats.rollbacks)} of ${fmtCount(Number(d.stats.commits) + Number(d.stats.rollbacks))} transactions`),
      tile('Deadlocks', fmtCount(d.stats.deadlocks), `${fmtCount(d.stats.temp_files)} temp files (${fmtBytes(d.stats.temp_bytes)})`),
      d.cron && tile('Scheduled jobs', `${d.cron.length}`, cronFailed ? `${cronFailed} failed runs in 24 h` : 'no failed run in 24 h'),
      d.http && tile('Calls out (pg_net)', fmtCount(d.http.total), `${fmtCount(d.http.failed)} failed, last ~6 hours`),
      tile('Sign-ups', fmtCount(d.users), 'accounts in auth.users')),
    d.slowNow.length > 0 && [el('h3', {}, 'Running for more than 30 seconds now'),
      smallTable(d.slowNow, [['Seconds', (q) => fmtCount(q.seconds), 'num'], ['Role', (q) => q.role], ['App', (q) => q.app], ['State', (q) => q.state], ['Query', (q) => el('code', {}, q.query)]])],
    d.cron && [el('h3', {}, 'Scheduled jobs (pg_cron), last 24 hours'),
      smallTable(d.cron, [
        ['', (j) => statusPill(!j.active ? 'skipped' : j.failed_24h ? 'down' : j.last_status ? 'up' : 'none', !j.active ? 'Paused' : j.failed_24h ? 'Failed' : j.last_status ? 'OK' : 'Not run')],
        ['Job', (j) => el('code', {}, j.job)], ['Schedule', (j) => el('code', {}, j.schedule)],
        ['Runs', (j) => fmtCount(j.runs_24h), 'num'], ['Failed', (j) => fmtCount(j.failed_24h), 'num'],
        ['Last run', (j) => ago(j.last_run)], ['Last error', (j) => el('span', { class: 'err' }, short(j.last_error ?? '', 200))],
      ])],
    d.http?.failures.length > 0 && [el('h3', {}, 'Failed calls out (pg_net)'),
      smallTable(d.http.failures, [['When', (f) => when(f.created)], ['Status', (f) => f.status_code ?? '—', 'num'], ['Error', (f) => el('span', { class: 'err' }, short(f.error ?? '', 240))]])],
    el('h3', {}, 'Heaviest queries (total time)'),
    d.statements ? smallTable(d.statements, [
      ['Total', (q) => `${fmtCount(Math.round(q.total_ms / 1000))} s`, 'num'], ['Calls', (q) => fmtCount(q.calls), 'num'],
      ['Mean', (q) => `${q.mean_ms} ms`, 'num'], ['Query', (q) => el('code', {}, q.query)],
    ]) : el('p', { class: 'muted small' }, d.statementsMissing ? 'pg_stat_statements isn’t installed on this database.' : 'pg_stat_statements couldn’t be read.'),
    el('h3', {}, 'Largest tables'),
    smallTable(d.tables, [
      ['Table', (t) => el('a', { href: tableHash(t.table.replace(/^public\./, '')) }, t.table)], ['Size', (t) => fmtBytes(t.bytes), 'num'],
      ['Rows', (t) => fmtCount(t.rows), 'num'], ['Dead rows', (t) => fmtCount(t.dead), 'num'], ['Vacuumed', (t) => ago(t.vacuumed)],
    ]));
}

/** A deployment's state in words: its last stage (queued, initialize, clone_repo, build, deploy) and how it went. */
function pagesLabel(d) {
  if (d.status === 'success') return d.stage === 'deploy' ? 'Deployed' : `${d.stage} done`;
  if (d.status === 'failure') return `Failed (${d.stage})`;
  if (d.status === 'canceled') return 'Canceled';
  if (d.stage === 'queued') return 'Queued';
  return `In progress (${d.stage})`;
}
const PAGES_STATUS = { success: 'up', failure: 'down', canceled: 'skipped', active: 'slow', idle: 'slow' };

function cloudflareView(r) {
  if (!r.configured) return el('p', { class: 'muted small' }, r.why);
  const r2 = r.r2.ok ? r.r2.value : null;
  const pages = r.pages.ok ? r.pages.value : null;
  const weekErrors = r2?.days.reduce((s, d) => s + d.errors, 0) ?? 0;
  return el('div', {},
    el('h3', {}, `Photos (R2: ${r2?.bucket ?? ''})`),
    failed(r.r2) ?? [
      el('div', { class: 'tiles' },
        tile('Stored', r2.storage ? fmtBytes(r2.storage.bytes) : '?', r2.storage ? `${fmtCount(r2.storage.objects)} photos, of ${fmtBytes(r2.limits.storageBytes)} free` : 'no measure yet',
          r2.storage && { used: r2.storage.bytes, limit: r2.limits.storageBytes, label: 'the 10 GB free' }),
        tile('Writes this month (Class A)', fmtCount(r2.month.classA), `of ${fmtCount(r2.limits.classA)} free, whole account`, { used: r2.month.classA, limit: r2.limits.classA, label: '1M free' }),
        tile('Reads this month (Class B)', fmtCount(r2.month.classB), `of ${fmtCount(r2.limits.classB)} free, whole account`, { used: r2.month.classB, limit: r2.limits.classB, label: '10M free' }),
        tile('Failed requests, 7 days', fmtCount(weekErrors), weekErrors ? r2.failures.map((f) => `${f.requests} ${f.action} (${f.status})`).join(', ') : 'none')),
      r2.days.length > 0 && barChart(r2.days.map((d) => ({ start: d.date, n: d.requests, extra: d.errors ? `${d.errors} failed` : null })), {
        bucket: 'day', what: 'requests', title: 'Requests to the bucket per day (7 days)',
      }),
    ],
    el('h3', {}, `Web app (Pages: ${pages?.project ?? ''})`),
    failed(r.pages) ?? [
      el('p', { class: 'muted small' }, pages.domains.join(' · '), pages.productionBranch && ` · production from ${pages.productionBranch}`),
      smallTable(pages.deployments, [
        ['', (d) => statusPill(PAGES_STATUS[d.status] ?? 'none', pagesLabel(d))],
        ['Where', (d) => d.environment], ['Branch', (d) => d.branch ?? ''],
        ['Commit', (d) => el('span', {}, d.commit && el('code', {}, d.commit), ' ', short(d.message ?? '', 70))],
        ['When', (d) => ago(d.created)], ['', (d) => el('a', { href: d.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open')],
      ]),
    ]);
}

// ---------------------------------------------------------------------------
// Bar chart (one series): SVG, thin bars with rounded tops, a hover tooltip per
// bar (the whole column is the target), and the numbers in a table under it.

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs ?? {})) if (v != null) node.setAttribute(k, v);
  for (const c of children.flat(Infinity)) if (c != null && c !== false) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return node;
}

const parseDay = (s) => new Date(`${s}T12:00:00`);
function bucketLabel(start, bucket, long = false) {
  const d = parseDay(start);
  if (bucket === 'month') return d.toLocaleDateString('en-GB', { month: long ? 'long' : 'short', year: 'numeric' });
  if (bucket === 'week') return `${long ? 'Week of ' : ''}${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(long ? { year: 'numeric' } : {}) })}`;
  return d.toLocaleDateString('en-GB', { ...(long ? { weekday: 'short' } : {}), day: 'numeric', month: 'short', ...(long ? { year: 'numeric' } : {}) });
}

/** Round numbers for the axis: 0 and up to 4 steps of 1, 2 or 5 × 10^n. */
function niceTicks(max) {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw));
  const ticks = [];
  for (let v = 0; v < max + step; v += step) ticks.push(v);
  return ticks;
}

function barChart(series, { bucket, what, title }) {
  const W = 1200;
  const H = 240;
  const pad = { l: 44, r: 8, t: 12, b: 28 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const max = Math.max(0, ...series.map((p) => p.n));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const slot = plotW / Math.max(1, series.length);
  const barW = Math.max(1, Math.min(24, slot - 2));
  const y = (v) => pad.t + plotH - (v / top) * plotH;
  const every = Math.ceil(series.length / Math.max(1, Math.floor(plotW / 70)));
  const bar = (x, h) => {
    if (h <= 0) return null;
    const r = Math.min(4, barW / 2, h);
    const yTop = pad.t + plotH - h;
    return svg('path', {
      class: 'bar',
      d: `M${x},${pad.t + plotH} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${pad.t + plotH} Z`,
    });
  };
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `${title}: ${series.length} bars, highest ${fmtCount(max)}` },
    ticks.map((t) => svg('g', {},
      svg('line', { class: t === 0 ? 'axis' : 'gridline', x1: pad.l, x2: W - pad.r, y1: y(t), y2: y(t) }),
      svg('text', { class: 'tick', x: pad.l - 6, y: y(t) + 4, 'text-anchor': 'end' }, fmtCount(t)))),
    series.map((p, i) => {
      const x = pad.l + i * slot + (slot - barW) / 2;
      const tip = `${bucketLabel(p.start, bucket, true)}: ${fmtCount(p.n)} ${what}${p.extra ? ` · ${p.extra}` : ''}`;
      return svg('g', { class: 'col', 'data-tip': tip, tabindex: '0' },
        svg('rect', { class: 'hit', x: pad.l + i * slot, y: pad.t, width: slot, height: plotH }),
        bar(x, (p.n / top) * plotH),
        i % every === 0 && svg('text', { class: 'tick', x: x + barW / 2, y: H - 8, 'text-anchor': 'middle' }, bucketLabel(p.start, bucket)));
    }));
  return el('figure', { class: 'chart-fig' },
    el('figcaption', {}, title),
    chart,
    el('details', {}, el('summary', {}, 'Table'),
      smallTable(series, [[bucket === 'month' ? 'Month' : bucket === 'week' ? 'Week' : 'Day', (p) => bucketLabel(p.start, bucket, true)], [what[0].toUpperCase() + what.slice(1), (p) => fmtCount(p.n), 'num']])));
}

// ---------------------------------------------------------------------------
// Usage

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDay(d); };
const PRESETS = [
  ['7 days', () => ({ from: daysAgo(6), to: '', bucket: 'day' })],
  ['30 days', () => ({ from: daysAgo(29), to: '', bucket: 'day' })],
  ['90 days', () => ({ from: daysAgo(89), to: '', bucket: 'week' })],
  ['12 months', () => ({ from: daysAgo(364), to: '', bucket: 'month' })],
  ['All time', () => ({ from: '', to: '', bucket: 'month' })],
];
const usageState = { preset: '30 days', ...PRESETS[1][1]() };

function delta(now, before) {
  if (!before && !now) return 'none in the period before either';
  if (!before) return `none in the period before`;
  const d = Math.round(pct(now - before, before));
  return `${d > 0 ? '+' : ''}${d}% on the period before (${fmtCount(before)})`;
}

async function renderUsage() {
  const out = el('div', {}, el('p', { class: 'muted' }, 'Loading…'));
  const fromIn = el('input', { type: 'date', value: usageState.from });
  const toIn = el('input', { type: 'date', value: usageState.to });
  const stepIn = el('select', {}, ['day', 'week', 'month'].map((b) => el('option', { value: b }, `per ${b}`)));
  stepIn.value = usageState.bucket;
  const presets = el('div', { class: 'segmented' }, PRESETS.map(([label, make]) => el('button', {
    class: usageState.preset === label ? 'on' : '',
    onclick: () => { Object.assign(usageState, make(), { preset: label }); renderUsage(); },
  }, label)));
  const custom = () => {
    Object.assign(usageState, { from: fromIn.value, to: toIn.value, bucket: stepIn.value, preset: null });
    renderUsage();
  };
  for (const i of [fromIn, toIn, stepIn]) i.addEventListener('change', custom);

  mount($('main'), el('div', { class: 'pad dash' },
    dashTabs('usage'),
    el('div', { class: 'dash-head' }, el('h1', {}, 'Usage')),
    el('div', { class: 'toolbar filters' }, presets,
      el('label', {}, 'From ', fromIn), el('label', {}, 'to ', toIn), stepIn),
    out));

  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const u = await api('usage', { from: usageState.from, to: usageState.to, bucket: usageState.bucket, tz });
    fromIn.value = u.from;
    toIn.value = u.to;
    const t = u.totals;
    const excluded = [
      t.test && `${fmtCount(t.test)} test account${t.test > 1 ? 's' : ''}`,
      t.admin && `${fmtCount(t.admin)} catalogue admin${t.admin > 1 ? 's' : ''}`,
      t.listed && `${fmtCount(t.listed)} listed as dev accounts in Settings`,
    ].filter(Boolean);
    const period = `${bucketLabel(u.from, 'day', true)} – ${bucketLabel(u.to, 'day', true)}`;
    mount(out,
      el('div', { class: 'tiles hero' },
        tile('Accounts', fmtCount(t.accounts), `${fmtCount(t.onboarded)} finished onboarding${t.anonymous ? ` · ${fmtCount(t.anonymous)} anonymous` : ''}`),
        tile('Households', fmtCount(t.households), `${fmtCount(t.shared_households)} with 2 or more people`),
        tile('New accounts', fmtCount(u.accounts.total), delta(u.accounts.total, u.accounts.previous)),
        tile('New households', fmtCount(u.households.total), delta(u.households.total, u.households.previous))),
      el('p', { class: 'muted small' },
        `Totals are all time; “new” counts are for ${period} (${u.tz}). `,
        excluded.length ? `Left out as dev accounts: ${excluded.join(', ')}` : 'No dev account left out',
        t.dev_households ? `, and the ${fmtCount(t.dev_households)} household${t.dev_households > 1 ? 's' : ''} they own.` : '.',
        !u.devRules.emails && !u.devRules.domains && [' Add your own emails under ', el('a', { href: '#/dash/settings' }, 'Settings'), ' to leave them out too.']),
      barChart(u.accounts.series, { bucket: u.bucket, what: 'new accounts', title: `New accounts per ${u.bucket}` }),
      barChart(u.households.series, { bucket: u.bucket, what: 'new households', title: `New households per ${u.bucket}` }),
      u.bucket !== 'day' && el('p', { class: 'muted small' }, `The first and last ${u.bucket} can be partial: only days from ${u.from} to ${u.to} are counted.`));
  } catch (e) {
    mount(out, errorBox(e));
  }
}

// ---------------------------------------------------------------------------
// Dashboard settings: tokens (kept in the Keychain, never sent back here) and
// the rest (kept in backoffice/settings.local.json).

async function renderSettings() {
  const s = await api('settings');
  const where = s.store === 'keychain' ? 'your macOS Keychain' : 'backoffice/secrets.local.json (readable by you only)';
  const source = (f) => (f.source === 'env' ? el('span', { class: 'chip' }, 'from .env') : f.source === 'settings' ? el('span', { class: 'chip edit' }, 'saved') : el('span', { class: 'chip' }, 'not set'));

  const save = async (changes, done = 'Saved.') => {
    try {
      await api('settings', { changes });
      toast(done);
      renderSettings();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  // A token: a password field to set or replace it, and Remove. The saved value never comes back to the page.
  const tokenRow = (key, label, help) => {
    const f = s[key];
    const input = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: f.set ? `Saved, ends ${f.hint}. Paste a new one to replace it.` : 'Paste the token' });
    return el('div', { class: 'setting' },
      el('label', {}, el('b', {}, label), source(f)),
      el('div', { class: 'setting-input' }, input,
        el('button', { class: 'primary', onclick: () => input.value.trim() ? save({ [key]: input.value.trim() }) : toast('Paste a token first.', 'error') }, f.set ? 'Replace' : 'Save'),
        f.source === 'settings' && el('button', { onclick: () => save({ [key]: null }, 'Removed.') }, 'Remove')),
      el('p', { class: 'muted small' }, help));
  };
  const textRow = (key, label, help, opts = {}) => {
    const f = s[key];
    const input = opts.options
      ? el('select', {}, opts.options.map((o) => el('option', { value: o }, o)))
      : el('input', { value: f.value ?? '', placeholder: opts.placeholder ?? '', spellcheck: 'false' });
    if (opts.options) input.value = f.value ?? opts.options[0];
    return el('div', { class: 'setting' },
      el('label', {}, el('b', {}, label), source(f)),
      el('div', { class: 'setting-input' }, input,
        el('button', { class: 'primary', onclick: () => (input.value.trim() ? save({ [key]: input.value }) : save({ [key]: null }, 'Cleared.')) }, 'Save'),
        f.source === 'settings' && el('button', { onclick: () => save({ [key]: null }, 'Cleared.') }, 'Reset')),
      el('p', { class: 'muted small' }, help));
  };

  mount($('main'), el('div', { class: 'pad dash settings' },
    dashTabs('settings'),
    el('div', { class: 'dash-head' }, el('h1', {}, 'Settings')),
    el('p', { class: 'muted' }, `For the dashboard. Tokens are kept in ${where}, never in the repository or the database, and never sent back to this page. The rest is kept in backoffice/settings.local.json (not in git). A value set here wins over .env.`),
    section('Supabase',
      tokenRow('supabaseAccessToken', 'Access token',
        'For the services’ health and the error logs. Create it under supabase.com › Account › Access Tokens: limited to this project, with only Project settings: Read only and Logs: Read only, and an expiry date.'),
      textRow('supabasePlan', 'Plan', 'The limits the database and file storage sizes are measured against.', { options: ['free', 'pro'] })),
    section('Cloudflare',
      tokenRow('cloudflareApiToken', 'API token',
        'Create it under Cloudflare › My Profile › API Tokens › Create Custom Token, with only Account › Account Analytics: Read and Account › Cloudflare Pages: Read, for your account only.'),
      textRow('cloudflareAccountId', 'Account ID', 'On the Cloudflare dashboard’s account home (32 characters).', { placeholder: '32 hexadecimal characters' }),
      textRow('cloudflarePagesProject', 'Pages project', 'Empty: dineamite.', { placeholder: 'dineamite' }),
      textRow('r2Bucket', 'Photo bucket (R2)', 'Empty: dineamite-photos.', { placeholder: 'dineamite-photos' })),
    section('Usage',
      textRow('devEmails', 'Dev accounts', 'Your own accounts, left out of the counts (with test accounts and catalogue admins): emails, or @domain for a whole domain, separated by commas.', { placeholder: 'me@example.com, @mycompany.com' }))));
}

// ---------------------------------------------------------------------------
// Changes: the audit file, with undo for updates

async function renderChanges() {
  const entries = await api('audit');
  const undo = async (entry) => {
    await confirmWrite({
      title: `Undo the change to ${entry.table}`,
      preview: () => api(`audit/${entry.id}/revert`, {}),
      apply: () => api(`audit/${entry.id}/revert`, { commit: true }),
      describe: (r) => diffTable(r.changed.map((c) => [c, r.before[c], r.after[c]])),
      done: () => { toast('Undone.'); renderChanges(); },
    });
  };
  mount($('main'), el('div', { class: 'pad' },
    el('h1', {}, 'Changes'),
    el('p', { class: 'muted' }, 'Every change made from this back office to this database, newest first. Kept in backoffice/audit.jsonl on this computer.'),
    !entries.length && el('p', { class: 'muted' }, 'No changes yet.'),
    entries.map((e) => el('section', { class: 'card change' },
      el('div', { class: 'change-head' },
        el('span', { class: `chip ${e.op === 'delete' ? 'danger' : 'edit'}` }, e.revertOf ? 'undo' : e.op),
        e.op === 'account'
          ? el('a', { href: `#/accounts/${e.key.user_id}` }, `account ${e.key.user_id}`)
          : el('a', { href: tableHash(e.table, e.key ? Object.entries(e.key).map(([column, value]) => ({ column, op: 'eq', value: String(value) })) : []) },
            `${e.table} ${e.key ? Object.values(e.key).join(' / ') : ''}`),
        el('span', { class: 'muted small' }, when(e.at)),
        el('span', { class: 'grow' }),
        e.op === 'update' && state.meta.writes && el('button', { onclick: () => undo(e) }, 'Undo')),
      e.note && el('p', {}, e.note),
      e.op === 'update' && diffTable(Object.keys(e.after).map((c) => [c, e.before[c], e.after[c]])),
      e.op === 'delete' && el('details', {}, el('summary', {}, 'The deleted row'), el('pre', {}, JSON.stringify(e.before, null, 2))),
      e.op === 'insert' && el('details', {}, el('summary', {}, 'The new row'), el('pre', {}, JSON.stringify(e.after, null, 2))),
      e.effects?.length > 0 && effectsList(e.effects)))));
}

// ---------------------------------------------------------------------------

async function boot() {
  if (!TOKEN) {
    mount($('main'), el('div', { class: 'pad' }, el('h1', {}, 'Open the address the server printed'),
      el('p', { class: 'muted' }, 'Run npm start in backoffice/, then open the http://localhost:…/#token=… address it prints.')));
    return;
  }
  try {
    state.meta = await api('meta');
  } catch (e) {
    mount($('main'), el('div', { class: 'pad' }, errorBox(e)));
    return;
  }
  renderEnv();
  window.addEventListener('hashchange', route);
  window.addEventListener('keydown', (e) => e.key === 'Escape' && !$('dialog').open && closePanel());
  route();
}

boot();
