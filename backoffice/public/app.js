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
// State and routing: #/t/<table>, #/accounts, #/accounts/<id>, #/sql, #/changes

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
  const { parts, params } = parseHash();
  renderNav(parts[0]);
  renderSide(parts[0] === 't' ? parts[1] : null);
  const main = $('main');
  try {
    if (parts[0] === 't' && parts[1]) {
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
