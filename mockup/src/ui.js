/* BlueBanquise UI mockup — views and components (vanilla JS, Cosmos look). */

/* ── Icons (lucide paths) ──────────────────────────────────────────────── */

const ICONS = {
  'layout-dashboard': '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  server: '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
  cpu: '<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>',
  bell: '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
  'file-text': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8M16 13H8M16 17H8"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  sliders: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  'check-circle': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  'alert-triangle': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  'x-circle': '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
  'help-circle': '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  activity: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
  next: '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" x2="19" y1="5" y2="19"/>',
  clapper: '<path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9M12.4 3.4l3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  thermometer: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65M22 12.65l-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  'volume-x': '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="m22 9-6 6M16 9l6 6"/>',
  'panel-left': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'circle-pause': '<circle cx="12" cy="12" r="10"/><path d="M10 15V9M14 15V9"/>',
  'circle-play': '<circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  network: '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3M12 12V8"/>',
  snow: '<path d="M2 12h20M12 2v20M20 16l-4-4 4-4M4 8l4 4-4 4M16 4l-4 4-4-4M8 20l4-4 4 4"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
};

const ic = (n, s = 16, cls = '') =>
  `<svg class="ic ${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

/* ── Shared pieces ─────────────────────────────────────────────────────── */

const ST = {
  ok: ['b-ok', 'check-circle', 'OK'],
  error: ['b-err', 'x-circle', 'Error'],
  maintenance: ['b-maint', 'wrench', 'Maintenance'],
  unknown: ['b-unk', 'help-circle', 'Unknown'],
};
const stBadge = (st, label) => {
  const [c, i, l] = ST[st] || ST.unknown;
  return `<span class="badge ${c}">${ic(i, 13)}${esc(label || l)}</span>`;
};
const SEV = {
  critical: ['b-err', 'x-circle', 'Critical'],
  warning: ['b-warn', 'alert-triangle', 'Warning'],
  info: ['b-maint', 'info', 'Info'],
};
const sevBadge = (s) => `<span class="badge ${SEV[s][0]}">${ic(SEV[s][1], 13)}${SEV[s][2]}</span>`;
const canAct = () => S.role !== 'viewer';
const lockAttr = () => (canAct() ? '' : 'disabled data-tip="Operator level needed"');
const hostLink = (n) => (n ? (canAct() ? `<a class="mono" href="#/hosts/${n}">${n}</a>` : `<span class="mono">${n}</span>`) : '<span class="muted">cluster</span>');

function slurmBadge(h) {
  const st = slState(h);
  const c = { idle: 'b-ok', mix: 'b-brand', alloc: 'b-brand', drain: 'b-warn', down: 'b-err' }[st];
  return `<span class="badge ${c}">${esc(slText(h))}</span>`;
}

function powerBadge(h) {
  if (isStale('operation')) return '<span class="badge b-unk">old data</span>';
  if (h.pw.state === 'on') return `<span class="badge b-ok">${ic('power', 13)}on</span>`;
  if (h.pw.state === 'off') return `<span class="badge">${ic('power', 13)}off</span>`;
  return `<span class="badge b-err">${ic('x-circle', 13)}BMC error</span>`;
}

function hostAlerts(n) {
  return S.alertsNow.filter((a) => a.host === n);
}

/* ── Tooltip ───────────────────────────────────────────────────────────── */

const tipEl = $('#tooltip');
let tipOwner = null;
function showTip(html, x, y) {
  tipEl.innerHTML = html;
  tipEl.classList.add('on');
  placeTip(x, y);
}
function placeTip(x, y) {
  const r = tipEl.getBoundingClientRect();
  let left = x + 16;
  let top = y + 16;
  if (left + r.width > innerWidth - 8) left = x - r.width - 16;
  if (top + r.height > innerHeight - 8) top = y - r.height - 16;
  tipEl.style.left = `${Math.max(8, left)}px`;
  tipEl.style.top = `${Math.max(8, top)}px`;
}
function hideTip() {
  tipEl.classList.remove('on');
  tipOwner = null;
}
document.addEventListener('mouseover', (e) => {
  const c = e.target.closest('[data-h]');
  if (c) {
    tipOwner = c;
    showTip(hostTip(c.dataset.h), e.clientX, e.clientY);
    return;
  }
  const t = e.target.closest('[data-tip]');
  if (t) {
    tipOwner = t;
    showTip(esc(t.dataset.tip), e.clientX, e.clientY);
  }
});
document.addEventListener('mousemove', (e) => tipOwner && placeTip(e.clientX, e.clientY));
document.addEventListener('mouseout', (e) => {
  if (tipOwner && !tipOwner.contains(e.relatedTarget)) hideTip();
});

function hostTip(n) {
  const h = H(n);
  if (!h) return '';
  const al = hostAlerts(n).filter((a) => a.state === 'firing');
  const sup = supState(h);
  const supTxt = h.sup.maint
    ? esc(h.sup.maint.reason)
    : !h.sup.probed
      ? 'never probed'
      : h.sup.failed.length
        ? esc(h.sup.failed.join(', '))
        : h.sup.latched
          ? 'error not acknowledged'
          : `probed ${ago(h.sup.last)}`;
  return `<div class="tt-h"><b>${n}</b>${stBadge(fedState(h))}</div>
  <div class="tt-r"><span>Supervision</span><span>${stBadge(sup)} <span class="muted">${supTxt}</span></span></div>
  <div class="tt-r"><span>Operation</span><span>${powerBadge(h)}${h.pw.state === 'bmc' ? ` <span class="muted">${esc(h.pw.text)}</span>` : ''}</span></div>
  ${h.sl ? `<div class="tt-r"><span>Slurm</span><span>${slurmBadge(h)} <span class="muted">${h.sl.drain || h.sl.down ? esc(h.sl.reason) : `${h.sl.alloc}/${h.sl.cpus} CPUs`}</span></span></div>` : ''}
  <div class="tt-r"><span>Alerts</span><span>${al.length ? al.map((a) => `${sevBadge(a.sev)} <span class="muted">${a.name}</span>`).join('<br>') : '<span class="muted">none</span>'}</span></div>
  <div class="tt-f">${h.g.id} · ${h.g.hw} · rack ${h.rack}${canAct() ? ' · click to open' : ' · host pages need the operator level'}</div>`;
}

/* ── Line chart (single series, crosshair + tooltip) ───────────────────── */

let chartSeq = 0;
class LineChart {
  constructor(el, o = {}) {
    this.el = el;
    this.o = { h: 160, axis: true, fmt: (v) => v.toFixed(0), unit: '', min: null, max: null, label: '', ...o };
    this.id = `lg${++chartSeq}`;
    el.classList.add('lc');
    el.innerHTML = `<svg height="${this.o.h}"></svg><div class="lc-dot"></div>`;
    this.svg = el.firstChild;
    this.dot = el.lastChild;
    this.vals = [];
    this.times = [];
    this.hover = null;
    this.ro = new ResizeObserver(() => this.draw());
    this.ro.observe(el);
    el.addEventListener('mousemove', (e) => {
      const r = el.getBoundingClientRect();
      const g = this.geo;
      if (!g) return;
      const i = clamp(Math.round(((e.clientX - r.left - g.l) / g.w) * (this.vals.length - 1)), 0, this.vals.length - 1);
      this.hover = i;
      this.draw();
      tipOwner = el;
      showTip(
        `<div class="tt-h"><b style="font-family:var(--font)">${esc(this.o.label)}</b></div><div class="big" style="font-size:18px">${this.o.fmt(this.vals[i])}<small> ${esc(this.o.unit)}</small></div><div class="tt-f">${this.times[i] ? fmtTime(this.times[i]) : ''}</div>`,
        e.clientX,
        e.clientY,
      );
    });
    el.addEventListener('mouseleave', () => {
      this.hover = null;
      this.draw();
      hideTip();
    });
  }
  set(vals, times = []) {
    this.vals = vals;
    this.times = times;
    if (this.hover !== null) this.hover = Math.min(this.hover, vals.length - 1);
    this.draw();
  }
  draw() {
    const W = this.el.clientWidth;
    const Hh = this.o.h;
    const v = this.vals;
    if (!W || v.length < 2) return;
    const ax = this.o.axis;
    const l = ax ? 40 : 1;
    const r = ax ? 6 : 1;
    const t = 6;
    const b = ax ? 20 : 2;
    const w = W - l - r;
    const hh = Hh - t - b;
    let mn = this.o.min ?? Math.min(...v);
    let mx = this.o.max ?? Math.max(...v);
    if (this.o.min === null) {
      const span = mx - mn || 1;
      mn -= span * 0.25;
      mx += span * 0.15;
    }
    if (mx === mn) mx = mn + 1;
    this.geo = { l, w };
    const X = (i) => l + (i / (v.length - 1)) * w;
    const Y = (x) => t + hh - ((x - mn) / (mx - mn)) * hh;
    const pts = v.map((x, i) => `${X(i).toFixed(1)},${Y(x).toFixed(1)}`);
    let s = `<defs><linearGradient id="${this.id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--chart)" stop-opacity=".22"/><stop offset="1" stop-color="var(--chart)" stop-opacity="0"/></linearGradient></defs>`;
    if (ax) {
      for (let k = 0; k <= 3; k++) {
        const val = mn + ((mx - mn) * k) / 3;
        const y = Y(val);
        s += `<line x1="${l}" x2="${W - r}" y1="${y}" y2="${y}" stroke="var(--grid)" stroke-width="1"/><text class="ax" x="${l - 8}" y="${y + 3.5}" text-anchor="end">${this.o.fmt(val)}</text>`;
      }
      if (this.times.length) {
        for (const k of [0, 0.5, 1]) {
          const i = Math.round(k * (v.length - 1));
          s += `<text class="ax" x="${X(i)}" y="${Hh - 4}" text-anchor="${k === 0 ? 'start' : k === 1 ? 'end' : 'middle'}">${k === 1 ? 'now' : `-${Math.round((this.times[v.length - 1] - this.times[i]) / 60000)} min`}</text>`;
        }
      }
    }
    s += `<path d="M${pts[0]} L${pts.join(' L')} L${X(v.length - 1)},${t + hh} L${l},${t + hh} Z" fill="url(#${this.id})"/>`;
    s += `<path d="M${pts.join(' L')}" fill="none" stroke="var(--chart)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const hi = this.hover ?? v.length - 1;
    if (this.hover !== null) s += `<line x1="${X(hi)}" x2="${X(hi)}" y1="${t}" y2="${t + hh}" stroke="var(--border-2)" stroke-width="1"/>`;
    this.svg.innerHTML = s;
    this.svg.setAttribute('height', Hh);
    this.dot.style.display = 'block';
    this.dot.style.left = `${X(hi)}px`;
    this.dot.style.top = `${Y(v[hi])}px`;
  }
  destroy() {
    this.ro.disconnect();
  }
}

/* ── Cluster map ───────────────────────────────────────────────────────── */

const LAYERS = {
  fed: { label: 'Federated', cls: (h) => ({ ok: 's-ok', error: 's-err', maintenance: 's-maint', unknown: 's-unk' })[fedState(h)] },
  sup: { label: 'Supervision', cls: (h) => ({ ok: 's-ok', error: 's-err', maintenance: 's-maint', unknown: 's-unk' })[supState(h)] },
  power: { label: 'Power', cls: (h) => (isStale('operation') ? 's-unk' : { on: 's-ok', off: 's-off', bmc: 's-err', unknown: 's-unk' }[h.pw.state]) },
  slurm: { label: 'Slurm', cls: (h) => (h.sl ? `sl-${slState(h)}` : 's-none') },
  alerts: {
    label: 'Alerts',
    cls: (h) => {
      const f = hostAlerts(h.name).filter((a) => a.state === 'firing');
      return f.some((a) => a.sev === 'critical') ? 's-err' : f.some((a) => a.sev === 'warning') ? 's-warn' : 's-none';
    },
  },
};

const LEGENDS = {
  fed: [['s-ok', 'OK'], ['s-err', 'Error'], ['s-maint', 'Maintenance'], ['s-unk', 'Unknown or old data']],
  sup: [['s-ok', 'OK'], ['s-err', 'Error'], ['s-maint', 'Maintenance'], ['s-unk', 'Never probed']],
  power: [['s-ok', 'On'], ['s-off', 'Off'], ['s-err', 'BMC error'], ['s-unk', 'Unknown or old data']],
  slurm: [['sl-idle', 'Idle'], ['sl-mix', 'Mixed'], ['sl-alloc', 'Allocated'], ['sl-drain', 'Drained'], ['sl-down', 'Down'], ['s-none', 'Not a Slurm node']],
  alerts: [['s-err', 'Critical'], ['s-warn', 'Warning'], ['s-none', 'No alert']],
};

