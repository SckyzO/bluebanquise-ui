'use strict';
/* BlueBanquise UI mockup — simulated cluster, actions and scenarios.
   Rules kept from the BlueBanquise packs (bluebanquise/user_interface READMEs):
   latched errors until acknowledged, no probe loop / events / actions in maintenance,
   powered-off is not an Operation error, old data turns grey (3 × refresh), federated
   priority maintenance > error > unknown > ok, Slurm drained = maintenance, down = error. */

/* ── Utilities ─────────────────────────────────────────────────────────── */

const UI = {}; // filled by ui.js

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let rand = mulberry32(20261211);
const ri = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad = (n, w = 2) => String(n).padStart(w, '0');
const hex = (n = 4) => Array.from({ length: n }, () => '0123456789abcdef'[ri(0, 15)]).join('');
const last = (arr) => arr[arr.length - 1];
const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
const fmtTime = (ts) => {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
const ago = (ts) => {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${pad(m % 60)}m ago`;
  return `${Math.floor(h / 24)}d ago`;
};
const dur = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}:${pad(m)}:${pad(s % 60)}`;
  return `${m}:${pad(s % 60)}`;
};
const strHash = (s) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
};

/* ── Node sets: c[001-004,010] ↔ list ─────────────────────────────────── */

function expand(ns) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of String(ns).replace(/\s+/g, '')) {
    if (ch === '[') depth++;
    if (ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) parts.push(cur);
  const out = [];
  for (const p of parts) {
    const m = p.match(/^([^[]*)\[([^\]]+)\](.*)$/);
    if (!m) {
      out.push(p);
      continue;
    }
    for (const r of m[2].split(',')) {
      const [a, b] = r.split('-');
      if (b === undefined) {
        out.push(m[1] + a + m[3]);
        continue;
      }
      const s = parseInt(a, 10);
      const e = parseInt(b, 10);
      if (Number.isNaN(s) || Number.isNaN(e) || e < s) throw new Error(`invalid range "${r}"`);
      for (let i = s; i <= e; i++) out.push(m[1] + String(i).padStart(a.length, '0') + m[3]);
    }
  }
  return out;
}

function fold(names) {
  const groups = new Map();
  for (const n of names) {
    const m = n.match(/^(.*?)(\d+)$/);
    const key = m ? `${m[1]}|${m[2].length}` : n;
    if (!groups.has(key)) groups.set(key, m ? [] : null);
    if (m) groups.get(key).push(parseInt(m[2], 10));
  }
  return [...groups]
    .map(([key, nums]) => {
      if (nums === null) return key;
      const [pre, w] = key.split('|');
      const width = Number(w);
      const p = (x) => String(x).padStart(width, '0');
      const sorted = [...new Set(nums)].sort((a, b) => a - b);
      if (sorted.length === 1) return pre + p(sorted[0]);
      const ranges = [];
      let start = sorted[0];
      let prev = sorted[0];
      for (const x of [...sorted.slice(1), Infinity]) {
        if (x === prev + 1) {
          prev = x;
          continue;
        }
        ranges.push(start === prev ? p(start) : `${p(start)}-${p(prev)}`);
        start = prev = x;
      }
      return `${pre}[${ranges.join(',')}]`;
    })
    .join(',');
}

/* ── Inventory ─────────────────────────────────────────────────────────── */

const GROUPS = [
  { id: 'fn_compute', label: 'Compute', ns: 'c[001-384]', hw: 'hw_supermicro_as2125', os: 'os_rocky9', net: 2, part: 'cpu', cpus: 128, mem: 512, big: true },
  { id: 'fn_gpu', label: 'GPU', ns: 'g[001-064]', hw: 'hw_dell_xe8640', os: 'os_rocky9', net: 4, part: 'gpu', cpus: 96, gpus: 4, mem: 1024, big: true },
  { id: 'fn_management', label: 'Management', ns: 'mg[1-2]', hw: 'hw_dell_r660', os: 'os_rocky9', net: 0 },
  { id: 'fn_login', label: 'Login', ns: 'login[1-4]', hw: 'hw_dell_r660', os: 'os_rocky9', net: 1 },
  { id: 'fn_storage', label: 'Storage', ns: 'mds[1-2],io[01-24]', hw: 'hw_dell_r760xd2', os: 'os_rocky9', net: 5 },
  { id: 'fn_service', label: 'Services', ns: 'svc[1-8]', hw: 'hw_dell_r660', os: 'os_rocky9', net: 6 },
];
for (const g of GROUPS) g.hosts = expand(g.ns);

const USERS = ['adupont', 'bmartin', 'cnguyen', 'dlaurent', 'emoreau', 'fpetit', 'glambert', 'hroux', 'ivincent', 'jgarnier'];
const ACCOUNTS = ['climate', 'cfd', 'genomics', 'ai-lab', 'materials', 'astro'];
const JOBNAMES = {
  cpu: ['wrf_run', 'gromacs_md', 'openfoam_les', 'cp2k_opt', 'nemo_ocean', 'vasp_relax', 'lammps_eq', 'namd_sim', 'quantum_esp'],
  gpu: ['train_llm', 'pytorch_ddp', 'alphafold', 'gromacs_gpu', 'jax_sweep', 'vllm_bench', 'diffusion_ft'],
};
const EXT = {
  grafana: 'http://mg1:3000/d/bb-node/node',
  explore: 'http://mg1:3000/explore',
  alertmanager: 'http://mg1:9093',
  prometheus: 'http://mg1:9090',
};

function probesFor(g) {
  const svc = g.part
    ? `sshd,slurmd${g.gpus ? ',nvidia-persistenced' : ''}`
    : g.id === 'fn_storage'
      ? 'sshd,lnet'
      : g.id === 'fn_management'
        ? 'sshd,httpd,slurmctld'
        : 'sshd,chronyd';
  const p = [
    ['check_bmc', ''],
    ['ssh_check_dmesg_errors', 'crit'],
    ['ssh_check_fs_usage', '/ 90'],
    ['ssh_check_services', svc],
  ];
  if (g.id === 'fn_compute') p.push(['ssh_check_ib_errors', ''], ['ssh_check_mce_errors', ''], ['ssh_check_ram_ecc_errors', '']);
  if (g.gpus) p.push(['ssh_check_gpu_nvidia', '85'], ['ssh_check_ib_errors', ''], ['ssh_check_pcie_aer_errors', '']);
  if (g.id === 'fn_storage') p.push(['ssh_check_disk_smart', ''], ['ssh_check_ib_errors', '']);
  if (g.id === 'fn_login') p.push(['ssh_check_fs_mount', '/scratch 10.20.5.1@o2ib:/scratch']);
  p.sort((a, b) => a[0].localeCompare(b[0]));
  return [['ssh', ''], ...p, ...(g.part ? [['drift', '']] : [])];
}

