// Shared helpers for the `hyperclaude` command and the VS Code extension:
// profiles, environment, conversation files, limit detection and saved state.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');

const HOME = os.homedir();
const DEFAULT_CONFIG_DIR = path.join(HOME, '.claude');
// HYPERCLAUDE_STATE_DIR moves HyperClaude's own files (profiles, limit flags), for example for tests.
const STATE_DIR = process.env.HYPERCLAUDE_STATE_DIR ? path.resolve(process.env.HYPERCLAUDE_STATE_DIR) : path.join(HOME, '.hyperclaude');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const USAGE_DIR = path.join(STATE_DIR, 'usage');
const TERMINAL_SESSIONS_DIR = path.join(STATE_DIR, 'terminal-sessions');

// How long a profile is skipped after it hits a limit. Claude's short window is 5 hours.
const EXHAUSTED_MS = 5 * 60 * 60 * 1000;

const CONTINUE_PROMPT = 'You were switched to another account after a usage limit. Continue where you left off.';

const IS_WINDOWS = process.platform === 'win32';

const expand = (p) => path.resolve(String(p).replace(IS_WINDOWS ? /^~(?=$|[\\/])/ : /^~(?=$|\/)/, HOME));

// Windows paths ignore case, and VS Code may write "c:\" where Node writes "C:\".
const pathKey = (p) => (IS_WINDOWS ? path.resolve(p).toLowerCase() : path.resolve(p));
const samePath = (a, b) => pathKey(a) === pathKey(b);

// ---------- the Claude Code CLI ----------

// The first of the usual install places that exists, then the Claude Code extension's own copy
// (`extraDirs`), then whatever PATH finds.
function findClaude(extraDirs = []) {
  const exe = IS_WINDOWS ? 'claude.exe' : 'claude';
  const places = [path.join(HOME, '.local', 'bin', exe)];
  if (!IS_WINDOWS) places.push('/opt/homebrew/bin/claude', '/usr/local/bin/claude');
  places.push(...extraDirs.map((d) => path.join(d, exe)));
  const found = places.find((f) => fs.existsSync(f));
  if (found || !IS_WINDOWS) return found || 'claude';
  // Windows: an npm install puts claude.cmd on PATH, which Node doesn't find by the bare name.
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const name of ['claude.exe', 'claude.cmd']) if (fs.existsSync(path.join(dir, name))) return path.join(dir, name);
  }
  return 'claude';
}

// [command, args, options] to run the CLI with. A .cmd file only runs through the Windows shell,
// which then needs the program and each argument quoted.
function claudeCommand(bin, args) {
  if (!(IS_WINDOWS && /\.(cmd|bat)$/i.test(bin))) return [bin, args, {}];
  const quote = (s) => `"${String(s).replace(/"/g, '""')}"`;
  return [quote(bin), args.map(quote), { shell: true }];
}

// ---------- small file helpers ----------

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