function ClusterMap(el, { layer = 'fed', groups = GROUPS, legendEl = null }) {
  el.innerHTML = `<div class="map-wrap ${canAct() ? '' : 'no-host'}">${groups
    .map(
      (g) => `<div class="grp ${g.big ? '' : 'small'}" data-g="${g.id}">
        <div class="grp-h"><b>${g.label}</b><span class="mono">${g.id} · ${g.hosts.length}</span><span class="grp-c"></span></div>
        <div class="cells" style="${g.big ? '' : `grid-template-columns:repeat(${Math.min(g.hosts.length, 13)},14px)`}">${g.hosts
          .map((n) => `<div class="cell" data-h="${n}"></div>`)
          .join('')}</div></div>`,
    )
    .join('')}</div>`;
  const cells = $$('.cell', el).map((c) => [H(c.dataset.h), c]);
  const grpC = new Map($$('.grp', el).map((g) => [g.dataset.g, $('.grp-c', g)]));
  el.addEventListener('click', (e) => {
    const c = e.target.closest('.cell');
    if (!c) return;
    if (!canAct()) {
      UI.toast({ tone: 'warn', icon: 'lock', title: 'Operator level needed', body: 'Viewers see the overview and the map. Host pages need the operator level, as in the BlueBanquise packs.' });
      return;
    }
    location.hash = `#/hosts/${c.dataset.h}`;
  });
  const api = {
    layer,
    update() {
      const now = Date.now();
      const counts = {};
      const perGroup = new Map();
      for (const [h, c] of cells) {
        const base = LAYERS[api.layer].cls(h);
        counts[base] = (counts[base] || 0) + 1;
        const k = `${h.g.id}|${base}`;
        perGroup.set(k, (perGroup.get(k) || 0) + 1);
        const cls = `cell ${base}${api.layer === 'fed' && hasHiddenErr(h) ? ' has-err' : ''}${h.flashUntil > now ? ' flash' : ''}`;
        if (c.className !== cls) c.className = cls;
      }
      for (const g of groups) {
        const bad = LEGENDS[api.layer].filter(([k]) => !['s-ok', 'sl-idle', 'sl-mix', 'sl-alloc', 's-none'].includes(k));
        const html = bad
          .map(([k, l]) => [perGroup.get(`${g.id}|${k}`) || 0, k, l])
          .filter(([n]) => n)
          .map(([n, k, l]) => `<span><span class="lg-sw ${k}"></span> ${n} ${l.toLowerCase().split(' ')[0]}</span>`)
          .join('');
        const el2 = grpC.get(g.id);
        if (el2.innerHTML !== html) el2.innerHTML = html;
      }
      if (legendEl) {
        const lg = LEGENDS[api.layer]
          .map(([k, l]) => `<span><span class="lg-sw ${k}"></span>${l} <b>${counts[k] || 0}</b></span>`)
          .join('');
        const extra = api.layer === 'fed' ? '<span data-tip="BlueBanquise shows maintenance first: an error under it stays visible with this dot."><span class="lg-sw" style="background:var(--maint);position:relative;display:inline-grid;place-items:center"><i style="width:5px;height:5px;border-radius:50%;background:var(--err)"></i></span>Error under maintenance</span>' : '';
        const html = lg + extra;
        if (legendEl.innerHTML !== html) legendEl.innerHTML = html;
      }
    },
    setLayer(l) {
      api.layer = l;
      api.update();
    },
  };
  api.update();
  return api;
}

/* ── Feed rows ─────────────────────────────────────────────────────────── */

const EV_STYLE = {
  Error: ['tone-err', 'x-circle'],
  Action: ['tone-warn', 'zap'],
  Acknowledge: ['tone-ok', 'check'],
  MaintenanceStart: ['tone-maint', 'wrench'],
  MaintenanceEnd: ['tone-ok', 'wrench'],
  Note: ['tone-brand', 'message'],
  Firing: ['tone-err', 'bell'],
  Resolved: ['tone-ok', 'check-circle'],
  AUDIT: ['', 'shield'],
};
const SRC_LABEL = { supervision: 'Supervision', alerts: 'Alertmanager', audit: 'Audit', operation: 'Operation', slurm: 'Slurm' };

// Events of the same kind on many hosts within 10 s become one row: c[129-160].
function groupEvents(evs) {
  const out = [];
  const open = new Map();
  for (const ev of evs) {
    const key = `${ev.kind}|${ev.src}`;
    const g = ev.host && open.get(key);
    if (g && Math.abs(g.ts - ev.ts) < 10000) {
      g.hosts.push(ev.host);
      continue;
    }
    const item = { ...ev, hosts: ev.host ? [ev.host] : [] };
    if (ev.host) open.set(key, item);
    out.push(item);
  }
  return out;
}

function feedRow(ev) {
  const [tone, icn] = EV_STYLE[ev.kind] || ['', 'activity'];
  const who = `${SRC_LABEL[ev.src] || ev.src}${ev.user && !['alertmanager', 'supervision'].includes(ev.user) ? ` · ${esc(ev.user)}` : ''}`;
  if (ev.kind === 'AUDIT')
    return `<div class="li" data-id="${ev.id}"><div class="li-ic">${ic('shield', 15)}</div><div class="li-b"><div class="li-t">Audit line <span class="sub">· ${esc(ev.user)}</span></div><div class="audit">${esc(ev.text)}</div></div><div class="li-time">${ago(ev.ts)}</div></div>`;
  const kind = ev.kind.replace(/([a-z])([A-Z])/g, '$1 $2');
  const many = ev.hosts && ev.hosts.length > 1;
  const target = many ? `<span class="mono">${esc(fold(ev.hosts))}</span><span class="badge">${ev.hosts.length} hosts</span>` : ev.host ? hostLink(ev.host) : '';
  return `<div class="li" data-id="${ev.id}"><div class="li-ic ${tone}">${ic(icn, 15)}</div><div class="li-b"><div class="li-t">${kind} ${target}</div><div class="li-d" style="white-space:nowrap" title="${esc(ev.text)}">${who} — ${esc(many ? ev.text.replaceAll(ev.host, '<host>') : ev.text)}</div></div><div class="li-time">${ago(ev.ts)}</div></div>`;
}

function patchList(el, items, render, key = (x) => x.id) {
  const html = items.map(render).join('') || '<div class="empty">Nothing to show</div>';
  if (el._last !== html) {
    el.innerHTML = html;
    el._last = html;
  }
}