const OK_OUT = {
  ssh: (h) => `SSH gate ok in ${8 + (strHash(h.name) % 30)} ms`,
  check_bmc: () => 'Redfish: System OK, Chassis OK · no Critical or Warning entry in 24 h',
  ssh_check_dmesg_errors: () => 'No kernel log entry at level crit',
  ssh_check_fs_usage: (h) => `/ used ${18 + (strHash(h.name) % 28)}% (threshold 90%)`,
  ssh_check_services: (h, a) => a.split(',').map((s) => `${s} active`).join(' · '),
  ssh_check_ib_errors: () => 'mlx5_0 port 1: every error counter at 0',
  ssh_check_mce_errors: () => 'No Machine Check Exception',
  ssh_check_ram_ecc_errors: () => 'EDAC: 0 corrected, 0 uncorrected · mcelog clean',
  ssh_check_gpu_nvidia: (h) =>
    `4 × NVIDIA H100 80GB HBM3 · max ${Math.round(last(h.m.temp) || 40)} °C · no Xid · no uncorrected ECC`,
  ssh_check_pcie_aer_errors: () => 'No PCIe AER event',
  ssh_check_disk_smart: () => '14 disks · SMART overall-health PASSED',
  ssh_check_fs_mount: () => '/scratch mounted from 10.20.5.1@o2ib:/scratch',
  drift: () => 'Matches the inventory (9 values compared)',
};

/* ── State ─────────────────────────────────────────────────────────────── */

let S = null;
const subs = new Set();
let emitPending = false;
function emit() {
  if (emitPending) return;
  emitPending = true;
  requestAnimationFrame(() => {
    emitPending = false;
    for (const f of subs) f();
  });
}

function initModel() {
  rand = mulberry32(20261211);
  const now = Date.now();
  S = {
    role: S?.role || 'operator',
    user: 'jdoe',
    hosts: [],
    by: new Map(),
    events: [],
    jobs: [],
    running: new Map(),
    pending: [],
    nextJob: 48120,
    logs: [],
    logSeq: 0,
    alertsStatic: [],
    alertsNow: [],
    firing: new Set(),
    groupWait: new Map(),
    silences: [],
    notifs: [],
    series: { t: [], power: [], alloc: [] },
    src: {
      supervision: { label: 'Supervision', version: '1.1.0', refresh: 1800 },
      operation: { label: 'Operation', version: '1.0.0', refresh: 60, asOf: now - 21000, frozen: false },
      slurm: { label: 'Slurm', version: '1.0.0', refresh: 30, asOf: now - 9000 },
    },
    probeCursor: 0,
    ready: false,
  };
  for (const g of GROUPS) for (const name of g.hosts) addHost(name, g, now);
  baseline(now);
  let guard = 0;
  while (utilisation() < 0.8 && guard++ < 900) spawnJob({ start: now - ri(60, 30000) * 1000 });
  for (let i = 0; i < 46; i++) submitJob(now - ri(30, 7200) * 1000);
  seedHistory(now);
  for (let i = 0; i < 260; i++) genLog(now - (260 - i) * 700);
  computeAlerts(true);
  S.ready = true;
}

function addHost(name, g, now) {
  const num = parseInt(name.replace(/^\D+/, ''), 10) || 1;
  const sub = g.net * 2 + Math.floor((num - 1) / 250);
  const h = {
    name,
    g,
    num,
    ip: `10.10.${sub}.${((num - 1) % 250) + 1}`,
    ibIp: g.id === 'fn_management' || g.id === 'fn_service' ? null : `10.20.${sub}.${((num - 1) % 250) + 1}`,
    bmcIp: `10.30.${sub}.${((num - 1) % 250) + 1}`,
    rack: g.id === 'fn_compute' ? `r${pad(Math.floor((num - 1) / 32) + 1)}` : g.id === 'fn_gpu' ? `g${pad(Math.floor((num - 1) / 16) + 1)}` : 'r00',
    probes: probesFor(g),
    sup: { probed: true, failed: [], out: {}, latched: false, errSince: 0, last: now - ri(20, 1700) * 1000, maint: null },
    pw: { state: 'on', text: 'on' },
    sl: g.part ? { cpus: g.cpus, alloc: 0, jobs: [], drain: false, down: false, reason: '', by: '', since: 0 } : null,
    m: { load: [], mem: [], temp: [], watts: [] },
    base: { mem: 14 + rand() * 18 },
    fault: null,
    tempBoost: 0,
    events: [],
    console: null,
    flashUntil: 0,
    booting: 0,
    nopower: false,
  };
  S.hosts.push(h);
  S.by.set(name, h);
}

function H(name) {
  return S.by.get(name);
}