// Moves tmp over file. Windows refuses while another program (Claude Code, a virus scanner) has the
// file open, so it tries again for up to half a second there.
function replaceFile(tmp, file) {
  // Write through a symlink (dotfiles setups link settings.json) and keep the file's permissions.
  try { file = fs.realpathSync(file); } catch { /* new file */ }
  try { fs.chmodSync(tmp, fs.statSync(file).mode & 0o777); } catch { /* new file, or Windows */ }
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (!IS_WINDOWS || attempt >= 10 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) {
        try { fs.unlinkSync(tmp); } catch { /* already gone */ }
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  replaceFile(tmp, file);
}

// ---------- profiles ----------

const profilesFile = () => process.env.HYPERCLAUDE_PROFILES || path.join(STATE_DIR, 'profiles.json');

// Every ~/.claude* folder that holds a Claude Code config (has projects/ or settings.json).
function detectConfigDirs() {
  const dirs = [DEFAULT_CONFIG_DIR];
  for (const name of fs.readdirSync(HOME)) {
    if (!/^\.claude[_-]/.test(name) || name === '.hyperclaude') continue;
    const full = path.join(HOME, name);
    try {
      if (fs.statSync(full).isDirectory() &&
        (fs.existsSync(path.join(full, 'projects')) || fs.existsSync(path.join(full, 'settings.json')))) dirs.push(full);
    } catch { /* skip */ }
  }
  return dirs;
}

function defaultProfiles() {
  return detectConfigDirs().map((dir) => ({
    name: dir === DEFAULT_CONFIG_DIR ? 'default' : path.basename(dir).replace(/^\.claude[_-]/, ''),
    configDir: dir === DEFAULT_CONFIG_DIR ? '~/.claude' : `~/${path.basename(dir)}`,
  }));
}

// Creates the profiles file from the folders found on this machine, if it doesn't exist yet.
function ensureProfilesFile() {
  const file = profilesFile();
  if (!fs.existsSync(file)) writeJson(file, { profiles: defaultProfiles() });
  return file;
}

function loadProfiles() {
  const file = profilesFile();
  if (!fs.existsSync(file)) throw new Error(`No profiles file at ${file}. Run "hyperclaude init".`);
  const { profiles } = readJson(file, {});
  if (!Array.isArray(profiles) || profiles.length === 0) throw new Error(`${file} has no profiles.`);
  return profiles.map((p) => ({ ...p, configDir: expand(p.configDir || DEFAULT_CONFIG_DIR) }));
}

function saveProfiles(profiles) {
  const short = (d) => (d.startsWith(HOME + path.sep) || d === HOME ? `~${d.slice(HOME.length)}` : d);
  writeJson(profilesFile(), { profiles: profiles.map((p) => ({ ...p, configDir: short(p.configDir) })) });
}

function getProfile(profiles, name) {
  const p = profiles.find((x) => x.name === name);
  if (!p) throw new Error(`Unknown profile "${name}". Known: ${profiles.map((x) => x.name).join(', ')}`);
  return p;
}

// Variables set by a parent Claude Code session; passing them on confuses a nested claude.
const PARENT_SESSION_VARS = [
  'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_TASK_LIST_ID', 'CLAUDE_CODE_CHILD_NOTES_DIR', 'CLAUDE_AGENT_SDK_VERSION', 'CLAUDE_PID',
];

// Tested: setting CLAUDE_CONFIG_DIR to ~/.claude explicitly makes Claude Code look up a different
// Keychain entry and report "not logged in". The default profile must leave the variable unset.
const isDefaultDir = (dir) => samePath(expand(dir), DEFAULT_CONFIG_DIR);

function profileEnv(profile, base = process.env) {
  const env = { ...base };
  for (const k of PARENT_SESSION_VARS) delete env[k];
  if (isDefaultDir(profile.configDir)) delete env.CLAUDE_CONFIG_DIR;
  else env.CLAUDE_CONFIG_DIR = profile.configDir;
  if (profile.env) Object.assign(env, profile.env);
  return env;
}

// Usage as Claude Code's own /usage command reports it. `claude -p "/usage"` runs locally, uses no
// model tokens, and works for a login that isn't in use. Example output lines (tested):
//   Current session: 21% used · resets Dec 8 at 8pm (UTC)
//   Current week (all models): 16% used · resets Dec 15 at 10am (UTC)
//   Current week (Fable): 28% used · resets Dec 15 at 9:59am (UTC)
const USAGE_LINE = /^\s*(.+?):\s*(\d+(?:\.\d+)?)%\s*used(?:\s*·\s*resets\s+(.+?))?\s*$/i;

function parseUsage(text) {
  const lines = String(text || '').split('\n');
  const meters = [];
  for (const line of lines) {
    if (/contributing to your usage/i.test(line)) break; // the rest is tips, not limits
    const m = USAGE_LINE.exec(line);
    if (m) meters.push({ label: m[1].replace(/^Current /, '').replace(/^\w/, (c) => c.toUpperCase()), percent: Number(m[2]), resets: m[3] || null });
  }
  const summary = (lines.find((l) => l.trim()) || '').trim();
  return { meters, summary };
}

function fetchUsageText(profile, claudeBin = 'claude') {
  return new Promise((resolve) => {
    const [cmd, args, opts] = claudeCommand(claudeBin, ['-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config']);
    execFile(cmd, args, { ...opts, env: profileEnv(profile), cwd: os.tmpdir(), encoding: 'utf8', timeout: 60000 }, (err, out) => {
        try {
          const r = JSON.parse(out);
          resolve({ ok: !r.is_error, fetchedAt: new Date().toISOString(), ...parseUsage(r.result), raw: r.result });
        } catch {
          resolve({ ok: false, fetchedAt: new Date().toISOString(), meters: [], summary: String(err?.message || 'no output').split('\n')[0] });
        }
      });
  });
}

// The fuller picture comes from the Claude process itself, the way the Claude Code panel asks for it:
// a "get_usage" control request. Unlike the /usage text it includes usage credits (for example an
// Enterprise seat's monthly credit allowance). Shapes seen with Claude Code 2.1.337:
//   rate_limits.limits: [{ kind: "session" | "weekly_all" | "weekly_scoped", percent, resets_at, scope: { model: { display_name } } }]
//   rate_limits.extra_usage: { is_enabled, monthly_limit: 5000, used_credits: 1458, utilization: 29.16, currency: "USD", decimal_places: 2 }
// No model tokens are used.
function formatReset(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
}

function formatMoney(minor, currency, decimals) {
  const amount = minor / 10 ** decimals;
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD', minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(amount); }
  catch { return `${amount.toFixed(decimals)} ${currency || ''}`.trim(); }
}

function limitLabel(l) {
  const model = l.scope && l.scope.model && l.scope.model.display_name;
  if (l.kind === 'session') return 'Session';
  if (l.kind === 'weekly_all') return 'Week (all models)';
  if (l.kind === 'weekly_scoped' && model) return `Week (${model})`;
  const name = String(l.kind || l.group || 'Limit').replace(/_/g, ' ');
  return name.charAt(0).toUpperCase() + name.slice(1) + (model ? ` (${model})` : '');
}

function usageFromControl(resp) {
  const rl = (resp && resp.rate_limits) || {};
  const meters = [];
  if (Array.isArray(rl.limits) && rl.limits.length) {
    for (const l of rl.limits) {
      if (l && typeof l.percent === 'number') meters.push({ kind: l.kind || 'limit', label: limitLabel(l), percent: Math.round(l.percent), resets: formatReset(l.resets_at) });
    }
  } else {
    for (const [key, kind] of [['five_hour', 'session'], ['seven_day', 'weekly_all']]) {
      const w = rl[key];
      if (w && typeof w.utilization === 'number') meters.push({ kind, label: limitLabel({ kind }), percent: Math.round(w.utilization), resets: formatReset(w.resets_at) });
    }
  }
  const planLimits = meters.length > 0;
  let note = null;
  const ex = rl.extra_usage;
  if (ex && ex.is_enabled && typeof ex.used_credits === 'number') {
    const dp = typeof ex.decimal_places === 'number' ? ex.decimal_places : 2;
    const used = formatMoney(ex.used_credits, ex.currency, dp);
    if (typeof ex.monthly_limit === 'number') {
      const percent = typeof ex.utilization === 'number' ? ex.utilization : ex.monthly_limit > 0 ? (ex.used_credits / ex.monthly_limit) * 100 : 100;
      meters.push({ kind: 'credits', label: 'Usage credits (monthly)', percent: Math.round(percent), resets: null,
        note: `${used} / ${formatMoney(ex.monthly_limit, ex.currency, dp)} spent` });
    } else note = `${used} of usage credits spent, no monthly limit.`;
  }
  const full = (kind) => meters.some((m) => m.kind === kind && m.percent >= 100);
  // Out of room for a new message: a plan limit is used up, or the login runs on credits alone and they are spent.
  const blocked = full('session') || full('weekly_all') || (!planLimits && (full('credits') || Boolean(ex && ex.spend_limit_reached)));
  return { meters, note, blocked, plan: resp && resp.subscription_type };
}

function queryUsage(profile, claudeBin = 'claude') {
  return new Promise((resolve) => {
    let done = false;
    let child;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { child.stdin.end(); } catch { /* already closed */ }
      try {
        // Through the Windows shell, kill() would only stop cmd.exe and leave claude running.
        if (IS_WINDOWS && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' }).on('error', () => child.kill());
        else child.kill();
      } catch { /* already gone */ }
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 45000);
    try {
      const [cmd, args, opts] = claudeCommand(claudeBin, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config']);
      child = spawn(cmd, args, { ...opts, env: profileEnv(profile), cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'ignore'] });
    } catch { clearTimeout(timer); resolve(null); return; }
    child.on('error', () => finish(null));
    child.on('close', () => finish(null));
    child.stdin.on('error', () => {});
    let buf = '';
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        const r = m && m.type === 'control_response' && m.response;
        if (!r || r.request_id !== 'hyperclaude-usage') continue;
        if (r.subtype !== 'success' || !r.response || !r.response.rate_limits) { finish(null); return; }
        try { finish({ ok: true, fetchedAt: new Date().toISOString(), summary: '', ...usageFromControl(r.response) }); } catch { finish(null); }
        return;
      }
    });
    const send = (o) => { try { child.stdin.write(`${JSON.stringify(o)}\n`); } catch { /* closed */ } };
    send({ type: 'control_request', request_id: 'hyperclaude-init', request: { subtype: 'initialize' } });
    send({ type: 'control_request', request_id: 'hyperclaude-usage', request: { subtype: 'get_usage' } });
  });
}