function jobsTable(jobs) {
  if (!jobs.length) return '<div class="empty">No action yet</div>';
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Job</th><th>Action</th><th>Hosts</th><th>By</th><th>Result</th><th>When</th></tr></thead><tbody>${jobs
    .map((j) => {
      const res = j.state === 'running'
        ? `<span class="badge b-brand">${ic('refresh', 13)}${j.done}/${j.hosts.length}</span>`
        : j.state === 'success'
          ? '<span class="badge b-ok">success</span>'
          : '<span class="badge b-err">failed</span>';
      return `<tr><td class="mono">${j.id}</td><td><span class="muted">${cap(j.pack)} ·</span> ${esc(j.action)}</td><td class="mono">${esc(fold(j.hosts))}</td><td>${esc(j.by)}</td><td>${res}</td><td class="muted">${ago(j.started)}</td></tr>`;
    })
    .join('')}</tbody></table></div>`;
}

/* ── Views ─────────────────────────────────────────────────────────────── */

const VIEWS = {};

VIEWS.overview = (root) => {
  root.innerHTML = `
  <div class="page-h">
    <div><h1>Cluster overview</h1><p class="sub">atlas · ${S.hosts.length} hosts in ${GROUPS.length} function groups · BlueBanquise packs, Alertmanager, Prometheus and Loki in one view</p></div>
    <div class="page-actions"><button class="btn" data-ext="grafana" data-path="/d/bb-cluster">${ic('chart')}Cluster dashboard ${ic('external', 13)}</button></div>
  </div>
  <div class="grid kpis">
    <div class="card kpi" id="k-hosts"></div><div class="card kpi" id="k-alerts"></div>
    <div class="card kpi" id="k-slurm"></div><div class="card kpi" id="k-power"></div>
  </div>
  <div class="sources" id="sources"></div>
  <div class="grid ov-main">
    <div class="col">
    <section class="card">
      <div class="card-h"><div><h2>Cluster map</h2><p class="sub" id="map-sub">One square per host, grouped by function group</p></div>
        <div class="seg" id="layer-seg" role="group" aria-label="Map layer">${Object.entries(LAYERS)
          .map(([k, v]) => `<button aria-pressed="${k === 'fed'}" data-l="${k}">${v.label}</button>`)
          .join('')}</div></div>
      <div class="card-b" style="padding-bottom:8px"><div class="legend" id="map-legend"></div></div>
      <div id="map"></div>
    </section>
    <section class="card"><div class="card-h"><div><h2>Cluster power</h2><p class="sub">Sum of the BMC readings in Prometheus · last 5 min</p></div><div class="big" id="pw-now"></div></div><div class="card-b"><div id="pw-chart"></div></div></section>
    </div>
    <div class="col">
      <section class="card"><div class="card-h"><h2>Firing alerts</h2><a class="link" href="#/alerts">View all</a></div><div class="list" id="ov-alerts"></div></section>
      <section class="card"><div class="card-h"><h2>Activity</h2><span class="badge b-ok"><span class="live-dot"></span>live</span></div><div class="list feed" id="ov-feed"></div></section>
    </div>
  </div>
  <section class="card"><div class="card-h"><div><h2>Recent actions</h2><p class="sub">Jobs of the Supervision, Operation and Slurm packs, with who asked for them</p></div></div><div id="ov-jobs"></div></section>`;
  const map = ClusterMap($('#map', root), { legendEl: $('#map-legend', root), groups: [...GROUPS.filter((g) => g.big), ...GROUPS.filter((g) => !g.big)] });
  $('#layer-seg', root).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('#layer-seg button', root).forEach((x) => x.setAttribute('aria-pressed', x === b));
    map.setLayer(b.dataset.l);
    $('#map-sub', root).textContent = {
      fed: 'One square per host · the most important state given by the packs',
      sup: 'Supervision probes, drift check and latched errors',
      power: 'Power state read through the BMCs by the Operation pack',
      slurm: 'Slurm node states, read every 30 s by the Slurm pack',
      alerts: 'Firing alerts from Alertmanager, by host',
    }[b.dataset.l];
  });
  const kSpark = { slurm: null, power: null };
  const pw = new LineChart($('#pw-chart', root), { h: 170, label: 'Cluster power', unit: 'kW', fmt: (v) => v.toFixed(0) });
  const update = () => {
    const fed = { ok: 0, error: 0, maintenance: 0, unknown: 0 };
    for (const h of S.hosts) fed[fedState(h)]++;
    const tot = S.hosts.length;
    $('#k-hosts', root).innerHTML = `<div class="kpi-l">Hosts<span class="kpi-ic">${ic('server', 18)}</span></div>
      <div class="kpi-v">${fed.ok}<small> / ${tot} OK</small></div>
      <div class="segbar" role="img" aria-label="Hosts by state">${[['ok', 'var(--ok)'], ['maintenance', 'var(--maint)'], ['error', 'var(--err)'], ['unknown', 'var(--unk)']]
        .filter(([k]) => fed[k])
        .map(([k, c]) => `<div style="flex-grow:${fed[k]};background:${c}" data-tip="${ST[k][2]}: ${fed[k]} hosts"></div>`)
        .join('')}</div>
      <div class="legend"><span><span class="dot d-err"></span>Error <b>${fed.error}</b></span><span><span class="dot d-maint"></span>Maint. <b>${fed.maintenance}</b></span><span><span class="dot d-unk"></span>Unknown <b>${fed.unknown}</b></span></div>`;
    const firing = S.alertsNow.filter((a) => a.state === 'firing');
    const bySev = (s) => firing.filter((a) => a.sev === s).length;
    $('#k-alerts', root).innerHTML = `<div class="kpi-l">Firing alerts<span class="kpi-ic">${ic('bell', 18)}</span></div>
      <div class="kpi-v">${firing.length}<small> firing</small></div>
      <div class="kpi-s">${bySev('critical') ? `<span class="badge b-err">${ic('x-circle', 13)}${bySev('critical')} critical</span>` : ''}<span class="badge b-warn">${ic('alert-triangle', 13)}${bySev('warning')} warning</span><span class="badge b-maint">${ic('info', 13)}${bySev('info')} info</span></div>
      <div class="kpi-s">${S.alertsNow.filter((a) => a.state === 'pending').length} pending · ${S.alertsNow.filter((a) => a.state === 'silenced').length} silenced</div>`;
    const util = utilisation();
    if (!kSpark.slurm) {
      $('#k-slurm', root).innerHTML = `<div class="kpi-l">CPU allocated<span class="kpi-ic">${ic('cpu', 18)}</span></div><div class="kpi-v" id="ks-v"></div><div id="ks-spark"></div><div class="kpi-s" id="ks-s"></div>`;
      $('#k-power', root).innerHTML = `<div class="kpi-l">Power state<span class="kpi-ic">${ic('power', 18)}</span></div><div class="kpi-v" id="kp-v"></div><div id="kp-spark"></div><div class="kpi-s" id="kp-s"></div>`;
      kSpark.slurm = new LineChart($('#ks-spark', root), { h: 38, axis: false, label: 'CPU allocated', unit: '%', fmt: (v) => v.toFixed(1) });
      kSpark.power = new LineChart($('#kp-spark', root), { h: 38, axis: false, label: 'Cluster power', unit: 'kW', fmt: (v) => v.toFixed(0) });
    }
    $('#ks-v', root).innerHTML = `${(util * 100).toFixed(1)}<small> %</small>`;
    $('#ks-s', root).innerHTML = `<span><b>${fmtInt(S.running.size)}</b> running</span> · <span><b>${fmtInt(S.pending.length)}</b> pending jobs</span>`;
    const pwc = { on: 0, off: 0, bmc: 0 };
    for (const h of S.hosts) pwc[h.pw.state] = (pwc[h.pw.state] || 0) + 1;
    $('#kp-v', root).innerHTML = `${pwc.on}<small> on</small>`;
    $('#kp-s', root).innerHTML = `<span>${pwc.off} off</span> · <span style="color:var(--err-fg)">${pwc.bmc} BMC error</span>${isStale('operation') ? ' · <span class="badge b-warn">old data</span>' : ''}`;
    kSpark.slurm.set(S.series.alloc.slice(-90), S.series.t.slice(-90));
    kSpark.power.set(S.series.power.slice(-90), S.series.t.slice(-90));
    renderSources($('#sources', root));
    map.update();
    patchList($('#ov-alerts', root), S.alertsNow.filter((a) => a.state === 'firing').slice(0, 6), (a) => `<div class="li"><div class="li-ic ${a.sev === 'critical' ? 'tone-err' : a.sev === 'warning' ? 'tone-warn' : 'tone-maint'}">${ic(SEV[a.sev][1], 15)}</div><div class="li-b"><div class="li-t">${a.name} ${hostLink(a.host)}</div><div class="li-d">${esc(a.summary)}</div></div><div class="li-time">${ago(a.since)}</div></div>`);
    patchList($('#ov-feed', root), groupEvents(S.events.slice(0, 120)).slice(0, 30), feedRow);
    $('#pw-now', root).innerHTML = `${last(S.series.power).toFixed(0)}<small> kW</small>`;
    pw.set(S.series.power, S.series.t);
    const jobsEl = $('#ov-jobs', root);
    const jh = jobsTable(S.jobs.slice(0, 7));
    if (jobsEl._last !== jh) {
      jobsEl.innerHTML = jh;
      jobsEl._last = jh;
    }
  };
  update();
  return { title: 'Overview', update, unmount: () => [pw, kSpark.slurm, kSpark.power].forEach((c) => c && c.destroy()) };
};

function renderSources(el) {
  const now = Date.now();
  const sup = S.hosts.reduce((m, h) => (h.sup.probed && h.sup.last < m ? h.sup.last : m), now);
  const errs = S.hosts.filter((h) => supState(h) === 'error').length;
  const firing = S.alertsNow.filter((a) => a.state === 'firing').length;
  const opStale = isStale('operation');
  const tiles = [
    ['Supervision', 'shield', errs ? 'error' : 'ok', `${errs} in error`, `data ${ago(sup)}`, 'pack 1.1.0 · contract 1 · refresh 30 min', '#/alerts'],
    ['Operation', 'power', opStale ? 'unknown' : S.hosts.some((h) => h.pw.state === 'bmc') ? 'error' : 'ok', opStale ? 'old data' : `${S.hosts.filter((h) => h.pw.state === 'bmc').length} BMC error`, `data ${ago(S.src.operation.asOf)}`, 'pack 1.0.0 · contract 1 · refresh 60 s', null],
    ['Slurm', 'cpu', S.hosts.some((h) => slState(h) === 'down') ? 'error' : 'ok', `${S.hosts.filter((h) => h.sl && (h.sl.drain || h.sl.down)).length} out of prod.`, `data ${ago(S.src.slurm.asOf)}`, 'pack 1.0.0 · contract 1 · refresh 30 s', '#/slurm'],
    ['Alertmanager', 'bell', 'ok', `${firing} firing`, 'mg1:9093', 'Alertmanager API v2', '#/alerts'],
    ['Prometheus', 'flame', 'ok', `${fmtInt(S.hosts.length * 3 + 14)} targets up`, 'mg1:9090', 'node, ipmi and bluebanquise exporters', null],
    ['Loki', 'file-text', 'ok', `${Math.round(S.logs.filter((l) => now - l.ts < 60000).length)} lines/min`, 'mg1:3100', 'systemd journal of every host', '#/logs'],
  ];
  const html = tiles
    .map(([t, i, st, a, b, tip, href]) => `<a class="card src ${st === 'unknown' ? 'stale' : ''}" ${href ? `href="${href}"` : ''} data-tip="${esc(tip)}" style="text-decoration:none;color:inherit">
      <div class="src-t">${ic(i, 15)}${t}<span style="margin-inline-start:auto">${st === 'ok' ? '<span class="dot d-ok"></span>' : st === 'error' ? '<span class="dot d-err"></span>' : '<span class="badge b-warn" style="height:20px">old data</span>'}</span></div>
      <div class="src-s"><span>${a}</span><span>${b}</span></div></a>`)
    .join('');
  if (el._last !== html) {
    el.innerHTML = html;
    el._last = html;
  }
}

// Viewers get the summaries only, as in the BlueBanquise packs (GET /api/summary).
function restricted(root, title, what) {
  root.innerHTML = `<div class="card restricted"><div class="empty">${ic('lock', 36)}<h3>${what} need the operator level</h3><p>You are signed in as a viewer: the overview, the map and the alerts are yours. Everything per host or per node is for operators — the same rule as the BlueBanquise packs.</p></div></div>`;
  return { title, update() {} };
}

VIEWS.host = (root, name) => {
  const h = H(name);
  if (!canAct()) return restricted(root, name, 'Host pages');
  if (!h) {
    root.innerHTML = `<div class="card restricted"><div class="empty">${ic('help-circle', 36)}<h3>No host named ${esc(name)}</h3><p>It is not in the inventory. <a href="#/">Back to the overview</a></p></div></div>`;
    return { title: name, update() {} };
  }
  UI.hostTab = UI.hostTab || 'logs';
  root.innerHTML = `
  <nav class="crumbs"><a href="#/">Overview</a>${ic('chevron-right', 14)}<span>${h.g.id}</span>${ic('chevron-right', 14)}<b class="mono">${h.name}</b></nav>
  <section class="card host-h">
    <div class="host-top">
      <div class="host-id"><div class="host-ic">${ic(h.g.gpus ? 'zap' : h.g.id === 'fn_storage' ? 'database' : 'server', 26)}</div>
        <div><h1>${h.name}</h1><div class="pills"><span class="pill">${h.g.id}</span><span class="pill">${h.g.hw}</span><span class="pill">${h.g.os}</span><span>· ${h.ip} · rack ${h.rack}</span></div></div></div>
      <div id="h-fed"></div>
    </div>
    <div class="host-states" id="h-states"></div>
    <div class="host-actions" id="h-actions"></div>
  </section>
  <div class="grid host-grid">
    <div class="col">
      <section class="card"><div class="card-h"><div><h2>Probes</h2><p class="sub" id="h-probe-meta"></p></div><span id="h-probe-badge"></span></div><div id="h-probes"></div></section>
      <section class="card"><div class="card-h"><div><h2>Metrics</h2><p class="sub">Prometheus · last 2 min</p></div><button class="btn btn-sm btn-ghost" data-ext="grafana" data-path="?var-host=${h.name}">Open in Grafana ${ic('external', 13)}</button></div>
        <div class="metrics">
          <div class="metric"><div class="metric-h"><span>Load (1 min)</span><b id="mv-load"></b></div><div id="mc-load"></div></div>
          <div class="metric"><div class="metric-h"><span>Memory used</span><b id="mv-mem"></b></div><div id="mc-mem"></div></div>
          <div class="metric"><div class="metric-h"><span>${h.g.gpus ? 'GPU temperature (max)' : 'CPU temperature'}</span><b id="mv-temp"></b></div><div id="mc-temp"></div></div>
          <div class="metric"><div class="metric-h"><span>Power (BMC)</span><b id="mv-watts"></b></div><div id="mc-watts"></div></div>
        </div></section>
      <section class="card"><div class="tabs" role="tablist">
          <button role="tab" data-tab="logs" aria-selected="${UI.hostTab === 'logs'}">${ic('file-text', 15)}Logs</button>
          <button role="tab" data-tab="console" aria-selected="${UI.hostTab === 'console'}">${ic('terminal', 15)}Console</button>
          <span style="margin-inline-start:auto;display:flex;align-items:center"><button class="btn btn-sm btn-ghost" data-ext="explore" data-path="?query={host=&quot;${h.name}&quot;}">Explore ${ic('external', 13)}</button></span>
        </div><div id="h-tab"></div></section>
    </div>
    <div class="col">
      <section class="card"><div class="card-h"><h2>Alerts</h2><button class="btn btn-sm btn-ghost" data-ext="alertmanager" data-path="/#/alerts?filter={host=&quot;${h.name}&quot;}">Alertmanager ${ic('external', 13)}</button></div><div class="list" id="h-alerts"></div></section>
      <section class="card"><div class="card-h"><h2>Events</h2><span class="sub">Supervision events log</span></div><div class="timeline" id="h-events"></div></section>
      <section class="card"><div class="card-h"><h2>Drift</h2><span class="sub">Host vs inventory</span></div><div id="h-drift"></div></section>
      <section class="card"><div class="card-h"><h2>Inventory</h2><span class="sub">BlueBanquise facts</span></div><dl class="dl">
        <dt>Groups</dt><dd>${h.g.id}, ${h.g.hw}, ${h.g.os}</dd>
        <dt>eth0</dt><dd>${h.ip}/16 · management</dd>
        ${h.ibIp ? `<dt>ib0</dt><dd>${h.ibIp}/16 · ${h.g.gpus ? 'NDR 400 Gb/s' : 'HDR 200 Gb/s'}</dd>` : ''}
        <dt>BMC</dt><dd>${h.name}-bmc · ${h.bmcIp} · Redfish</dd>
        <dt>Hardware</dt><dd>${h.g.cpus || 32} cores · ${h.g.mem || 256} GB${h.g.gpus ? ' · 4 × H100 80GB' : ''}</dd>
        <dt>Rack</dt><dd>${h.rack} (custom inventory variable)</dd>
      </dl></section>
    </div>
  </div>`;
  const charts = {
    load: new LineChart($('#mc-load', root), { h: 70, axis: false, label: 'Load', fmt: (v) => v.toFixed(1) }),
    mem: new LineChart($('#mc-mem', root), { h: 70, axis: false, label: 'Memory used', unit: '%', min: 0, max: 100, fmt: (v) => v.toFixed(0) }),
    temp: new LineChart($('#mc-temp', root), { h: 70, axis: false, label: 'Temperature', unit: '°C', fmt: (v) => v.toFixed(0) }),
    watts: new LineChart($('#mc-watts', root), { h: 70, axis: false, label: 'Power', unit: 'W', fmt: (v) => v.toFixed(0) }),
  };
  $('.tabs', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    UI.hostTab = b.dataset.tab;
    $$('.tabs [data-tab]', root).forEach((x) => x.setAttribute('aria-selected', x === b));
    tabEl._last = null;
    update();
  });
  const tabEl = $('#h-tab', root);
  const actEl = $('#h-actions', root);
  actEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    hostAction(b.dataset.act, [h.name], b);
  });

  const update = () => {
    const sup = supState(h);
    $('#h-fed', root).innerHTML = `<div style="text-align:end"><div class="sub" style="margin-bottom:4px">Federated state</div>${stBadge(fedState(h))}${hasHiddenErr(h) ? ' <span class="badge b-err">error under maintenance</span>' : ''}</div>`;
    const al = hostAlerts(h.name).filter((a) => a.state !== 'silenced');
    const states = `
      <div class="hs"><div class="hs-t"><span>Supervision</span><span>${h.sup.probed ? ago(h.sup.last) : ''}</span></div>${stBadge(sup)}<div class="hs-v">${h.sup.maint ? `${esc(h.sup.maint.reason)} · ${esc(h.sup.maint.by)}` : !h.sup.probed ? 'Never probed' : h.sup.failed.length ? `failed: <span class="mono">${esc(h.sup.failed.join(', '))}</span>` : h.sup.latched ? 'Error latched until acknowledged' : 'Every probe passed'}${h.sup.maint && h.sup.latched ? ' · <span style="color:var(--err-fg)">latched</span>' : ''}</div></div>
      <div class="hs"><div class="hs-t"><span>Operation</span><span>${ago(S.src.operation.asOf)}</span></div>${powerBadge(h)}<div class="hs-v">${h.pw.state === 'bmc' ? esc(h.pw.text) : h.booting > Date.now() ? 'Booting…' : `BMC ${h.name}-bmc answers`}</div></div>
      <div class="hs"><div class="hs-t"><span>Slurm</span><span>${h.sl ? ago(S.src.slurm.asOf) : ''}</span></div>${h.sl ? slurmBadge(h) : '<span class="badge">not a Slurm node</span>'}<div class="hs-v">${!h.sl ? '—' : h.sl.drain || h.sl.down ? esc(h.sl.reason) : h.sl.jobs.length ? `${h.sl.alloc}/${h.sl.cpus} CPUs · job ${h.sl.jobs.slice(0, 3).join(', ')}` : 'idle, ready for jobs'}</div></div>
      <div class="hs"><div class="hs-t"><span>Alerts</span><span></span></div>${al.length ? sevBadge(al[0].sev) : stBadge('ok', 'None firing')}<div class="hs-v">${al.length ? esc(al.map((a) => a.name).join(', ')) : 'Alertmanager has nothing on this host'}</div></div>`;
    const se = $('#h-states', root);
    if (se._last !== states) { se.innerHTML = states; se._last = states; }
    const lk = lockAttr();
    const acts = `
      <button class="btn btn-primary" data-act="probe" ${lk}>${ic('refresh', 15)}Probe now</button>
      <button class="btn" data-act="ack" ${h.sup.latched ? lk : 'disabled data-tip="Nothing to acknowledge"'}>${ic('check', 15)}Acknowledge</button>
      ${h.sup.maint ? `<button class="btn" data-act="maint-stop" ${lk}>${ic('wrench', 15)}Stop maintenance</button>` : `<button class="btn" data-act="maint-start" ${lk}>${ic('wrench', 15)}Start maintenance</button>`}
      ${h.sl ? (h.sl.drain || h.sl.down ? `<button class="btn" data-act="resume" ${lk}>${ic('circle-play', 15)}Resume</button>` : `<button class="btn" data-act="drain" ${lk}>${ic('circle-pause', 15)}Drain</button>`) : ''}
      <button class="btn" data-act="power-menu" ${lk}>${ic('power', 15)}Power ${ic('chevron-down', 14)}</button>
      <button class="btn" data-act="note" ${lk}>${ic('message', 15)}Add note</button>
      ${S.role === 'admin' ? `<span class="sep"></span><button class="btn" disabled data-tip="Inventory editing comes with a later pack">${ic('layers', 15)}Edit inventory</button>` : ''}`;
    if (actEl._last !== acts) { actEl.innerHTML = acts; actEl._last = acts; }
    // probes
    const probes = h.probes
      .map(([p, a]) => {
        const fail = h.sup.out[p];
        const icon = !h.sup.probed ? ic('help-circle', 18, 'muted') : fail ? ic('x-circle', 18, 'err-ic') : ic('check-circle', 18, 'ok-ic');
        const out = !h.sup.probed ? 'not run yet' : fail ? esc(fail) : esc(OK_OUT[p] ? OK_OUT[p](h, a) : 'ok');
        return `<div class="probe ${fail ? 'fail' : ''}">${icon}<div><span class="pn">${p}</span>${a ? `<span class="pa">${esc(a)}</span>` : ''}</div><span class="pt">${120 + (strHash(h.name + p) % 2100)} ms</span><div class="po">${out}</div></div>`;
      })
      .join('');
    const pe = $('#h-probes', root);
    if (pe._last !== probes) { pe.innerHTML = probes; pe._last = probes; }
    $('#h-probe-meta', root).textContent = h.sup.probed ? `Last pass ${ago(h.sup.last)} · ${h.probes.length} checks for ${h.g.id}${h.sup.maint ? ' · not probed by the loop during maintenance' : ''}` : 'Never probed';
    $('#h-probe-badge', root).innerHTML = h.sup.failed.length ? `<span class="badge b-err">${h.sup.failed.length} failed</span>` : h.sup.probed ? '<span class="badge b-ok">all passed</span>' : '';
    // metrics
    for (const k of ['load', 'mem', 'temp', 'watts']) charts[k].set(h.m[k], S.series.t.slice(-h.m[k].length));
    $('#mv-load', root).textContent = last(h.m.load).toFixed(1);
    $('#mv-mem', root).textContent = `${last(h.m.mem).toFixed(0)} %`;
    $('#mv-temp', root).textContent = `${last(h.m.temp).toFixed(0)} °C`;
    $('#mv-watts', root).textContent = `${fmtInt(last(h.m.watts))} W`;
    // alerts
    patchList($('#h-alerts', root), hostAlerts(h.name), (a) => `<div class="li"><div class="li-ic ${a.state === 'silenced' ? '' : a.sev === 'critical' ? 'tone-err' : 'tone-warn'}">${ic(a.state === 'silenced' ? 'volume-x' : SEV[a.sev][1], 15)}</div><div class="li-b"><div class="li-t">${a.name} ${a.state !== 'firing' ? `<span class="badge">${a.state}</span>` : ''}</div><div class="li-d">${esc(a.summary)}</div></div><div class="li-time">${ago(a.since)}</div></div>`);
    if (!hostAlerts(h.name).length) $('#h-alerts', root).innerHTML = `<div class="empty" style="padding:22px">${ic('check-circle', 22, 'ok-ic')}No alert on ${h.name}</div>`;
    // events
    const evs = h.events.slice(0, 30).map((ev) => {
      const col = { Error: 'var(--err)', Action: 'var(--warn)', Acknowledge: 'var(--ok)', MaintenanceStart: 'var(--maint)', MaintenanceEnd: 'var(--ok)', Note: 'var(--brand-500)', Firing: 'var(--err)', Resolved: 'var(--ok)' }[ev.kind] || 'var(--unk)';
      return `<div class="tl"><span class="tl-dot" style="background:${col}"></span><div class="tl-t"><span>${ev.kind.replace(/([a-z])([A-Z])/g, '$1 $2')} <span class="sub">· ${esc(ev.user)}</span></span><span class="li-time">${ago(ev.ts)}</span></div><div class="tl-d">${esc(ev.text)}</div></div>`;
    }).join('') || '<div class="empty" style="padding:18px">No event: nothing happened on this host yet</div>';
    const ee = $('#h-events', root);
    if (ee._last !== evs) { ee.innerHTML = evs; ee._last = evs; }
    // drift
    const de = $('#h-drift', root);
    let drift;
    if (!h.g.part) drift = '<div class="empty" style="padding:18px">Drift check is not enabled for this group</div>';
    else {
      const gpuFail = h.sup.out.drift;
      const rows = [
        ['CPU', `2 × ${h.g.cpus / 2} cores × 1 thread`, `2 × ${h.g.cpus / 2} cores × 1 thread`],
        ...(h.g.gpus ? [['GPU', '4 × NVIDIA H100 80GB HBM3', gpuFail ? '3 × NVIDIA H100 80GB HBM3' : '4 × NVIDIA H100 80GB HBM3']] : []),
        ['PCIe 0000:a1:00.0', 'x16 · 32.0 GT/s PCIe', 'x16 · 32.0 GT/s PCIe'],
        ['OS', 'Rocky Linux 9', 'Rocky Linux 9.6'],
        ['Kernel', '5.14.0-570.17.1.el9_6', '5.14.0-570.17.1.el9_6'],
        ['SELinux', 'enforcing', 'enforcing'],
        ['ib0', h.g.gpus ? '400 Gb/s' : '200 Gb/s', h.g.gpus ? '400 Gb/s' : '200 Gb/s'],
      ];
      drift = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Value</th><th>Inventory</th><th>Found</th><th></th></tr></thead><tbody>${rows
        .map(([k, a, b]) => {
          const bad = k === 'GPU' && gpuFail;
          return `<tr class="${bad ? 'hl' : ''}"><td>${k}</td><td class="mono wrap" style="font-size:11.5px">${a}</td><td class="mono wrap" style="font-size:11.5px;${bad ? 'color:var(--err-fg)' : ''}">${b}</td><td>${bad ? ic('x-circle', 15, 'err-ic') : ic('check', 15, 'ok-ic')}</td></tr>`;
        })
        .join('')}</tbody></table></div>`;
    }
    if (de._last !== drift) { de.innerHTML = drift; de._last = drift; }
    // logs / console
    if (UI.hostTab === 'console') {
      const lines = consoleOf(h);
      const html = `<div class="term" id="term">${lines.map((l) => (l.c ? `<span class="${l.c}">${esc(l.t)}</span>` : esc(l.t))).join('\n')}<span class="cursor"></span></div>`;
      if (tabEl._last !== html) {
        const old = $('#term', tabEl);
        const stick = !old || old.scrollTop + old.clientHeight >= old.scrollHeight - 20;
        tabEl.innerHTML = html;
        tabEl._last = html;
        const t = $('#term', tabEl);
        if (stick) t.scrollTop = t.scrollHeight;
      }
    } else {
      const lines = S.logs.filter((l) => l.host === h.name).slice(-80);
      const html = `<div class="logs" style="height:300px">${lines.map(logRow).join('') || '<div class="empty">No log line in the last minutes</div>'}</div>`;
      if (tabEl._last !== html) {
        tabEl.innerHTML = html;
        tabEl._last = html;
        const t = $('.logs', tabEl);
        t.scrollTop = t.scrollHeight;
      }
    }
  };
  update();
  return { title: h.name, update, unmount: () => Object.values(charts).forEach((c) => c.destroy()) };
};