function baseline(now) {
  const hr = 3600e3;
  // c017: kernel I/O errors, latched, drained by the on_fail action 3 h ago.
  const c017 = H('c017');
  c017.fault = { ssh_check_dmesg_errors: 'EXT4-fs error (device nvme0n1p3): ext4_find_entry:1455: inode #131074: comm slurmstepd: reading directory lblock 0' };
  setFailed(c017, now - 3 * hr);
  c017.sl.drain = true;
  Object.assign(c017.sl, { reason: 'supervision: ssh_check_dmesg_errors', by: 'supervision', since: now - 3 * hr });
  pushEvent(c017, 'supervision', 'Error', 'failed: ssh_check_dmesg_errors', 'supervision', now - 3 * hr);
  pushEvent(c017, 'supervision', 'Action', 'on_fail: scontrol update nodename=c017 state=drain reason="supervision: ssh_check_dmesg_errors" → exit 0', 'supervision', now - 3 * hr + 2000);
  // io07: SMART failing disk, latched.
  const io07 = H('io07');
  io07.fault = { ssh_check_disk_smart: '/dev/sdk: SMART overall-health FAILED · 8 currently unreadable (pending) sectors' };
  setFailed(io07, now - 52 * 60e3);
  pushEvent(io07, 'supervision', 'Error', 'failed: ssh_check_disk_smart', 'supervision', now - 52 * 60e3);
  // c145: slurmd not responding.
  const c145 = H('c145');
  c145.fault = { ssh_check_services: 'slurmd inactive (failed) · sshd active' };
  setFailed(c145, now - 41 * 60e3);
  Object.assign(c145.sl, { down: true, reason: 'Not responding', by: 'slurm', since: now - 41 * 60e3 });
  pushEvent(c145, 'supervision', 'Error', 'failed: ssh_check_services', 'supervision', now - 41 * 60e3);
  // c330: BMC does not answer (Operation error) and check_bmc fails.
  const c330 = H('c330');
  c330.pw = { state: 'bmc', text: 'BMC error: Redfish timeout after 10 s' };
  c330.fault = { check_bmc: 'Redfish: no answer from c330-bmc (10.30.5.80) after 10 s' };
  setFailed(c330, now - 2.2 * hr);
  pushEvent(c330, 'supervision', 'Error', 'failed: check_bmc', 'supervision', now - 2.2 * hr);
  // c211, c212: DIMM swap, maintenance + drained; c212 powered off.
  for (const n of ['c211', 'c212']) {
    const h = H(n);
    h.sup.maint = { reason: 'DIMM B2 swap', by: 'jdoe', since: now - 2 * hr };
    Object.assign(h.sl, { drain: true, reason: '[jdoe] DIMM B2 swap', by: 'jdoe', since: now - 2 * hr - 60e3 });
    pushEvent(h, 'supervision', 'MaintenanceStart', 'DIMM B2 swap', 'jdoe', now - 2 * hr);
  }
  H('c212').pw = { state: 'off', text: 'off' };
  // g013: GPU firmware update.
  const g013 = H('g013');
  g013.sup.maint = { reason: 'GPU firmware update', by: 'mlefevre', since: now - 5 * hr };
  Object.assign(g013.sl, { drain: true, reason: '[mlefevre] GPU firmware update', by: 'mlefevre', since: now - 5 * hr });
  pushEvent(g013, 'supervision', 'MaintenanceStart', 'GPU firmware update', 'mlefevre', now - 5 * hr);
  pushEvent(g013, 'supervision', 'Note', 'Firmware 96.00.AF staged, waiting for vendor ack', 'mlefevre', now - 4 * hr);
  // c098: drained by an admin, IB link flapping.
  Object.assign(H('c098').sl, { drain: true, reason: '[mlefevre] IB link flapping, investigating', by: 'mlefevre', since: now - 26 * hr });
  // g042: runs a long training job, the one the GPU scenario requeues.
  const g042 = H('g042');
  const train = { id: 48107, name: 'train_llm', user: 'cnguyen', account: 'ai-lab', part: 'gpu', n: 1, shared: false, per: g042.sl.cpus, nodes: ['g042'], cpus: g042.sl.cpus, start: now - 5.3 * hr, limit: 48 * hr, pinned: true };
  g042.sl.alloc = train.cpus;
  g042.sl.jobs.push(train.id);
  S.running.set(train.id, train);
  // c301-c303: just added to the inventory, never probed.
  for (const n of ['c301', 'c302', 'c303']) H(n).sup.probed = false;

  S.jobs.push(
    mkDoneJob('operation', 'power off', ['c212'], 'jdoe', now - 2 * hr + 90e3),
    mkDoneJob('slurm', 'drain', ['c211', 'c212'], 'jdoe', now - 2 * hr - 60e3, 'DIMM B2 swap'),
    mkDoneJob('supervision', 'probe', ['g013'], 'mlefevre', now - 4.5 * hr),
  );
  S.events.sort((a, b) => b.ts - a.ts);

  S.alertsStatic.push(
    { name: 'LustreOSTSpaceLow', sev: 'warning', host: 'io11', summary: 'scratch-OST0016 is 91% full', since: now - 7 * hr, state: 'firing' },
    { name: 'NodeHighLoad', sev: 'warning', host: 'login3', summary: 'Load 1m is 96 on login3 (64 threads)', since: now - 18 * 60e3, state: 'firing' },
    { name: 'SlurmNodesDrainedLong', sev: 'info', host: null, summary: '2 nodes drained for more than 24 h', since: now - 20 * hr, state: 'firing' },
    { name: 'NodeClockSkew', sev: 'warning', host: 'svc4', summary: 'Clock of svc4 is 2.4 s off', since: now - 3 * hr, state: 'firing' },
    { name: 'NodeMemoryPressure', sev: 'warning', host: 'c288', summary: 'Memory available below 5% on c288', since: now - 40e3, state: 'pending', fireAt: now + 95e3 },
  );
  S.silences.push({ id: hex(8), matchers: { alertname: 'NodeClockSkew', host: 'svc4' }, by: 'akim', comment: 'chrony rework on svc4', starts: now - 2 * hr, ends: now + 4 * hr });
}

function mkDoneJob(pack, action, hosts, by, ts, reason = '') {
  const results = Object.fromEntries(hosts.map((n) => [n, { ok: true, detail: action }]));
  return { id: hex(6), pack, action, hosts, by, reason, state: 'success', started: ts, ended: ts + 4000, done: hosts.length, results };
}

function setFailed(h, ts) {
  h.sup.failed = Object.keys(h.fault || {});
  h.sup.out = { ...h.fault };
  h.sup.latched = true;
  h.sup.errSince = ts;
}

/* ── Derived states ────────────────────────────────────────────────────── */

const PRIO = { ok: 1, unknown: 2, error: 3, maintenance: 4 };

function isStale(src) {
  const s = S.src[src];
  return s.asOf !== undefined && Date.now() - s.asOf > 3 * s.refresh * 1000;
}

function supState(h) {
  if (h.sup.maint) return 'maintenance';
  if (!h.sup.probed) return 'unknown';
  if (h.sup.latched || h.sup.failed.length) return 'error';
  return 'ok';
}

function powerPack(h) {
  if (isStale('operation')) return 'unknown';
  return h.pw.state === 'bmc' ? 'error' : h.pw.state === 'unknown' ? 'unknown' : 'ok';
}

function slState(h) {
  if (!h.sl) return null;
  if (h.sl.down) return 'down';
  if (h.sl.drain) return 'drain';
  return h.sl.alloc === 0 ? 'idle' : h.sl.alloc >= h.sl.cpus ? 'alloc' : 'mix';
}

function slText(h) {
  const st = slState(h);
  if (st === 'drain') return h.sl.jobs.length ? 'draining' : 'drained';
  return { down: 'down*', idle: 'idle', alloc: 'allocated', mix: 'mixed' }[st];
}

function slurmPack(h) {
  const st = slState(h);
  if (!st) return null;
  if (isStale('slurm')) return 'unknown';
  return st === 'down' ? 'error' : st === 'drain' ? 'maintenance' : 'ok';
}

function fedState(h) {
  let best = 'ok';
  for (const st of [supState(h), powerPack(h), slurmPack(h)]) if (st && PRIO[st] > PRIO[best]) best = st;
  return best;
}

function hasHiddenErr(h) {
  return fedState(h) === 'maintenance' && (h.sup.latched || powerPack(h) === 'error' || slurmPack(h) === 'error');
}

function utilisation(part) {
  let a = 0;
  let c = 0;
  for (const h of S.hosts)
    if (h.sl && (!part || h.g.part === part)) {
      a += h.sl.alloc;
      c += h.sl.cpus;
    }
  return c ? a / c : 0;
}

/* ── Events, notifications, logs, console ──────────────────────────────── */

function pushEvent(h, src, kind, text, user, ts = Date.now()) {
  const ev = { id: ++S.logSeq, ts, host: h ? h.name : null, src, kind, text, user };
  S.events.unshift(ev);
  if (S.events.length > 400) S.events.pop();
  if (h) h.events.unshift(ev);
  return ev;
}

function audit(pack, action, hosts, result, job, message) {
  const line = `AUDIT user="${S.user}" pack="${pack}" action="${action}" hosts="${fold(hosts)}" result="${result}" job="${job}" message="${message}"`;
  pushEvent(null, 'audit', 'AUDIT', line, S.user);
}