// Usage for a login: from the Claude process if it answers, else from the /usage text.
async function fetchUsage(profile, claudeBin = 'claude') {
  return (await queryUsage(profile, claudeBin)) || fetchUsageText(profile, claudeBin);
}

function authStatus(profile, claudeBin = 'claude') {
  return new Promise((resolve) => {
    const [cmd, args, opts] = claudeCommand(claudeBin, ['auth', 'status']);
    execFile(cmd, args, { ...opts, env: profileEnv(profile), encoding: 'utf8', timeout: 30000 }, (err, out) => {
      try { resolve(JSON.parse(out)); } catch { resolve({ loggedIn: false, error: String(err?.message || 'no output').split('\n')[0] }); }
    });
  });
}

// ---------- conversation files ----------

const projectsDir = (profile) => path.join(profile.configDir, 'projects');

// Claude Code stores a folder's conversations under projects/<path with non-alphanumerics as "-">.
const projectKey = (cwd) => cwd.replace(/[^a-zA-Z0-9]/g, '-');

function findSession(profile, sessionId) {
  const root = projectsDir(profile);
  if (!fs.existsSync(root)) return null;
  for (const dir of fs.readdirSync(root)) {
    const f = path.join(root, dir, `${sessionId}.jsonl`);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

// Copy a conversation (plus its subagent folder and file-history, if present) into another
// config folder. With newId, the copy gets a new conversation ID (tested: resumes fine).
function copyConversation(fromProfile, toConfigDir, sessionId, newId = sessionId) {
  const src = findSession(fromProfile, sessionId);
  if (!src) throw new Error(`Conversation ${sessionId} not found in profile "${fromProfile.name}".`);
  const dirName = path.basename(path.dirname(src));
  const dstDir = path.join(toConfigDir, 'projects', dirName);
  fs.mkdirSync(dstDir, { recursive: true });
  const dst = path.join(dstDir, `${newId}.jsonl`);
  // Only whole lines: a chat that is still writing can leave a half-written last line.
  let text = fs.readFileSync(src, 'utf8');
  const end = text.lastIndexOf('\n');
  text = end < 0 ? '' : text.slice(0, end + 1);
  if (newId !== sessionId) text = text.split(sessionId).join(newId);
  const tmp = `${dst}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  replaceFile(tmp, dst);

  const subDir = path.join(path.dirname(src), sessionId);
  if (fs.existsSync(subDir)) fs.cpSync(subDir, path.join(dstDir, newId), { recursive: true });
  const history = path.join(fromProfile.configDir, 'file-history', sessionId);
  if (fs.existsSync(history)) fs.cpSync(history, path.join(toConfigDir, 'file-history', newId), { recursive: true });
  return dst;
}

const handoff = (from, to, sessionId) => copyConversation(from, to.configDir, sessionId);

// ---------- a login's model and effort ----------
//
// Claude Code keeps the model and effort level in each config folder's settings.json. To let a chat
// keep them when it moves, they are copied into the login it moves to. Only these keys are touched;
// plugins, MCP servers, hooks and permissions are never copied between logins.

const settingsFile = (profile) => path.join(profile.configDir, 'settings.json');

function readSettings(profile) {
  let raw;
  try { raw = fs.readFileSync(settingsFile(profile), 'utf8'); } catch { return {}; }
  if (!raw.trim()) return {};
  const s = JSON.parse(raw); // throws on a file that isn't plain JSON; callers then leave it alone
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('settings.json is not an object');
  return s;
}

// { model, effortLevel, modelEffort: { <model id>: <effort> } }, with only the parts the login has set.
function readSetup(profile) {
  let s;
  try { s = readSettings(profile); } catch { return null; }
  const setup = {};
  if (typeof s.model === 'string' && s.model) setup.model = s.model;
  if (typeof s.effortLevel === 'string' && s.effortLevel) setup.effortLevel = s.effortLevel;
  if (s.modelSettings && typeof s.modelSettings === 'object') {
    for (const [id, v] of Object.entries(s.modelSettings)) {
      if (v && typeof v.effortLevel === 'string') (setup.modelEffort ||= {})[id] = v.effortLevel;
    }
  }
  return setup;
}

// Writes a setup into a login's settings.json. Returns what was there before for each value that
// changed (null = wasn't set), or null if nothing changed. Pass that back to undo it.
function writeSetup(profile, setup) {
  const s = readSettings(profile);
  let raw = '';
  try { raw = fs.readFileSync(settingsFile(profile), 'utf8'); } catch { /* new file */ }
  const before = {};
  for (const key of ['model', 'effortLevel']) {
    if (!(key in setup) || s[key] === setup[key]) continue;
    before[key] = s[key] ?? null;
    if (setup[key] == null) delete s[key]; else s[key] = setup[key];
  }
  for (const [id, effort] of Object.entries(setup.modelEffort || {})) {
    const current = s.modelSettings && s.modelSettings[id] ? s.modelSettings[id].effortLevel : undefined;
    if (current === effort || (effort == null && current === undefined)) continue;
    (before.modelEffort ||= {})[id] = current ?? null;
    if (!s.modelSettings || typeof s.modelSettings !== 'object') s.modelSettings = {};
    if (effort == null) {
      if (s.modelSettings[id]) delete s.modelSettings[id].effortLevel;
      if (s.modelSettings[id] && !Object.keys(s.modelSettings[id]).length) delete s.modelSettings[id];
      if (!Object.keys(s.modelSettings).length) delete s.modelSettings;
    } else s.modelSettings[id] = { ...(s.modelSettings[id] || {}), effortLevel: effort };
  }
  if (!Object.keys(before).length) return null;
  // Keep the file's own indentation and final newline, so only the changed values differ.
  const indent = (/^\{\r?\n([ \t]+)"/.exec(raw) || [])[1] || 2;
  const file = settingsFile(profile);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(s, null, indent) + (/\n$/.test(raw) ? '\n' : ''));
  replaceFile(tmp, file);
  return before;
}

// ---------- limit detection ----------

// Observed in a real transcript when a 5-hour limit was hit:
// {"type":"assistant","isApiErrorMessage":true,"error":"rate_limit","apiErrorStatus":429,
//  "message":{"content":[{"type":"text","text":"You've hit your 5-hour limit · resets 3pm (UTC)"}]}}
// A 429 alone isn't enough: API-key logins also get short per-minute throttles with that status,
// which Claude Code retries by itself. Only the wording of a real usage or spend limit counts.
const LIMIT_TEXT = /hit your .*limit|reached your .*limit|usage limit|spend(ing)? limit|credit balance is too low|out of (extra )?(usage|credits)/i;

function entryText(entry) {
  const c = entry && entry.message && entry.message.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((b) => (b && b.text) || '').join(' ');
  return '';
}

function isLimitEntry(entry) {
  if (!entry || entry.type !== 'assistant' || !entry.isApiErrorMessage) return false;
  return entry.error === 'billing_error' || LIMIT_TEXT.test(entryText(entry));
}

// Reads what was appended to a conversation file since the last call and reports limit errors.
// With `since` (ms), entries stamped earlier are ignored: a new file can carry old history, for
// example a forked conversation, and an old limit in it must not count again.
class ConversationTail {
  constructor(file, fromStart, since = 0) {
    this.file = file;
    this.offset = !fromStart && fs.existsSync(file) ? fs.statSync(file).size : 0;
    this.buf = '';
    this.since = since;
  }

  read() {
    const found = [];
    let size;
    try { size = fs.statSync(this.file).size; } catch { return found; }
    if (size < this.offset) { this.offset = 0; this.buf = ''; }
    if (size === this.offset) return found;
    const fd = fs.openSync(this.file, 'r');
    try {
      const chunk = Buffer.alloc(size - this.offset);
      fs.readSync(fd, chunk, 0, chunk.length, this.offset);
      this.offset = size;
      this.buf += chunk.toString('utf8');
    } finally { fs.closeSync(fd); }
    const lines = this.buf.split('\n');
    this.buf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      if (this.since && entry.timestamp && Date.parse(entry.timestamp) < this.since) continue;
      if (isLimitEntry(entry)) found.push(entryText(entry));
    }
    return found;
  }
}

// A model the login could not use, as Claude Code reports it (seen with 2.1.337):
// {"type":"assistant","isApiErrorMessage":true,"error":"model_not_found","apiErrorStatus":404, ...}
const isModelRefusal = (entry) => Boolean(entry && entry.type === 'assistant' && entry.error === 'model_not_found');

// ---------- state ----------

const loadState = () => ({ exhausted: {}, cantUse: {}, ...readJson(STATE_FILE, {}) });

function updateState(fn) {
  const s = loadState();
  fn(s);
  writeJson(STATE_FILE, s);
  return s;
}

const markExhausted = (profile, message) =>
  updateState((s) => { s.exhausted[profile.name] = { at: new Date().toISOString(), message }; });

const clearExhausted = (name) => updateState((s) => { if (name) delete s.exhausted[name]; else s.exhausted = {}; });

function exhaustedInfo(profile) {
  const e = loadState().exhausted[profile.name];
  if (!e) return null;
  return Date.now() - Date.parse(e.at) < EXHAUSTED_MS ? e : null;
}

function nextProfile(profiles, current) {
  const start = profiles.findIndex((p) => p.name === current.name);
  for (let i = 1; i < profiles.length; i++) {
    const p = profiles[(start + i) % profiles.length];
    if (!exhaustedInfo(p)) return p;
  }
  return null;
}

const getActiveName = () => loadState().active;
const setActiveName = (name) => updateState((s) => { s.active = name; });

// `hyperclaude run` marks the conversations it manages, so the VS Code extension leaves them alone.
function markTerminalSession(sessionId) {
  fs.mkdirSync(TERMINAL_SESSIONS_DIR, { recursive: true });
  fs.writeFileSync(path.join(TERMINAL_SESSIONS_DIR, sessionId), String(process.pid));
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  for (const name of fs.readdirSync(TERMINAL_SESSIONS_DIR)) {
    const f = path.join(TERMINAL_SESSIONS_DIR, name);
    try { if (fs.statSync(f).mtimeMs < weekAgo) fs.unlinkSync(f); } catch { /* gone */ }
  }
}
const isTerminalSession = (sessionId) => fs.existsSync(path.join(TERMINAL_SESSIONS_DIR, sessionId));

// ---------- usage recorded by the status line ----------

const usageKey = (configDir) => crypto.createHash('sha256').update(pathKey(configDir)).digest('hex').slice(0, 12);

const writeUsage = (configDir, rateLimits) =>
  writeJson(path.join(USAGE_DIR, `${usageKey(configDir)}.json`), { configDir, updatedAt: new Date().toISOString(), rateLimits });

const readUsage = (profile) => readJson(path.join(USAGE_DIR, `${usageKey(profile.configDir)}.json`), null);

module.exports = {
  HOME, DEFAULT_CONFIG_DIR, STATE_DIR, USAGE_DIR, EXHAUSTED_MS, CONTINUE_PROMPT,
  expand, samePath, pathKey, findClaude, claudeCommand, profilesFile, detectConfigDirs, defaultProfiles, ensureProfilesFile, loadProfiles, saveProfiles,
  getProfile, isDefaultDir, profileEnv, authStatus, parseUsage, fetchUsage, fetchUsageText, queryUsage, usageFromControl,
  projectsDir, projectKey, findSession, copyConversation, handoff,
  entryText, isLimitEntry, isModelRefusal, ConversationTail, readSetup, writeSetup, updateState,
  loadState, markExhausted, clearExhausted, exhaustedInfo, nextProfile, getActiveName, setActiveName,
  markTerminalSession, isTerminalSession, usageKey, writeUsage, readUsage,
};