function logRow(l, hl = '') {
  let msg = esc(l.msg);
  if (hl) {
    const re = new RegExp(esc(hl).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    msg = msg.replace(re, (m) => `<mark>${m}</mark>`);
  }
  return `<div class="lr"><span class="lt">${fmtTime(l.ts)}</span><span class="lv lv-${l.level}">${l.level}</span><span class="lh" data-host="${l.host}">${l.host}</span><span class="lu">${l.unit}</span><span class="lm">${msg}</span></div>`;
}

function hostAction(act, hosts, anchor) {
  const ns = fold(hosts);
  if (act === 'probe') return ACT.probe(hosts);
  if (act === 'ack') return openModal({ title: `Acknowledge ${ns}`, icon: 'check', tone: 'tone-ok', text: 'The error stops being latched. If the problem is still there, the next probe pass writes a new Error event.', field: 'Reason', max: 1000, confirm: 'Acknowledge', run: (r) => ACT.ack(hosts, r) });
  if (act === 'maint-start') return openModal({ title: `Start maintenance on ${ns}`, icon: 'wrench', tone: 'tone-maint', text: 'The probe loop skips hosts in maintenance: no event and no action until it ends. On-demand probes still work.', field: 'Reason', max: 1000, confirm: 'Start maintenance', run: (r) => ACT.maintStart(hosts, r) });
  if (act === 'maint-stop') return openModal({ title: `Stop maintenance on ${ns}`, icon: 'wrench', tone: 'tone-ok', text: 'The host goes back to the regular probe loop.', field: 'Reason', max: 1000, confirm: 'Stop maintenance', run: (r) => ACT.maintStop(hosts, r) });
  if (act === 'drain') return openModal({ title: `Drain ${ns} in Slurm`, icon: 'circle-pause', tone: 'tone-warn', text: `Running jobs finish, no new job starts. Slurm records the reason as "[${S.user}] <reason>", so sinfo -R tells who drained it.`, field: 'Reason', max: 200, confirm: 'Drain', danger: true, run: (r) => ACT.drain(hosts, r) });
  if (act === 'resume') return ACT.resume(hosts);
  if (act === 'note') return openModal({ title: `Add a note to ${ns}`, icon: 'message', tone: 'tone-brand', text: 'Notes go to the Supervision events log of the host.', field: 'Note', max: 1000, confirm: 'Add note', run: (r) => ACT.note(hosts, r) });
  if (act === 'power-menu') {
    const r = anchor.getBoundingClientRect();
    return openMenu(r.left, r.bottom + 6, `
      <div class="menu-h">Through bluebanquise-power (BMC)</div>
      <button data-p="on">${ic('power', 15)}Power on</button>
      <button data-p="off">${ic('power', 15)}<span>Power off<small>Running jobs are killed</small></span></button>
      <button data-p="reset">${ic('refresh', 15)}<span>Power reset<small>Hard reset, follows the console</small></span></button>
      <hr><div class="menu-h">Next boot device</div>
      <button data-p="pxe">${ic('network', 15)}PXE</button><button data-p="disk">${ic('database', 15)}Disk</button><button data-p="bios">${ic('cpu', 15)}BIOS setup</button>`, (b) => {
      const p = b.dataset.p;
      if (p === 'off' || p === 'reset')
        openModal({ title: `${p === 'off' ? 'Power off' : 'Power reset'} ${ns}?`, icon: 'power', tone: 'tone-err', text: `${hosts.length} host${hosts.length > 1 ? 's' : ''}: running jobs on ${hosts.length > 1 ? 'them' : 'it'} are killed. Operation runs bluebanquise-power --parallel 16 ${ns} power ${p}.`, confirm: p === 'off' ? 'Power off' : 'Reset', danger: true, run: () => { if (p === 'reset') UI.hostTab = 'console'; ACT.power(hosts, p); } });
      else ACT.power(hosts, p);
    });
  }
}

VIEWS.slurm = (root) => {
  if (!canAct()) return restricted(root, 'Slurm', 'Slurm node details');
  const slHosts = S.hosts.filter((h) => h.sl);
  root.innerHTML = `
  <div class="page-h"><div><h1>Slurm</h1><p class="sub">slurmctld on mg1 · partitions cpu and gpu · ${slHosts.length} nodes · read every 30 s by the Slurm pack</p></div>
    <div class="page-actions"><button class="btn" data-ext="grafana" data-path="/d/bb-slurm">${ic('chart')}Slurm dashboard ${ic('external', 13)}</button></div></div>
  <div class="grid kpis" id="sl-kpis"></div>
  <div class="grid sl-top">
    <section class="card"><div class="card-h"><div><h2>Partitions</h2><p class="sub">Nodes by state</p></div><div class="legend">${[['sl-idle', 'Idle'], ['sl-mix', 'Mixed'], ['sl-alloc', 'Allocated'], ['sl-drain', 'Drained'], ['sl-down', 'Down']].map(([k, l]) => `<span><span class="lg-sw ${k}"></span>${l}</span>`).join('')}</div></div><div id="sl-parts"></div></section>
    <section class="card"><div class="card-h"><div><h2>Drain or resume</h2><p class="sub">A node or a node set, such as c[001-004]</p></div></div>
      <div class="form-grid">
        <div class="field"><label for="ns-in">Nodes</label><input class="input mono" id="ns-in" placeholder="c[001-004]" autocomplete="off" ${lockAttr()}><span class="hint" id="ns-hint">Slurm nodes only</span></div>
        <div class="field"><label for="rs-in">Reason <span class="muted">(drain)</span></label><input class="input" id="rs-in" maxlength="200" placeholder="disk swap" ${lockAttr()}><span class="hint" id="rs-hint">One line, 200 characters at most</span></div>
        <div class="form-row"><button class="btn btn-danger" id="do-drain" disabled>${ic('circle-pause', 15)}Drain</button><button class="btn" id="do-resume" disabled>${ic('circle-play', 15)}Resume</button></div>
      </div></section>
  </div>
  <section class="card"><div class="card-h"><div><h2>Nodes</h2><p class="sub">Compute and GPU partitions, colored by Slurm state</p></div><div class="legend" id="sl-legend"></div></div><div id="sl-map"></div></section>
  <div class="grid sl-bottom">
    <section class="card"><div class="card-h"><div><h2>Out of production</h2><p class="sub">Drained and down nodes, with the reason Slurm keeps</p></div></div><div id="sl-out"></div></section>
    <section class="card"><div class="card-h"><div><h2>Jobs</h2><p class="sub" id="jobs-sub"></p></div><div class="seg" id="jobs-seg"><button aria-pressed="true" data-j="R">Running</button><button aria-pressed="false" data-j="PD">Pending</button></div></div><div id="sl-jobs"></div></section>
  </div>
  <section class="card"><div class="card-h"><div><h2>Last actions</h2><p class="sub">Drain and resume through the Slurm pack: one root-owned wrapper, run through one sudo rule</p></div></div><div id="sl-acts"></div></section>`;
  const map = ClusterMap($('#sl-map', root), { layer: 'slurm', groups: GROUPS.filter((g) => g.part), legendEl: $('#sl-legend', root) });
  let jMode = 'R';
  $('#jobs-seg', root).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    jMode = b.dataset.j;
    $$('#jobs-seg button', root).forEach((x) => x.setAttribute('aria-pressed', x === b));
    update();
  });
  const nsIn = $('#ns-in', root);
  const rsIn = $('#rs-in', root);
  let nsHosts = [];
  const validate = () => {
    const hint = $('#ns-hint', root);
    nsHosts = [];
    let msg = 'Slurm nodes only';
    let bad = false;
    if (nsIn.value.trim()) {
      try {
        const list = expand(nsIn.value.trim());
        const unknown = list.filter((n) => !H(n));
        const notSlurm = list.filter((n) => H(n) && !H(n).sl);
        if (unknown.length) { bad = true; msg = `Not in the inventory: ${fold(unknown).slice(0, 60)}`; }
        else if (notSlurm.length) { bad = true; msg = `Not Slurm nodes: ${fold(notSlurm)}`; }
        else { nsHosts = list; msg = `${list.length} node${list.length > 1 ? 's' : ''}: ${fold(list)}`; }
      } catch (err) {
        bad = true;
        msg = err.message;
      }
    }
    nsIn.classList.toggle('bad', bad);
    hint.classList.toggle('bad', bad);
    hint.textContent = msg;
    const reasonOk = rsIn.value.trim() && !rsIn.value.trim().startsWith('-');
    $('#rs-hint', root).textContent = `${rsIn.value.length}/200 · one line, not starting with "-"`;
    $('#do-drain', root).disabled = !canAct() || !nsHosts.length || !reasonOk;
    $('#do-resume', root).disabled = !canAct() || !nsHosts.length;
  };
  nsIn.addEventListener('input', validate);
  rsIn.addEventListener('input', validate);
  $('#do-drain', root).addEventListener('click', () => {
    ACT.drain(nsHosts, rsIn.value.trim());
    rsIn.value = '';
    validate();
  });
  $('#do-resume', root).addEventListener('click', () => ACT.resume(nsHosts));
  const update = () => {
    const st = { idle: 0, mix: 0, alloc: 0, drain: 0, down: 0 };
    for (const h of slHosts) st[slState(h)]++;
    const prod = st.idle + st.mix + st.alloc;
    const kp = `
      <div class="card kpi"><div class="kpi-l">In production<span class="kpi-ic">${ic('check-circle', 18)}</span></div><div class="kpi-v">${prod}<small> / ${slHosts.length} nodes</small></div><div class="kpi-s">${st.idle} idle · ${st.mix} mixed · ${st.alloc} allocated</div></div>
      <div class="card kpi"><div class="kpi-l">Out of production<span class="kpi-ic">${ic('circle-pause', 18)}</span></div><div class="kpi-v">${st.drain + st.down}<small> nodes</small></div><div class="kpi-s"><span class="badge b-warn">${st.drain} drained</span><span class="badge b-err">${st.down} down</span></div></div>
      <div class="card kpi"><div class="kpi-l">CPUs allocated<span class="kpi-ic">${ic('cpu', 18)}</span></div><div class="kpi-v">${(utilisation() * 100).toFixed(1)}<small> %</small></div><div class="kpi-s">${fmtInt(slHosts.reduce((a, h) => a + h.sl.alloc, 0))} / ${fmtInt(slHosts.reduce((a, h) => a + h.sl.cpus, 0))} CPUs</div></div>
      <div class="card kpi"><div class="kpi-l">Jobs<span class="kpi-ic">${ic('activity', 18)}</span></div><div class="kpi-v">${fmtInt(S.running.size)}<small> running</small></div><div class="kpi-s">${fmtInt(S.pending.length)} pending · ${S.pending.filter((p) => p.requeued).length} requeued</div></div>`;
    const ke = $('#sl-kpis', root);
    if (ke._last !== kp) { ke.innerHTML = kp; ke._last = kp; }
    const parts = ['cpu', 'gpu'].map((p) => {
      const hs = slHosts.filter((h) => h.g.part === p);
      const c = { idle: 0, mix: 0, alloc: 0, drain: 0, down: 0 };
      for (const h of hs) c[slState(h)]++;
      const u = utilisation(p);
      return `<div class="part"><div class="part-h"><span><b>${p}</b> <span class="sub">· ${hs.length} nodes · ${p === 'gpu' ? `${hs.length * 4} × H100` : `${hs[0].sl.cpus} cores each`}</span></span><span class="sub">${(u * 100).toFixed(0)}% CPUs allocated</span></div>
        <div class="segbar">${Object.entries(c).filter(([, n]) => n).map(([k, n]) => `<div class="sl-${k}" style="flex-grow:${n}" data-tip="${slLabel(k)}: ${n} nodes"></div>`).join('')}</div>
        <div class="legend">${Object.entries(c).map(([k, n]) => `<span>${slLabel(k)} <b>${n}</b></span>`).join('')}</div></div>`;
    }).join('');
    const pe = $('#sl-parts', root);
    if (pe._last !== parts) { pe.innerHTML = parts; pe._last = parts; }
    map.update();
    const out = slHosts.filter((h) => h.sl.drain || h.sl.down).sort((a, b) => b.sl.since - a.sl.since);
    const outHtml = out.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Node</th><th>State</th><th>Reason</th><th></th></tr></thead><tbody>${out.map((h) => `<tr><td>${hostLink(h.name)}</td><td>${slurmBadge(h)}</td><td class="wrap">${esc(h.sl.reason)}<div class="sub">${ago(h.sl.since)}</div></td><td><button class="btn btn-sm" data-resume="${h.name}" ${lockAttr()}>${ic('circle-play', 14)}Resume</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Every node is in production</div>';
    const oe = $('#sl-out', root);
    if (oe._last !== outHtml) { oe.innerHTML = outHtml; oe._last = outHtml; }
    const now = Date.now();
    let jobsHtml;
    if (jMode === 'R') {
      const js = [...S.running.values()].sort((a, b) => b.start - a.start).slice(0, 12);
      jobsHtml = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Job</th><th>Name</th><th>User</th><th>Nodes</th><th>CPUs</th><th>Elapsed</th></tr></thead><tbody>${js.map((j) => `<tr><td class="mono">${j.id}</td><td>${esc(j.name)}</td><td>${j.user}</td><td class="mono" style="max-width:200px;overflow:hidden;text-overflow:ellipsis" title="${esc(fold(j.nodes))}">${esc(fold(j.nodes))}</td><td>${j.cpus}</td><td class="mono">${dur(now - j.start)}</td></tr>`).join('')}</tbody></table></div>`;
      $('#jobs-sub', root).textContent = `${fmtInt(S.running.size)} running · newest first`;
    } else {
      const js = S.pending.slice(0, 12);
      jobsHtml = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Job</th><th>Name</th><th>User</th><th>Nodes</th><th>Reason</th><th>Waiting</th></tr></thead><tbody>${js.map((j) => `<tr><td class="mono">${j.id}</td><td>${esc(j.name)}</td><td>${j.user}</td><td>${j.n} × <span class="mono">${j.part}</span></td><td>${j.requeued ? '<span class="badge b-warn">Requeued</span>' : j.reason}</td><td class="mono">${dur(now - j.submit)}</td></tr>`).join('')}</tbody></table></div>`;
      $('#jobs-sub', root).textContent = `${fmtInt(S.pending.length)} pending · in queue order`;
    }
    const je = $('#sl-jobs', root);
    if (je._last !== jobsHtml) { je.innerHTML = jobsHtml; je._last = jobsHtml; }
    const ah = jobsTable(S.jobs.filter((j) => j.pack === 'slurm').slice(0, 6));
    const ae = $('#sl-acts', root);
    if (ae._last !== ah) { ae.innerHTML = ah; ae._last = ah; }
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-resume]');
    if (b && !b.disabled) ACT.resume([b.dataset.resume]);
  });
  validate();
  update();
  return { title: 'Slurm', update };
};

const slLabel = (k) => ({ idle: 'Idle', mix: 'Mixed', alloc: 'Allocated', drain: 'Drained', down: 'Down' })[k];

VIEWS.alerts = (root) => {
  const f = { sev: new Set(['critical', 'warning', 'info']), state: 'all', q: '' };
  const open = new Set(UI.openGroup ? [UI.openGroup] : ['BlueBanquiseHostError']);
  UI.openGroup = null;
  root.innerHTML = `
  <div class="page-h"><div><h1>Alerts</h1><p class="sub">Alertmanager on mg1:9093 · Prometheus rules, including the BlueBanquise Supervision exporter</p></div>
    <div class="page-actions"><button class="btn" data-ext="alertmanager" data-path="/#/alerts">${ic('bell')}Alertmanager ${ic('external', 13)}</button></div></div>
  <div class="filters">
    ${['critical', 'warning', 'info'].map((s) => `<button class="chip" aria-pressed="true" data-sev="${s}">${ic(SEV[s][1], 14)}${SEV[s][2]}</button>`).join('')}
    <span class="sep"></span>
    <div class="seg" id="al-state">${['all', 'firing', 'pending', 'silenced'].map((s) => `<button aria-pressed="${s === 'all'}" data-st="${s}">${cap(s)}</button>`).join('')}</div>
    <input class="input" id="al-q" placeholder="Filter by host or alert name" style="margin-inline-start:auto;width:260px">
  </div>
  <div class="grid al-grid">
    <section class="card" id="al-groups"></section>
    <div class="col">
      <section class="card"><div class="card-h"><h2>Silences</h2><span class="badge" id="sil-n"></span></div><div class="list" id="al-sil"></div></section>
      <section class="card"><div class="card-h"><h2>Routing</h2></div><div class="card-b" style="font-size:13px;color:var(--muted);display:flex;flex-direction:column;gap:8px">
        <div>Grouped by <span class="mono">alertname, rack</span> · group_wait 30 s</div>
        <div style="display:flex;gap:8px;align-items:center">${ic('user', 14)}<span>Receiver <b style="color:var(--text)">hpc-oncall</b> · e-mail + chat</span></div>
        <div>Critical alerts of hosts in BlueBanquise maintenance are inhibited.</div></div></section>
    </div>
  </div>`;
  root.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-sev]');
    if (chip) {
      const s = chip.dataset.sev;
      f.sev.has(s) ? f.sev.delete(s) : f.sev.add(s);
      chip.setAttribute('aria-pressed', f.sev.has(s));
      return update();
    }
    const st = e.target.closest('[data-st]');
    if (st) {
      f.state = st.dataset.st;
      $$('#al-state button', root).forEach((x) => x.setAttribute('aria-pressed', x === st));
      return update();
    }
    const gh = e.target.closest('.ag-h');
    if (gh) {
      const n = gh.parentElement.dataset.name;
      open.has(n) ? open.delete(n) : open.add(n);
      return update();
    }
    const sil = e.target.closest('[data-sil]');
    if (sil && !sil.disabled) {
      const a = S.alertsNow.find((x) => x.fp === sil.dataset.sil);
      if (a) ACT.silence(a);
      return;
    }
    const exp = e.target.closest('[data-expire]');
    if (exp && !exp.disabled) ACT.expire(exp.dataset.expire);
  });
  $('#al-q', root).addEventListener('input', (e) => {
    f.q = e.target.value.toLowerCase();
    update();
  });
  const update = () => {
    const list = S.alertsNow.filter((a) => f.sev.has(a.sev) && (f.state === 'all' || a.state === f.state) && (!f.q || `${a.name} ${a.host}`.toLowerCase().includes(f.q)));
    const groups = new Map();
    for (const a of list) groups.set(a.name, [...(groups.get(a.name) || []), a]);
    const html = [...groups].map(([name, arr]) => {
      const a0 = arr[0];
      const fir = arr.filter((a) => a.state === 'firing').length;
      return `<div class="ag ${open.has(name) ? 'open' : ''}" data-name="${name}">
        <div class="ag-h">${ic('chevron-right', 16, 'chev')}${sevBadge(a0.sev)}<b>${name}</b><span class="badge">${arr.length}</span><span class="sub" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${arr.length > 1 ? `${fir} firing · ${esc(fold(arr.map((a) => a.host).filter(Boolean)))}` : esc(a0.summary)}</span>${a0.rack ? `<span class="badge">rack=${a0.rack}</span>` : ''}</div>
        <div class="ag-rows">${arr.map((a) => `<div class="ar"><span>${hostLink(a.host)}</span><span class="li-d">${esc(a.summary)}${a.state !== 'firing' ? ` <span class="badge">${a.state}</span>` : ''}</span><span class="li-time">${ago(a.since)}</span><span>${a.state === 'silenced' ? `<span class="badge">${ic('volume-x', 13)}silenced</span>` : `<button class="btn btn-sm" data-sil="${a.fp}" ${lockAttr()}>${ic('volume-x', 14)}Silence 2 h</button>`}</span></div>`).join('')}</div></div>`;
    }).join('') || `<div class="empty">${ic('check-circle', 30, 'ok-ic')}<h3>No alert matches</h3><p>Change the filters above.</p></div>`;
    const ge = $('#al-groups', root);
    if (ge._last !== html) { ge.innerHTML = html; ge._last = html; }
    const sils = S.silences.filter((s) => s.ends > Date.now());
    $('#sil-n', root).textContent = sils.length;
    patchList($('#al-sil', root), sils, (s) => `<div class="li"><div class="li-ic">${ic('volume-x', 15)}</div><div class="li-b"><div class="li-t mono" style="font-size:12px">${Object.entries(s.matchers).map(([k, v]) => `${k}="${v}"`).join(', ')}</div><div class="li-d">${esc(s.comment)} · ${esc(s.by)} · ends in ${Math.round((s.ends - Date.now()) / 60000)} min</div></div><button class="btn btn-sm btn-ghost" data-expire="${s.id}" ${lockAttr()}>Expire</button></div>`);
  };
  update();
  return { title: 'Alerts', update };
};

VIEWS.logs = (root) => {
  if (!canAct()) return restricted(root, 'Logs', 'Host logs');
  const f = { host: '', group: '', levels: new Set(['error', 'warning', 'info']), q: '', live: true };
  let lastId = 0;
  let paused = [];
  root.innerHTML = `
  <div class="page-h"><div><h1>Logs</h1><p class="sub">Loki on mg1:3100 · systemd journal of every host</p></div>
    <div class="page-actions"><button class="btn" id="open-explore">${ic('search')}Open in Explore ${ic('external', 13)}</button></div></div>
  <section class="card"><div class="card-b" style="padding-top:var(--pad);display:flex;flex-direction:column;gap:14px">
    <div class="filters">
      <input class="input mono" id="lg-host" placeholder="Hosts: g04, c[001-016]…" style="width:220px">
      <select class="input" id="lg-group"><option value="">Every group</option>${GROUPS.map((g) => `<option>${g.id}</option>`).join('')}</select>
      ${['error', 'warning', 'info'].map((l) => `<button class="chip" aria-pressed="true" data-lv="${l}"><span class="lv lv-${l}">${l}</span></button>`).join('')}
      <input class="input" id="lg-q" placeholder="Line contains…" style="width:220px">
      <button class="btn" id="lg-live" style="margin-inline-start:auto">${ic('pause', 14)}Pause</button>
    </div>
    <div class="q" id="lg-ql"></div>
  </div>
  <div class="logs" id="lg-list"></div>
  <div class="card-b" style="padding-top:12px;display:flex;justify-content:space-between" ><span class="sub" id="lg-meta"></span><span class="sub">Newest at the bottom · click a host to filter</span></div></section>`;
  const listEl = $('#lg-list', root);
  const match = (l) => {
    if (!f.levels.has(l.level)) return false;
    if (f.group && H(l.host)?.g.id !== f.group) return false;
    if (f.host) {
      if (f.host.includes('[')) {
        try { if (!expand(f.host).includes(l.host)) return false; } catch { return false; }
      } else if (!f.host.split(',').some((p) => l.host.startsWith(p.trim()))) return false;
    }
    if (f.q && !l.msg.toLowerCase().includes(f.q.toLowerCase())) return false;
    return true;
  };
  const query = () => {
    const sel = [`<span class="k">job</span>=<span class="s">"systemd-journal"</span>`];
    if (f.group) sel.push(`<span class="k">fn</span>=<span class="s">"${esc(f.group)}"</span>`);
    if (f.host) {
      let rx = `${f.host}.*`;
      if (f.host.includes('[')) {
        try {
          const l = expand(f.host);
          rx = l.slice(0, 4).join('|') + (l.length > 4 ? '|…' : '');
        } catch {
          rx = f.host;
        }
      }
      sel.push(`<span class="k">host</span>=~<span class="s">"${esc(rx)}"</span>`);
    }
    let q = `{${sel.join(', ')}}`;
    if (f.q) q += ` <span class="o">|=</span> <span class="s">"${esc(f.q)}"</span>`;
    if (f.levels.size < 3) q += ` <span class="o">|</span> <span class="k">level</span>=~<span class="s">"${[...f.levels].join('|')}"</span>`;
    return q;
  };
  const full = () => {
    const lines = S.logs.filter(match).slice(-300);
    listEl.innerHTML = lines.map((l) => logRow(l, f.q)).join('') || '<div class="empty">No line matches these filters</div>';
    listEl.scrollTop = listEl.scrollHeight;
    lastId = S.logSeq;
    $('#lg-ql', root).innerHTML = query();
  };
  const update = () => {
    const fresh = S.logs.filter((l) => l.id > lastId);
    lastId = S.logSeq;
    const now = Date.now();
    $('#lg-meta', root).textContent = `${S.logs.filter((l) => now - l.ts < 60000).length} lines in the last minute${paused.length ? ` · ${paused.length} new lines while paused` : ''}`;
    const m = fresh.filter(match);
    if (!m.length) return;
    if (!f.live) {
      paused.push(...m);
      return;
    }
    const stick = listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 30;
    if ($('.empty', listEl)) listEl.innerHTML = '';
    listEl.insertAdjacentHTML('beforeend', m.map((l) => logRow(l, f.q).replace('class="lr"', 'class="lr new"')).join(''));
    while (listEl.children.length > 400) listEl.firstChild.remove();
    if (stick) listEl.scrollTop = listEl.scrollHeight;
  };
  $('#lg-host', root).addEventListener('input', (e) => { f.host = e.target.value.trim(); full(); });
  $('#lg-group', root).addEventListener('change', (e) => { f.group = e.target.value; full(); });
  $('#lg-q', root).addEventListener('input', (e) => { f.q = e.target.value; full(); });
  $('#open-explore', root).addEventListener('click', () => extLink('explore', `?query=${$('#lg-ql', root).textContent}`));
  root.addEventListener('click', (e) => {
    const lv = e.target.closest('[data-lv]');
    if (lv) {
      const l = lv.dataset.lv;
      f.levels.has(l) ? f.levels.delete(l) : f.levels.add(l);
      lv.setAttribute('aria-pressed', f.levels.has(l));
      return full();
    }
    const hh = e.target.closest('[data-host]');
    if (hh) {
      f.host = hh.dataset.host;
      $('#lg-host', root).value = f.host;
      return full();
    }
    if (e.target.closest('#lg-live')) {
      f.live = !f.live;
      $('#lg-live', root).innerHTML = f.live ? `${ic('pause', 14)}Pause` : `${ic('play', 14)}Resume live`;
      if (f.live) {
        paused = [];
        full();
      }
    }
  });
  full();
  return { title: 'Logs', update };
};

/* ── Overlays: modal, menu, toast, drawer, palette ─────────────────────── */

const overlay = $('#overlay-root');
function closeOverlay() {
  overlay.innerHTML = '';
}

function openModal({ title, icon, tone, text, field, max = 200, confirm, danger, run }) {
  overlay.innerHTML = `<div class="scrim" data-close></div><div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-t">
    <div class="modal-h"><div class="li-ic ${tone}" style="width:40px;height:40px">${ic(icon, 20)}</div><div><h3 id="m-t">${esc(title)}</h3><p class="sub" style="margin-top:4px">${esc(text)}</p></div></div>
    ${field ? `<div class="modal-b"><div class="field"><label for="m-in">${field}</label><input class="input" id="m-in" maxlength="${max}" autocomplete="off"><span class="hint" id="m-h">Required · one line, ${max} characters at most</span></div></div>` : '<div style="height:8px"></div>'}
    <div class="modal-f"><button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="m-ok" ${field ? 'disabled' : ''}>${esc(confirm)}</button></div></div>`;
  const inp = $('#m-in', overlay);
  const ok = $('#m-ok', overlay);
  if (inp) {
    inp.focus();
    inp.addEventListener('input', () => {
      ok.disabled = !inp.value.trim();
      $('#m-h', overlay).textContent = `${inp.value.length}/${max} · one line`;
    });
    inp.addEventListener('keydown', (e) => e.key === 'Enter' && !ok.disabled && ok.click());
  }
  ok.addEventListener('click', () => {
    const v = inp ? inp.value.trim() : '';
    closeOverlay();
    run(v);
  });
  $$('[data-close]', overlay).forEach((b) => b.addEventListener('click', closeOverlay));
}

function openMenu(x, y, html, onPick, cls = '') {
  overlay.innerHTML = `<div class="scrim" style="background:none;backdrop-filter:none" data-close></div><div class="menu ${cls}" role="menu">${html}</div>`;
  const m = $('.menu', overlay);
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.min(x, innerWidth - r.width - 12)}px`;
  m.style.top = `${Math.min(y, innerHeight - r.height - 12)}px`;
  $('[data-close]', overlay).addEventListener('click', closeOverlay);
  m.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    closeOverlay();
    onPick(b);
  });
}