function notify(n) {
  const item = { id: ++S.logSeq, ts: Date.now(), read: false, ...n };
  S.notifs.unshift(item);
  if (S.notifs.length > 40) S.notifs.pop();
  if (S.ready && !n.quiet && UI.toast) UI.toast(n);
}

function genLog(ts = Date.now(), forced) {
  if (forced) {
    S.logs.push({ id: ++S.logSeq, ts, ...forced });
  } else {
    const h = S.hosts[ri(0, S.hosts.length - 1)];
    if (h.pw.state !== 'on' || h.nopower) return;
    const g = h.g.id;
    const r = rand();
    let unit = 'systemd';
    let level = 'info';
    let msg = 'Started dnf makecache.service - dnf makecache.';
    if (h.sl && h.sl.jobs.length && r < 0.3) {
      const id = pick(h.sl.jobs);
      unit = 'slurmd';
      msg = pick([
        `launch task StepId=${id}.0 request from UID:${ri(1100, 1300)} GID:1200 HOST:10.10.0.1 PORT:${ri(30000, 60000)}`,
        `_run_prolog: prolog with lock for job ${id} ran for 0 seconds`,
        `Launching batch job ${id} for UID ${ri(1100, 1300)}`,
      ]);
    } else if (r < 0.46) {
      unit = 'sshd';
      msg = `Accepted publickey for bluebanquise from 10.10.0.1 port ${ri(30000, 60000)} ssh2: ED25519 SHA256:q1XkT…Zp4`;
    } else if (r < 0.56) {
      msg = `Started Session ${ri(1000, 9999)} of User bluebanquise.`;
    } else if (r < 0.62) {
      unit = 'chronyd';
      msg = 'Selected source 10.10.0.1 (mg1)';
    } else if (g === 'fn_storage' && r < 0.85) {
      unit = 'kernel';
      level = rand() < 0.4 ? 'warning' : 'info';
      msg = `Lustre: scratch-OST00${pad(ri(0, 47))}: Client ${hex(8)}-${hex(4)} (at 10.20.${ri(4, 9)}.${ri(1, 250)}@o2ib) reconnecting`;
    } else if (g === 'fn_login' && r < 0.85) {
      unit = 'sshd';
      msg = `Accepted keyboard-interactive/pam for ${pick(USERS)} from 192.168.${ri(10, 40)}.${ri(2, 250)} port ${ri(30000, 60000)} ssh2`;
    } else if (g === 'fn_management' && r < 0.9) {
      unit = 'slurmctld';
      msg = `sched: Allocate JobId=${S.nextJob - ri(1, 20)} NodeList=${pick(['c', 'g'])}${pad(ri(1, 64), 3)} #CPUs=${pick([16, 32, 64, 128])} Partition=${pick(['cpu', 'gpu'])}`;
    } else if (h.g.gpus && r < 0.75) {
      unit = 'nvidia-persistenced';
      msg = 'device 0000:41:00.0 - persistence mode enabled.';
    } else if (r < 0.7) {
      unit = 'kernel';
      level = 'warning';
      msg = 'perf: interrupt took too long (2504 > 2500), lowering kernel.perf_event_max_sample_rate to 79750';
    }
    if (h.name === 'c017' && rand() < 0.5) {
      unit = 'kernel';
      level = 'error';
      msg = h.fault?.ssh_check_dmesg_errors || msg;
    }
    if (h.name === 'io07' && rand() < 0.5) {
      unit = 'smartd';
      level = 'error';
      msg = 'Device: /dev/sdk [SAT], 8 Currently unreadable (pending) sectors';
    }
    S.logs.push({ id: ++S.logSeq, ts, host: h.name, unit, level, msg });
  }
  if (S.logs.length > 2000) S.logs.splice(0, S.logs.length - 2000);
}

function log(host, unit, level, msg) {
  genLog(Date.now(), { host, unit, level, msg });
}

const BANNER = ['Rocky Linux 9.6 (Blue Onyx)', 'Kernel 5.14.0-570.17.1.el9_6.x86_64 on x86_64', ''];

function consoleOf(h) {
  if (!h.console) {
    h.console = [
      { c: 't-dim', t: `[conman] console of ${h.name} (${h.name}-bmc, IPMI SOL) — read only, following` },
      ...BANNER.map((t) => ({ t })),
      { t: `${h.name} login: ` },
    ];
    if (h.name === 'c017')
      h.console.push({ c: 't-err', t: `[10834.551902] EXT4-fs error (device nvme0n1p3): ext4_find_entry:1455: inode #131074: comm slurmstepd: reading directory lblock 0` });
  }
  return h.console;
}

function consolePush(h, t, c = '') {
  const con = consoleOf(h);
  con.push({ t, c });
  if (con.length > 400) con.splice(0, con.length - 400);
}

function bootSequence(h, delay = 0) {
  const g = h.g;
  const vendor = g.hw.includes('dell') ? `Dell Inc. PowerEdge ${g.hw.split('_').pop().toUpperCase()}` : 'Supermicro AS-2125HS-TNR';
  const lines = [
    ['', ''],
    ['t-dim', `[conman] power ${h.bootReason || 'on'} through bluebanquise-power`],
    ['t-hi', `${vendor} — BIOS initialization`],
    ['', `Initializing system memory: ${g.mem || 256} GB ... OK`],
    ['', g.gpus ? 'PCIe: 4 × NVIDIA H100 80GB HBM3, 2 × Mellanox ConnectX-7 (NDR)' : 'PCIe: 1 × Mellanox ConnectX-7 (NDR), NVMe 3.84 TB'],
    ['', 'Booting from NVMe: Rocky Linux'],
    ['', ''],
    ['', "Booting `Rocky Linux (5.14.0-570.17.1.el9_6.x86_64) 9.6 (Blue Onyx)'"],
    ['', '[    0.000000] Linux version 5.14.0-570.17.1.el9_6.x86_64 (mockbuild@iad1-prod-build001.bld.equ.rockylinux.org)'],
    ['', `[    0.000000] Command line: BOOT_IMAGE=(hd0,gpt2)/vmlinuz-5.14.0-570.17.1.el9_6.x86_64 root=/dev/mapper/rl-root ro console=ttyS1,115200`],
    ['', '[    2.418233] mlx5_core 0000:a1:00.0: firmware version: 28.43.1014'],
    ...(g.gpus ? [['', '[    6.113420] NVRM: loading NVIDIA UNIX x86_64 Kernel Module'], ['', '[    7.902118] nvidia-modeset: Loading NVIDIA Kernel Mode Setting Driver']] : []),
    ['', '[   11.203311] systemd[1]: Detected architecture x86-64.'],
    ['t-ok', '[  OK  ] Reached target Network is Online.'],
    ['t-ok', '[  OK  ] Started OpenSSH server daemon.'],
    ...(g.gpus ? [['t-ok', '[  OK  ] Started NVIDIA Persistence Daemon.']] : []),
    ['t-ok', '[  OK  ] Started Slurm node daemon.'],
    ['', ''],
    ...BANNER.map((t) => ['', t]),
    ['', `${h.name} login: `],
  ];
  h.booting = Date.now() + delay + lines.length * 260 + 400;
  lines.forEach(([c, t], i) => setTimeout(() => { consolePush(h, t, c); emit(); }, delay + i * 260));
}

/* ── Supervision ───────────────────────────────────────────────────────── */

function probePass(h, now = Date.now()) {
  const failed = {};
  if (h.pw.state !== 'on' || h.nopower) {
    failed.ssh = h.pw.state === 'off'
      ? `ssh: connect to host ${h.name} port 22: No route to host (powered off)`
      : `ssh: connect to host ${h.name} port 22: Connection timed out`;
  }
  if (h.pw.state === 'bmc' || h.nopower) failed.check_bmc = `Redfish: no answer from ${h.name}-bmc (${h.bmcIp}) after 10 s`;
  if (h.fault) Object.assign(failed, h.fault);
  h.sup.failed = Object.keys(failed);
  h.sup.out = failed;
  h.sup.last = now;
  h.sup.probed = true;
  if (h.sup.failed.length && !h.sup.latched && !h.sup.maint) {
    h.sup.latched = true;
    h.sup.errSince = now;
    h.flashUntil = now + 3300;
    pushEvent(h, 'supervision', 'Error', `failed: ${h.sup.failed.join(', ')}`, 'supervision');
    if (h.sl && !h.sl.drain) setTimeout(() => runOnFail(h), 1600);
  }
  return h.sup.failed.length === 0;
}

function runOnFail(h) {
  const probes = h.sup.failed.join(',');
  h.sl.drain = true;
  Object.assign(h.sl, { reason: `supervision: ${probes}`, by: 'supervision', since: Date.now() });
  pushEvent(h, 'supervision', 'Action', `on_fail: scontrol update nodename=${h.name} state=drain reason="supervision: ${probes}" → exit 0`, 'supervision');
  for (const id of [...h.sl.jobs]) {
    const job = S.running.get(id);
    if (job) requeue(job, `node ${h.name} drained`);
  }
  emit();
}

/* ── Slurm simulation ──────────────────────────────────────────────────── */

function slurmPool(part) {
  return S.hosts.filter((h) => h.sl && h.g.part === part && !h.sl.drain && !h.sl.down && h.pw.state === 'on' && !h.nopower && !h.sup.maint);
}

function spawnJob(spec = {}) {
  const part = spec.part || (rand() < 0.72 ? 'cpu' : 'gpu');
  const n = spec.n || (part === 'cpu' ? pick([1, 1, 1, 1, 2, 2, 2, 4, 4, 8, 16]) : pick([1, 1, 1, 2, 2, 4]));
  const shared = spec.shared ?? (n === 1 && rand() < 0.7);
  const pool = slurmPool(part);
  let nodes;
  let per;
  if (shared) {
    per = spec.per || (part === 'cpu' ? pick([16, 32, 48, 64]) : pick([24, 48]));
    const cand = pool.filter((h) => h.sl.cpus - h.sl.alloc >= per && h.sl.alloc > 0);
    const cand2 = cand.length ? cand : pool.filter((h) => h.sl.cpus - h.sl.alloc >= per);
    if (!cand2.length) return null;
    nodes = [pick(cand2)];
  } else {
    const idle = pool.filter((h) => h.sl.alloc === 0);
    if (idle.length < n) return null;
    const start = ri(0, idle.length - n);
    nodes = idle.slice(start, start + n);
    per = nodes[0].sl.cpus;
  }
  const job = {
    id: spec.id || S.nextJob++,
    name: spec.name || pick(JOBNAMES[part]),
    user: spec.user || pick(USERS),
    account: spec.account || pick(ACCOUNTS),
    part,
    n,
    shared,
    per,
    nodes: nodes.map((h) => h.name),
    cpus: per * nodes.length,
    start: spec.start || Date.now(),
    limit: spec.limit || pick([2, 4, 8, 12, 24, 48]) * 3600e3,
  };
  for (const h of nodes) {
    h.sl.alloc += per;
    h.sl.jobs.push(job.id);
  }
  S.running.set(job.id, job);
  return job;
}

function releaseJob(job) {
  for (const n of job.nodes) {
    const h = H(n);
    h.sl.alloc = Math.max(0, h.sl.alloc - job.per);
    h.sl.jobs = h.sl.jobs.filter((id) => id !== job.id);
  }
  S.running.delete(job.id);
}

function endJob(job, how = 'COMPLETED') {
  releaseJob(job);
  log(job.nodes[0], 'slurmd', how === 'COMPLETED' ? 'info' : 'warning', `job ${job.id} ${how === 'COMPLETED' ? 'completed with slurm_rc = 0, job_rc = 0' : `ended: ${how}`}`);
}

function requeue(job, why) {
  releaseJob(job);
  S.pending.unshift({ id: job.id, name: job.name, user: job.user, account: job.account, part: job.part, n: job.n, shared: job.shared, per: job.per, submit: job.start, reason: 'Requeued', requeued: true });
  log('mg1', 'slurmctld', 'warning', `Requeuing JobId=${job.id} (${why})`);
}

function submitJob(ts = Date.now()) {
  const part = rand() < 0.7 ? 'cpu' : 'gpu';
  S.pending.push({
    id: S.nextJob++,
    name: pick(JOBNAMES[part]),
    user: pick(USERS),
    account: pick(ACCOUNTS),
    part,
    n: part === 'cpu' ? pick([1, 1, 2, 4, 8, 16]) : pick([1, 1, 2, 4]),
    submit: ts,
    reason: pick(['Priority', 'Priority', 'Resources', 'QOSMaxCpuPerUserLimit']),
  });
}

function startPending() {
  // The simulated scheduler keeps the cluster around 80% busy, like a real queue would.
  for (let i = 0; i < Math.min(2, S.pending.length); i++) {
    if (utilisation() > 0.82) return;
    const p = S.pending[i];
    const job = spawnJob({ ...p, start: Date.now() });
    if (job) {
      S.pending.splice(i, 1);
      i--;
    }
  }
}

/* ── Alerts (Alertmanager v2 shapes, simplified) ───────────────────────── */

function alertSilence(a) {
  return S.silences.find(
    (s) => s.ends > Date.now() && (!s.matchers.alertname || s.matchers.alertname === a.name) && (!s.matchers.host || s.matchers.host === a.host),
  );
}