UI.toast = ({ tone = 'brand', icon = 'info', title, body = '', href, ttl = 5200 }) => {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<div class="li-ic tone-${tone}">${ic(icon, 16)}</div><div class="li-b"><div class="toast-t">${esc(title)}</div><div class="toast-d">${esc(body)}</div></div>`;
  if (href) {
    el.style.cursor = 'pointer';
    el.addEventListener('click', () => (location.hash = href));
  }
  $('#toasts').prepend(el);
  while ($('#toasts').children.length > 4) $('#toasts').lastChild.remove();
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 260);
  }, ttl);
  updateChrome();
};

UI.jobToast = (job) => {
  const el = document.createElement('div');
  el.className = 'toast';
  $('#toasts').prepend(el);
  const render = () => {
    const done = job.state !== 'running';
    el.innerHTML = `<div class="li-ic ${done ? (job.state === 'success' ? 'tone-ok' : 'tone-err') : 'tone-brand'}">${ic(done ? (job.state === 'success' ? 'check-circle' : 'x-circle') : 'refresh', 16)}</div><div class="li-b"><div class="toast-t">${cap(job.pack)} · ${esc(job.action)}</div><div class="toast-d"><span class="mono">${esc(fold(job.hosts))}</span> · job ${job.id} · ${done ? job.state : `${job.done}/${job.hosts.length}`}</div></div><div class="prog" style="width:${(job.done / job.hosts.length) * 100}%"></div>`;
  };
  render();
  const iv = setInterval(() => {
    render();
    if (job.state !== 'running') {
      clearInterval(iv);
      setTimeout(() => {
        el.classList.add('out');
        setTimeout(() => el.remove(), 260);
      }, 3200);
    }
  }, 200);
};

function extLink(kind, path = '') {
  UI.toast({ tone: 'brand', icon: 'external', title: `Opens ${cap(kind === 'explore' ? 'Grafana Explore' : kind)}`, body: `${EXT[kind]}${path} — a deep link in the real UI; the mockup has no Grafana behind it.` });
}

document.addEventListener('click', (e) => {
  const x = e.target.closest('[data-ext]');
  if (x) {
    e.preventDefault();
    extLink(x.dataset.ext, x.dataset.path || '');
  }
});

/* Customizer — the same choices as the Cosmos Customizer. */
const APP_DEFAULT = { theme: 'deep-blue', accent: 'blue', density: 'default', radius: 'default', font: 'outfit', textSize: 'default', sidebar: 'expanded', container: 'full' };
let appearance = { ...APP_DEFAULT, ...(JSON.parse(localStorage.getItem('bbui.appearance') || 'null') || {}) };
const ACCENTS = { blue: '#465fff', indigo: '#5963e9', violet: '#8a49f5', purple: '#b234d4', rose: '#d81e70', teal: '#038378', cyan: '#017f9d', graphite: '#707580', red: '#de1f2d', orange: '#c04f01', amber: '#a46800', green: '#02863c' };
const THEMES = { light: ['Light', '#f9fafb', '#ffffff', '#e4e7ec'], sand: ['Sand', '#f9f5eb', '#fffcf7', '#e8dfcf'], dark: ['Dark', '#0a0a0a', '#141414', '#262626'], 'deep-blue': ['Deep blue', '#0c111d', '#121a2b', '#1f2a3d'] };

function applyAppearance(a) {
  const r = document.documentElement;
  r.classList.remove('sand', 'dark', 'deep-blue');
  if (a.theme !== 'light') r.classList.add(a.theme);
  r.dataset.accent = a.accent;
  r.dataset.density = a.density;
  r.dataset.radius = a.radius;
  if (a.font === 'outfit') delete r.dataset.font;
  else r.dataset.font = a.font;
  if (a.textSize === 'default') delete r.dataset.textSize;
  else r.dataset.textSize = a.textSize;
  $('#app').dataset.sidebar = a.sidebar;
  $('#app').dataset.container = a.container;
  localStorage.setItem('bbui.appearance', JSON.stringify(a));
}

function segRow(key, opts) {
  return `<div class="cz-seg"><div class="seg" role="group">${opts.map(([v, l]) => `<button aria-pressed="${appearance[key] === v}" data-k="${key}" data-v="${v}">${l}</button>`).join('')}</div></div>`;
}

function openCustomizer() {
  const render = () => {
    overlay.innerHTML = `<div class="scrim" data-close style="background:rgb(0 0 0 / .25);backdrop-filter:none"></div><aside class="drawer" role="dialog" aria-label="Customize">
      <div class="drawer-h"><div><h3>Customize</h3><p class="sub">Cosmos Customizer · applied live, saved in this browser</p></div><button class="icon-btn" data-close aria-label="Close">${ic('x')}</button></div>
      <div class="drawer-b">
        <div class="cz-sec"><h4>Theme</h4><div class="themes">${Object.entries(THEMES).map(([k, [l, bg, p, b]]) => `<button class="theme-card" aria-pressed="${appearance.theme === k}" data-k="theme" data-v="${k}"><span class="tc-prev" style="background:${bg}"><i style="background:${p};border-inline-end:1px solid ${b}"></i><span class="tc-main"><i style="background:${ACCENTS[appearance.accent]};width:40%"></i><i style="background:${b}"></i><i style="background:${b};width:70%"></i></span></span>${l}</button>`).join('')}</div></div>
        <div class="cz-sec"><h4>Accent</h4><div class="accents">${Object.entries(ACCENTS).map(([k, c]) => `<button class="acc" aria-pressed="${appearance.accent === k}" data-k="accent" data-v="${k}" style="background:${c};color:${c}" aria-label="${k}" data-tip="${cap(k)}"></button>`).join('')}</div></div>
        <div class="cz-sec"><h4>Density</h4>${segRow('density', [['compact', 'Compact'], ['default', 'Default'], ['comfortable', 'Comfortable']])}</div>
        <div class="cz-sec"><h4>Corner radius</h4>${segRow('radius', [['none', 'None'], ['sm', 'Small'], ['default', 'Default'], ['lg', 'Large']])}</div>
        <div class="cz-sec"><h4>Font</h4>${segRow('font', [['outfit', 'Outfit'], ['system', 'System'], ['mono', 'Mono']])}</div>
        <div class="cz-sec"><h4>Text size</h4>${segRow('textSize', [['sm', 'S'], ['default', 'M'], ['lg', 'L'], ['xl', 'XL']])}</div>
        <div class="cz-sec"><h4>Sidebar</h4>${segRow('sidebar', [['expanded', 'Expanded'], ['collapsed', 'Collapsed']])}</div>
        <div class="cz-sec"><h4>Container</h4>${segRow('container', [['full', 'Full width'], ['boxed', 'Boxed']])}</div>
      </div>
      <div class="drawer-f"><button class="btn" id="cz-reset">${ic('reset', 15)}Reset</button><button class="btn" id="cz-copy">${ic('copy', 15)}Copy config</button></div></aside>`;
    $$('[data-close]', overlay).forEach((b) => b.addEventListener('click', closeOverlay));
    $('.drawer', overlay).addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      appearance = { ...appearance, [b.dataset.k]: b.dataset.v };
      applyAppearance(appearance);
      const y = $('.drawer-b', overlay).scrollTop;
      render();
      $('.drawer-b', overlay).scrollTop = y;
    });
    $('#cz-reset', overlay).addEventListener('click', () => {
      appearance = { ...APP_DEFAULT };
      applyAppearance(appearance);
      render();
    });
    $('#cz-copy', overlay).addEventListener('click', () => {
      navigator.clipboard?.writeText(JSON.stringify(appearance, null, 2)).catch(() => {});
      UI.toast({ tone: 'ok', icon: 'copy', title: 'Configuration copied', body: 'Paste it in the CustomizerValue of the app.' });
    });
  };
  render();
}

/* Command palette (Ctrl K). */
function openPalette() {
  overlay.innerHTML = `<div class="scrim" data-close></div><div class="palette" role="dialog" aria-label="Search">
    <div class="palette-in">${ic('search', 18, 'muted')}<input id="pl-in" placeholder="Search hosts, pages, actions — try g042 or c[129-132]" autocomplete="off"><kbd>Esc</kbd></div>
    <div class="palette-list" id="pl-list"></div></div>`;
  const inp = $('#pl-in', overlay);
  const listEl = $('#pl-list', overlay);
  let items = [];
  let sel = 0;
  const pages = [['Overview', '#/', 'layout-dashboard'], ['Slurm', '#/slurm', 'cpu'], ['Alerts', '#/alerts', 'bell'], ['Logs', '#/logs', 'file-text']];
  const render = () => {
    const q = inp.value.trim().toLowerCase();
    items = [];
    let html = '';
    let set = null;
    if (q.includes('[')) {
      try {
        set = expand(q).filter((n) => H(n));
      } catch {
        set = null;
      }
    }
    if (set && set.length && canAct()) {
      html += '<div class="pl-sec">Node set</div>';
      for (const [act, label, icn] of [['probe', 'Probe now', 'refresh'], ['drain', 'Drain in Slurm…', 'circle-pause'], ['maint-start', 'Start maintenance…', 'wrench'], ['power-reset', 'Power reset…', 'power']]) {
        items.push({ act, hosts: set });
        html += `<div class="pl-it" data-i="${items.length - 1}">${ic(icn, 16)}<span>${label} <span class="mono">${esc(fold(set))}</span></span><span class="r">${set.length} hosts</span></div>`;
      }
    }
    const pg = pages.filter(([l]) => !q || l.toLowerCase().includes(q));
    if (pg.length) {
      html += '<div class="pl-sec">Pages</div>';
      for (const [l, href, icn] of pg) {
        items.push({ href });
        html += `<div class="pl-it" data-i="${items.length - 1}">${ic(icn, 16)}<span>${l}</span></div>`;
      }
    }
    if (canAct()) {
      const hs = S.hosts.filter((h) => !q || h.name.startsWith(q) || h.g.id.includes(q)).slice(0, 8);
      if (hs.length && !set) {
        html += '<div class="pl-sec">Hosts</div>';
        for (const h of hs) {
          items.push({ href: `#/hosts/${h.name}` });
          html += `<div class="pl-it" data-i="${items.length - 1}">${ic('server', 16)}<span class="mono">${h.name}</span>${stBadge(fedState(h))}<span class="r">${h.g.id}</span></div>`;
        }
      }
    }
    listEl.innerHTML = html || '<div class="empty">No match</div>';
    sel = Math.min(sel, items.length - 1);
    $$('.pl-it', listEl).forEach((el, i) => el.setAttribute('aria-selected', i === sel));
  };
  const go = (i) => {
    const it = items[i];
    if (!it) return;
    closeOverlay();
    if (it.href) location.hash = it.href;
    else if (it.act === 'power-reset') openModal({ title: `Power reset ${fold(it.hosts)}?`, icon: 'power', tone: 'tone-err', text: `${it.hosts.length} hosts: running jobs are killed.`, confirm: 'Reset', danger: true, run: () => ACT.power(it.hosts, 'reset') });
    else hostAction(it.act, it.hosts);
  };
  inp.addEventListener('input', () => { sel = 0; render(); });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); render(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
    if (e.key === 'Enter') go(sel);
  });
  listEl.addEventListener('click', (e) => {
    const it = e.target.closest('[data-i]');
    if (it) go(Number(it.dataset.i));
  });
  $('[data-close]', overlay).addEventListener('click', closeOverlay);
  render();
  inp.focus();
}

/* Director. */
UI.renderDirector = () => {
  const el = $('#director');
  if (el.hidden) return;
  const sc = DIRECTOR.scen;
  el.innerHTML = `<div class="dir-h">${ic('clapper', 18)}<b>Director</b><span class="badge b-brand">presenter only</span><button class="icon-btn" id="dir-x" aria-label="Close" style="width:30px;height:30px">${ic('x', 15)}</button></div>
    <div class="dir-b">
      <div class="seg" style="width:100%">${SCENARIOS.map((s) => `<button style="flex:1" aria-pressed="${sc?.id === s.id}" data-sc="${s.id}">${s.title}</button>`).join('')}</div>
      ${sc ? `<p class="sub">${esc(sc.desc)}</p><ol class="steps">${sc.steps.map((s, i) => `<li class="${i < DIRECTOR.step ? 'done' : i === DIRECTOR.step ? 'cur' : ''}"><span class="n">${i < DIRECTOR.step ? '✓' : i + 1}</span><span>${esc(s.label)}</span></li>`).join('')}</ol>` : '<p class="sub">Pick a scenario. Next step: the button, → or Page Down (presenter remotes).</p>'}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm" id="dir-stale">${ic('snow', 14)}${S.src.operation.frozen ? 'Unfreeze Operation' : 'Freeze Operation data'}</button><button class="btn btn-sm" id="dir-reset">${ic('reset', 14)}Reset cluster</button></div>
    </div>
    <div class="dir-f"><button class="btn btn-primary" id="dir-next" ${!sc || DIRECTOR.step >= sc.steps.length - 1 ? 'disabled' : ''}>${ic('next', 14)}${DIRECTOR.step < 0 ? 'Start' : 'Next step'}</button>
      <button class="btn" id="dir-auto" ${!sc ? 'disabled' : ''}>${ic(DIRECTOR.auto ? 'pause' : 'play', 14)}${DIRECTOR.auto ? 'Pause' : 'Autoplay'}</button>
      <label><input type="checkbox" id="dir-follow" ${DIRECTOR.follow ? 'checked' : ''}>Follow</label></div>`;
  $('#dir-x').onclick = () => { el.hidden = true; };
  $$('[data-sc]', el).forEach((b) => (b.onclick = () => { directorSelect(b.dataset.sc); UI.renderDirector(); }));
  $('#dir-next').onclick = () => directorNext();
  $('#dir-auto').onclick = () => {
    DIRECTOR.auto = !DIRECTOR.auto;
    clearTimeout(DIRECTOR.timer);
    if (DIRECTOR.auto) directorNext();
    else UI.renderDirector();
  };
  $('#dir-follow').onchange = (e) => { DIRECTOR.follow = e.target.checked; };
  $('#dir-stale').onclick = () => {
    const op = S.src.operation;
    op.frozen = !op.frozen;
    op.asOf = op.frozen ? Date.now() - 200e3 : Date.now();
    UI.toast({ tone: op.frozen ? 'warn' : 'ok', icon: 'snow', title: op.frozen ? 'Operation stopped refreshing' : 'Operation is back', body: op.frozen ? 'Its data is older than 3 × its refresh period: BlueBanquise shows it grey, never green.' : 'Fresh power states again.' });
    UI.renderDirector();
    emit();
  };
  $('#dir-reset').onclick = () => {
    clearTimeout(DIRECTOR.timer);
    initModel();
    DIRECTOR.step = -1;
    DIRECTOR.auto = false;
    route();
    UI.renderDirector();
    UI.toast({ tone: 'ok', icon: 'reset', title: 'Cluster reset', body: 'Back to the baseline state.' });
  };
};