function computeAlerts(initial = false) {
  const now = Date.now();
  const list = [];
  for (const a of S.alertsStatic) {
    if (a.state === 'pending' && a.fireAt && now >= a.fireAt) {
      a.state = 'firing';
      a.since = now;
    }
    list.push({ ...a });
  }
  for (const h of S.hosts) {
    if (h.nopower) {
      list.push({ name: 'NodeDown', sev: 'critical', host: h.name, rack: h.rack, summary: `${h.name} is not answering (node_exporter down, BMC unreachable)`, since: h.nopowerSince, state: 'firing' });
      continue;
    }
    if (supState(h) === 'error') {
      list.push({ name: 'BlueBanquiseHostError', sev: 'critical', host: h.name, summary: `${h.name}: ${h.sup.failed.length ? `failed ${h.sup.failed.join(', ')}` : 'error not acknowledged'}`, since: h.sup.errSince || now, state: 'firing' });
    }
    if (h.pw.state === 'bmc') list.push({ name: 'NodeBMCUnreachable', sev: 'warning', host: h.name, summary: `BMC of ${h.name} does not answer`, since: now - 2.2 * 3600e3, state: 'firing' });
  }
  for (const a of list) {
    a.fp = `${a.name}|${a.host || ''}`;
    const sil = alertSilence(a);
    if (sil) {
      a.silenced = sil.id;
      a.state = a.state === 'firing' ? 'silenced' : a.state;
    }
  }
  const order = { critical: 0, warning: 1, info: 2 };
  list.sort((a, b) => order[a.sev] - order[b.sev] || b.since - a.since);

  const firingNow = new Set(list.filter((a) => a.state === 'firing').map((a) => a.fp));
  if (!initial) {
    const fresh = list.filter((a) => a.state === 'firing' && !S.firing.has(a.fp));
    for (const a of fresh) {
      // Alertmanager group_wait (30 s for real, 4 s here): one notification per group.
      const g = S.groupWait.get(a.name) || { alerts: [], timer: setTimeout(() => flushGroup(a.name), 4000) };
      g.alerts.push(a);
      S.groupWait.set(a.name, g);
    }
    const gone = [...S.firing].filter((fp) => !firingNow.has(fp) && !list.find((a) => a.fp === fp && a.state === 'silenced'));
    const goneBy = new Map();
    for (const fp of gone) {
      const [name, host] = fp.split('|');
      goneBy.set(name, [...(goneBy.get(name) || []), host]);
    }
    for (const [name, hosts] of goneBy) {
      const hs = hosts.filter(Boolean);
      pushEvent(hs.length === 1 ? H(hs[0]) : null, 'alerts', 'Resolved', `${name} resolved${hs.length ? ` on ${fold(hs)}` : ''}`, 'alertmanager');
      S.notifs.unshift({ id: ++S.logSeq, ts: now, read: false, tone: 'ok', icon: 'check-circle', title: `${name} resolved`, body: hs.length ? fold(hs) : '' });
    }
  }
  S.firing = firingNow;
  S.alertsNow = list;
}

function flushGroup(name) {
  const g = S.groupWait.get(name);
  S.groupWait.delete(name);
  if (!g) return;
  const arr = g.alerts.filter((a) => S.firing.has(a.fp));
  if (!arr.length) return;
  const a = arr[0];
  notify({
    tone: a.sev === 'critical' ? 'err' : a.sev === 'warning' ? 'warn' : 'brand',
    icon: 'bell',
    title: arr.length > 1 ? `${name} · ${arr.length} alerts, one notification` : `${name} firing`,
    body: arr.length > 1 ? `Grouped by Alertmanager${a.rack ? ` (rack="${a.rack}")` : ''}: ${fold(arr.map((x) => x.host).filter(Boolean))}` : a.summary,
    href: arr.length > 1 ? '#/alerts' : a.host ? `#/hosts/${a.host}` : '#/alerts',
  });
  if (arr.length === 1) pushEvent(a.host ? H(a.host) : null, 'alerts', 'Firing', `${name} — ${a.summary}`, 'alertmanager');
  else pushEvent(null, 'alerts', 'Firing', `${name} × ${arr.length} on ${fold(arr.map((x) => x.host).filter(Boolean))}, one notification`, 'alertmanager');
  emit();
}

/* ── Jobs (actions through the packs) ──────────────────────────────────── */

function startJob({ pack, action, hosts, reason = '', stepMs = 400, parallel = 1, perHost, onDone }) {
  const job = { id: hex(6), pack, action, hosts, by: S.user, reason, state: 'running', started: Date.now(), done: 0, results: {} };
  S.jobs.unshift(job);
  if (S.jobs.length > 60) S.jobs.pop();
  audit(pack, action.replace(' ', '.'), hosts, 'ok', job.id, `${action} ${fold(hosts)}${reason ? ` (${reason})` : ''}: job started`);
  if (UI.jobToast) UI.jobToast(job);
  const batches = [];
  for (let i = 0; i < hosts.length; i += parallel) batches.push(hosts.slice(i, i + parallel));
  batches.forEach((batch, bi) =>
    setTimeout(() => {
      for (const n of batch) {
        const r = perHost(H(n)) || { ok: true, detail: action };
        job.results[n] = r;
        job.done++;
      }
      if (job.done === hosts.length) {
        job.state = Object.values(job.results).every((r) => r.ok) ? 'success' : 'failed';
        job.ended = Date.now();
        const failed = Object.entries(job.results).filter(([, r]) => !r.ok).map(([n]) => n);
        if (onDone) onDone(job);
        notify({
          tone: job.state === 'success' ? 'ok' : 'err',
          icon: job.state === 'success' ? 'check-circle' : 'x-circle',
          title: `${cap(pack)} · ${action} ${job.state === 'success' ? 'done' : 'failed'}`,
          body: job.state === 'success' ? `${fold(hosts)} · job ${job.id}` : `failed on ${fold(failed)} · job ${job.id}`,
          quiet: true,
        });
      }
      emit();
    }, stepMs * (bi + 1)),
  );
  emit();
  return job;
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function syncAction(pack, action, hosts, reason, fn) {
  for (const n of hosts) fn(H(n));
  audit(pack, action, hosts, 'ok', '', `${action} ${fold(hosts)}${reason ? ` (${reason})` : ''}`);
  if (UI.toast) UI.toast({ tone: 'ok', icon: 'check-circle', title: `${cap(action.replace('.', ' '))}`, body: `${fold(hosts)}${reason ? ` — ${reason}` : ''}` });
  emit();
}

const ACT = {
  ack(hosts, reason) {
    syncAction('supervision', 'acknowledge', hosts, reason, (h) => {
      h.sup.latched = false;
      pushEvent(h, 'supervision', 'Acknowledge', reason, S.user);
    });
  },
  maintStart(hosts, reason) {
    syncAction('supervision', 'maintenance.start', hosts, reason, (h) => {
      h.sup.maint = { reason, by: S.user, since: Date.now() };
      pushEvent(h, 'supervision', 'MaintenanceStart', reason, S.user);
    });
  },
  maintStop(hosts, reason) {
    syncAction('supervision', 'maintenance.stop', hosts, reason, (h) => {
      h.sup.maint = null;
      pushEvent(h, 'supervision', 'MaintenanceEnd', reason, S.user);
    });
  },
  note(hosts, text) {
    syncAction('supervision', 'note', hosts, text, (h) => pushEvent(h, 'supervision', 'Note', text, S.user));
  },
  probe(hosts, onDone) {
    return startJob({
      pack: 'supervision',
      action: 'probe',
      hosts,
      stepMs: hosts.length > 1 ? 90 : 2600,
      parallel: hosts.length > 1 ? 4 : 1,
      perHost: (h) => {
        const ok = probePass(h);
        return { ok, detail: ok ? 'every probe passed' : `failed: ${h.sup.failed.join(', ')}` };
      },
      onDone,
    });
  },
  power(hosts, action) {
    const label = { on: 'power on', off: 'power off', reset: 'power reset', pxe: 'next boot pxe', disk: 'next boot disk', bios: 'next boot bios' }[action];
    return startJob({
      pack: 'operation',
      action: label,
      hosts,
      stepMs: 1300,
      parallel: 16,
      perHost: (h) => {
        if (h.pw.state === 'bmc' || h.nopower) return { ok: false, detail: 'BMC error: no answer' };
        if (action === 'off') {
          h.pw = { state: 'off', text: 'off' };
          if (h.sl) {
            for (const id of [...h.sl.jobs]) { const j = S.running.get(id); if (j) endJob(j, 'NODE_FAIL'); }
            if (!h.sl.drain) Object.assign(h.sl, { down: true, reason: 'Not responding', by: 'slurm', since: Date.now() });
          }
          consolePush(h, '[conman] power off through bluebanquise-power', 't-dim');
        } else if (action === 'on' || action === 'reset') {
          if (h.sl) for (const id of [...h.sl.jobs]) { const j = S.running.get(id); if (j) endJob(j, 'NODE_FAIL'); }
          h.pw = { state: 'on', text: 'on' };
          h.bootReason = action;
          bootSequence(h);
          if (h.sl?.down && h.sl.reason === 'Not responding') setTimeout(() => { h.sl.down = false; emit(); }, 6500);
        }
        S.src.operation.asOf = Date.now();
        return { ok: true, detail: label };
      },
    });
  },
  drain(hosts, reason) {
    return startJob({
      pack: 'slurm',
      action: 'drain',
      hosts,
      reason,
      stepMs: 160,
      perHost: (h) => {
        if (!h.sl) return { ok: false, detail: 'not a Slurm node' };
        Object.assign(h.sl, { drain: true, reason: `[${S.user}] ${reason}`, by: S.user, since: Date.now() });
        return { ok: true, detail: 'drained' };
      },
    });
  },
  resume(hosts) {
    return startJob({
      pack: 'slurm',
      action: 'resume',
      hosts,
      stepMs: 160,
      perHost: (h) => {
        if (!h.sl) return { ok: false, detail: 'not a Slurm node' };
        h.sl.drain = false;
        h.sl.down = false;
        return { ok: true, detail: 'resumed' };
      },
    });
  },
  silence(alert, hours = 2) {
    const s = { id: hex(8), matchers: { alertname: alert.name, ...(alert.host ? { host: alert.host } : {}) }, by: S.user, comment: 'silenced from BlueBanquise UI', starts: Date.now(), ends: Date.now() + hours * 3600e3 };
    S.silences.unshift(s);
    computeAlerts();
    UI.toast({ tone: 'ok', icon: 'volume-x', title: 'Silence created', body: `${alert.name}${alert.host ? ` on ${alert.host}` : ''} for ${hours} h` });
    emit();
  },
  expire(id) {
    const s = S.silences.find((x) => x.id === id);
    if (s) s.ends = Date.now() - 1;
    computeAlerts();
    emit();
  },
};

/* ── Metrics & tick ────────────────────────────────────────────────────── */

const HIST = 120;
const CLUSTER_HIST = 300;

function sampleHost(h) {
  const on = h.pw.state === 'on' && !h.nopower && !(h.booting > Date.now());
  const r = h.sl ? h.sl.alloc / h.sl.cpus : h.g.id === 'fn_login' ? 0.35 : 0.12;
  const n = () => rand() - 0.5;
  const load = on ? (h.sl ? r * h.sl.cpus * (0.9 + rand() * 0.12) : h.g.id === 'fn_login' ? (h.name === 'login3' ? 90 + n() * 10 : 6 + rand() * 12) : 0.6 + rand() * 2.4) : 0;
  const mem = on ? clamp(h.base.mem + r * 55 + n() * 3, 2, 98) : 0;
  let temp = on ? (h.g.gpus ? 33 + r * 28 + n() * 2 : 38 + r * 30 + n() * 2) : 23 + n();
  temp += h.tempBoost;
  const watts = on ? (h.g.gpus ? 900 + r * 3700 : h.sl ? 320 + r * 560 : 420 + rand() * 60) + n() * 30 : 16;
  for (const [k, v] of [['load', load], ['mem', mem], ['temp', temp], ['watts', watts]]) {
    const a = h.m[k];
    a.push(v);
    if (a.length > HIST) a.shift();
  }
}

function clusterSample(now) {
  let w = 0;
  for (const h of S.hosts) w += last(h.m.watts) || 0;
  const s = S.series;
  s.t.push(now);
  s.power.push(w / 1000);
  s.alloc.push(utilisation() * 100);
  if (s.t.length > CLUSTER_HIST) {
    s.t.shift();
    s.power.shift();
    s.alloc.shift();
  }
}

function seedHistory(now) {
  for (let i = HIST; i > 0; i--) for (const h of S.hosts) sampleHost(h);
  let w = 0;
  for (const h of S.hosts) w += last(h.m.watts);
  const u = utilisation() * 100;
  let pw = w / 1000;
  let al = u;
  for (let i = CLUSTER_HIST; i > 0; i--) {
    pw += (rand() - 0.5) * 3 + (w / 1000 - pw) * 0.05;
    al += (rand() - 0.5) * 0.6 + (u - al) * 0.05;
    S.series.t.push(now - i * 1000);
    S.series.power.push(pw);
    S.series.alloc.push(al);
  }
}

function tick() {
  const now = Date.now();
  // Slurm: jobs end, start, arrive.
  for (const job of [...S.running.values()]) {
    if (!job.pinned && (rand() < 0.004 || now - job.start > job.limit)) endJob(job);
  }
  if (rand() < 0.4) submitJob(now);
  startPending();
  // Supervision probe loop: one host per tick, never a host in maintenance.
  for (let k = 0; k < 2; k++) {
    const h = S.hosts[S.probeCursor++ % S.hosts.length];
    if (!h.sup.maint && h.sup.probed !== false && !(h.booting > now)) probePass(h, now);
  }
  // Packs refresh their summaries.
  if (!S.src.operation.frozen && now - S.src.operation.asOf > 60e3) S.src.operation.asOf = now;
  if (now - S.src.slurm.asOf > 30e3) S.src.slurm.asOf = now;
  for (const h of S.hosts) sampleHost(h);
  clusterSample(now);
  const nLogs = ri(2, 6);
  for (let i = 0; i < nLogs; i++) genLog(now - ri(0, 900));
  S.logs.sort((a, b) => a.ts - b.ts);
  computeAlerts();
  emit();
}

/* ── Scenarios (Director) ──────────────────────────────────────────────── */

const DIRECTOR = { scen: null, step: -1, auto: false, follow: true, timer: null };

function rampTemp(h, to, ms = 8000) {
  const from = h.tempBoost;
  const t0 = Date.now();
  const iv = setInterval(() => {
    const k = Math.min(1, (Date.now() - t0) / ms);
    h.tempBoost = from + (to - from) * k;
    if (k >= 1) clearInterval(iv);
  }, 250);
}

const SCENARIOS = [
  {
    id: 'gpu',
    title: 'GPU failure on g042',
    desc: 'One incident, followed end to end without leaving the UI.',
    steps: [
      {
        label: 'GPU 2 of g042 overheats',
        view: '#/hosts/g042',
        run() {
          const h = H('g042');
          rampTemp(h, 36, 9000);
          setTimeout(() => log('g042', 'kernel', 'warning', 'NVRM: GPU 0000:c1:00.0: clocks throttled, thermal slowdown active (92 C)'), 3500);
          S.alertsStatic.push({ name: 'GPUThermalThrottling', sev: 'warning', host: 'g042', summary: 'GPU 2 of g042 throttles at 92 °C', since: Date.now(), state: 'pending', fireAt: Date.now() + 5000 });
        },
      },
      {
        label: 'Xid 79: the GPU falls off the bus',
        view: '#/hosts/g042',
        run() {
          const h = H('g042');
          const msg = 'NVRM: Xid (PCI:0000:c1:00): 79, pid=0, name=, GPU has fallen off the bus.';
          log('g042', 'kernel', 'error', msg);
          consolePush(h, `[48211.402917] ${msg}`, 't-err');
          consolePush(h, '[48211.402990] NVRM: GPU 0000:c1:00.0: GPU is lost. Reboot the system to recover this GPU', 't-err');
          rampTemp(h, -6, 1500);
          S.alertsStatic.push({ name: 'GPUXidError', sev: 'critical', host: 'g042', summary: 'Xid 79 on g042 GPU 2: GPU has fallen off the bus', since: Date.now(), state: 'pending', fireAt: Date.now() + 4000 });
        },
      },
      {
        label: 'Alertmanager fires GPUXidError',
        view: '#/',
        run() {
          for (const a of S.alertsStatic) if (a.host === 'g042' && a.state === 'pending') a.fireAt = Date.now();
          computeAlerts();
        },
      },
      {
        label: 'Supervision probe fails → on_fail drains g042',
        view: '#/hosts/g042',
        run() {
          const h = H('g042');
          h.fault = {
            ssh_check_gpu_nvidia: 'GPU count 3/4: 0000:c1:00.0 missing · Xid 79 in the kernel log',
            drift: 'gpu: expected 4 × NVIDIA H100 80GB HBM3, found 3',
          };
          probePass(h);
        },
      },
      {
        label: 'Operator acknowledges and starts maintenance',
        view: '#/hosts/g042',
        run() {
          const h = H('g042');
          if (h.sup.latched) ACT.ack(['g042'], 'GPU 2 off the bus, RMA #4471 opened');
          if (!h.sup.maint) ACT.maintStart(['g042'], 'GPU swap (RMA #4471)');
        },
      },
      {
        label: 'GPU swapped, power reset through the BMC',
        view: '#/hosts/g042',
        run() {
          const h = H('g042');
          h.fault = null;
          h.tempBoost = 0;
          UI.hostTab = 'console';
          ACT.power(['g042'], 'reset');
        },
      },
      {
        label: 'Probe now: every probe passes',
        view: '#/hosts/g042',
        run() {
          ACT.probe(['g042']);
        },
      },
      {
        label: 'Back to production: end maintenance, resume',
        view: '#/hosts/g042',
        run() {
          const h = H('g042');
          if (h.sup.maint) ACT.maintStop(['g042'], 'GPU replaced, probes green');
          ACT.resume(['g042']);
          S.alertsStatic = S.alertsStatic.filter((a) => a.host !== 'g042');
          computeAlerts();
        },
      },
    ],
  },
  {
    id: 'rack',
    title: 'Rack r05 power loss',
    desc: '32 compute nodes go dark at once: scale, grouping, node sets.',
    steps: [
      {
        label: 'Rack r05 (c[129-160]) loses power',
        view: '#/',
        run() {
          expand('c[129-160]').forEach((n, i) =>
            setTimeout(() => {
              const h = H(n);
              h.nopower = true;
              h.nopowerSince = Date.now();
              h.pw = { state: 'bmc', text: 'BMC error: no route to host' };
              for (const id of [...h.sl.jobs]) { const j = S.running.get(id); if (j) endJob(j, 'NODE_FAIL'); }
              Object.assign(h.sl, { down: true, reason: 'Not responding', by: 'slurm', since: Date.now() });
              probePass(h);
              emit();
            }, i * 90),
          );
        },
      },
      {
        label: 'Alertmanager groups 32 alerts into one',
        view: '#/alerts',
        run() {
          UI.openGroup = 'NodeDown';
        },
      },
      {
        label: 'Power is back, the nodes boot',
        view: '#/',
        run() {
          expand('c[129-160]').forEach((n, i) =>
            setTimeout(() => {
              const h = H(n);
              h.nopower = false;
              h.pw = { state: 'on', text: 'on' };
              h.bootReason = 'restored';
              bootSequence(h);
              setTimeout(() => { h.sl.down = false; emit(); }, 6000);
              emit();
            }, i * 70),
          );
        },
      },
      {
        label: 'Probe the whole rack at once',
        view: '#/',
        run() {
          ACT.probe(expand('c[129-160]'));
        },
      },
      {
        label: 'Acknowledge and resume c[129-160]',
        view: '#/slurm',
        run() {
          const hosts = expand('c[129-160]');
          ACT.ack(hosts.filter((n) => H(n).sup.latched), 'rack r05 PDU breaker reset by facilities');
          ACT.resume(hosts);
        },
      },
    ],
  },
];

function directorSelect(id) {
  clearTimeout(DIRECTOR.timer);
  DIRECTOR.scen = SCENARIOS.find((s) => s.id === id);
  DIRECTOR.step = -1;
  DIRECTOR.auto = false;
}

function directorNext() {
  const sc = DIRECTOR.scen;
  if (!sc || DIRECTOR.step >= sc.steps.length - 1) {
    DIRECTOR.auto = false;
    UI.renderDirector();
    return;
  }
  DIRECTOR.step++;
  const st = sc.steps[DIRECTOR.step];
  st.run();
  if (DIRECTOR.follow && st.view && location.hash !== st.view) location.hash = st.view;
  UI.renderDirector();
  emit();
  clearTimeout(DIRECTOR.timer);
  if (DIRECTOR.auto) DIRECTOR.timer = setTimeout(directorNext, st.wait || 7000);
}