function toggleDirector(force) {
  const el = $('#director');
  el.hidden = force === undefined ? !el.hidden : !force;
  $('#open-director').hidden = false;
  if (!el.hidden && !DIRECTOR.scen) directorSelect('gpu');
  UI.renderDirector();
}

/* ── Chrome: nav, topbar, menus ────────────────────────────────────────── */

function renderNav() {
  $('#nav').innerHTML = `
    <div class="nav-sec">Monitoring</div>
    <a href="#/" data-r="overview">${ic('layout-dashboard', 19)}<span>Overview</span></a>
    <a href="#/slurm" data-r="slurm">${ic('cpu', 19)}<span>Slurm</span><em class="nav-count" id="nc-slurm"></em></a>
    <a href="#/alerts" data-r="alerts">${ic('bell', 19)}<span>Alerts</span><em class="nav-count err" id="nc-alerts"></em></a>
    <a href="#/logs" data-r="logs">${ic('file-text', 19)}<span>Logs</span></a>
    <div class="nav-sec">Watch list</div>
    <div id="nav-watch"></div>
    <div class="nav-sec">Tools</div>
    <a href="#" data-ext="grafana" data-path="">${ic('chart', 19)}<span>Grafana</span>${ic('external', 13, 'ext')}</a>
    <a href="#" data-ext="alertmanager" data-path="">${ic('bell', 19)}<span>Alertmanager</span>${ic('external', 13, 'ext')}</a>
    <a href="#" data-ext="prometheus" data-path="">${ic('flame', 19)}<span>Prometheus</span>${ic('external', 13, 'ext')}</a>
    <a href="#" data-ext="explore" data-path="">${ic('search', 19)}<span>Loki · Explore</span>${ic('external', 13, 'ext')}</a>`;
}

function updateChrome() {
  if (!S) return;
  const firing = S.alertsNow.filter((a) => a.state === 'firing').length;
  const ncA = $('#nc-alerts');
  if (ncA) ncA.textContent = firing || '';
  const ncS = $('#nc-slurm');
  if (ncS) ncS.textContent = S.hosts.filter((h) => h.sl && (h.sl.drain || h.sl.down)).length || '';
  const watch = S.hosts.filter((h) => fedState(h) !== 'ok' && h.sup.probed).sort((a, b) => PRIO[fedState(b)] - PRIO[fedState(a)]).slice(0, 6);
  const wh = watch.map((h) => `<a href="${canAct() ? `#/hosts/${h.name}` : '#/'}" data-h="${h.name}"><span class="dot d-${{ error: 'err', maintenance: 'maint', unknown: 'unk', ok: 'ok' }[fedState(h)]}" style="margin:0 6px"></span><span class="mono" style="font-size:13px">${h.name}</span><em class="nav-count">${h.g.id.replace('fn_', '')}</em></a>`).join('');
  const we = $('#nav-watch');
  if (we && we._last !== wh) { we.innerHTML = wh; we._last = wh; }
  const unread = S.notifs.filter((n) => !n.read).length;
  $('#notif-btn').innerHTML = `${ic('bell', 18)}<span class="dotn">${unread || ''}</span>`;
  const now = Date.now();
  const stale = isStale('operation');
  const sf = `<span class="sf-dots">${['ok', 'ok', 'ok', 'ok', 'ok', 'ok'].map((s, i) => `<span class="dot ${i === 1 && stale ? 'd-warn' : 'd-ok'}"></span>`).join('')}</span><span class="sf-t">6 sources · ${stale ? '1 with old data' : 'all fresh'}</span>`;
  const fe = $('#side-foot');
  if (fe._last !== sf) { fe.innerHTML = sf; fe._last = sf; }
  if (tipOwner?.dataset?.h) tipEl.innerHTML = hostTip(tipOwner.dataset.h);
  void now;
}

function setupChrome() {
  renderNav();
  $('#sb-toggle').innerHTML = ic('panel-left', 18);
  $('#sb-toggle').onclick = () => {
    appearance = { ...appearance, sidebar: appearance.sidebar === 'collapsed' ? 'expanded' : 'collapsed' };
    applyAppearance(appearance);
  };
  $('#open-palette').innerHTML = `${ic('search', 16)}<span>Search hosts, pages, actions…</span><kbd>Ctrl K</kbd>`;
  $('#open-palette').onclick = openPalette;
  $('#custom-btn').innerHTML = ic('sliders', 18);
  $('#custom-btn').onclick = openCustomizer;
  $('#open-director').innerHTML = ic('clapper', 18);
  $('#open-director').onclick = () => toggleDirector();
  $('#notif-btn').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const list = S.notifs.slice(0, 14);
    openMenu(r.right - 380, r.bottom + 8, `<div class="menu-h" style="display:flex;justify-content:space-between;padding:12px 14px"><b style="color:var(--text)">Notifications</b><span>${list.length}</span></div>${list.map((n) => `<div class="li"><div class="li-ic tone-${n.tone}">${ic(n.icon || 'info', 15)}</div><div class="li-b"><div class="li-t" style="font-size:13px">${esc(n.title)}</div><div class="li-d">${esc(n.body)}</div></div><div class="li-time">${ago(n.ts)}</div></div>`).join('') || '<div class="empty">Nothing yet</div>'}`, () => {}, 'notif-menu');
    S.notifs.forEach((n) => (n.read = true));
    updateChrome();
  };
  $('#user-btn').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const roles = [['viewer', 'Overview, map and alerts'], ['operator', 'Host pages and every action'], ['admin', 'Operator + inventory editing (later)']];
    openMenu(r.right - 260, r.bottom + 8, `<div class="menu-h">Signed in as <b style="color:var(--text)">jdoe</b> · demo role switcher</div>${roles.map(([k, d]) => `<button data-role="${k}">${ic(k === 'viewer' ? 'eye' : k === 'operator' ? 'user' : 'shield', 16)}<span>${cap(k)}<small>${d}</small></span>${S.role === k ? ic('check', 15, 'check') : ''}</button>`).join('')}<hr><button data-role="director">${ic('clapper', 16)}<span>Director<small>Scripted incidents · Shift+D</small></span></button>`, (b) => {
      if (b.dataset.role === 'director') return toggleDirector(true);
      S.role = b.dataset.role;
      $('#role-label').textContent = S.role;
      UI.toast({ tone: 'brand', icon: 'user', title: `You are now ${S.role === 'admin' ? 'an' : 'a'} ${S.role}`, body: S.role === 'viewer' ? 'Host pages and actions are locked, as in the BlueBanquise packs.' : 'Host pages and actions are open.' });
      route();
    }, '');
  };
  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
    } else if (e.key === 'Escape') {
      closeOverlay();
    } else if (e.shiftKey && e.key.toLowerCase() === 'd' && !typing) {
      toggleDirector();
    } else if ((e.key === 'ArrowRight' || e.key === 'PageDown') && !typing && !$('#director').hidden && DIRECTOR.scen) {
      e.preventDefault();
      directorNext();
    }
  });
}

/* ── Router & boot ─────────────────────────────────────────────────────── */

let currentView = null;
const ROUTES = [
  [/^#\/hosts\/([\w.-]+)$/, 'host'],
  [/^#\/slurm$/, 'slurm'],
  [/^#\/alerts$/, 'alerts'],
  [/^#\/logs$/, 'logs'],
];

function route() {
  const hash = location.hash || '#/';
  let name = 'overview';
  let params = [];
  for (const [re, n] of ROUTES) {
    const m = hash.match(re);
    if (m) {
      name = n;
      params = m.slice(1);
      break;
    }
  }
  currentView?.unmount?.();
  hideTip();
  const root = $('#view');
  root.innerHTML = '';
  currentView = VIEWS[name](root, ...params);
  $('#top-title').textContent = currentView.title;
  document.title = `${currentView.title} · BlueBanquise UI`;
  $$('#nav a[data-r]').forEach((a) => a.classList.toggle('active', a.dataset.r === name));
  window.scrollTo(0, 0);
}

subs.add(() => {
  currentView?.update?.();
  updateChrome();
});

applyAppearance(appearance);
initModel();
setupChrome();
window.addEventListener('hashchange', route);
route();
updateChrome();
if (new URLSearchParams(location.search).has('director')) toggleDirector(true);
setInterval(tick, 1000);
