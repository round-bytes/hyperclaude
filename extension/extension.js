// HyperClaude: several Claude Code logins in VS Code.
// - A bar above the Claude Code chat box: the chat's login, its session usage, and a popover with
//   every login's account and usage.
// - Switching a chat to another login in place: the conversation is copied over and the chat reopens on it.
// - When a chat hits a usage limit, it carries on with the next login.
'use strict';
const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const L = require('../src/lib.cjs');

const OFFICIAL_EXTENSION = 'anthropic.claude-code';
const OPEN_SESSION_COMMAND = 'claude-vscode.editor.open';
const MANAGED_KEY = 'managedEnvNames';
const HOOKS = Symbol.for('hyperclaude.webviewHooks');
const PAGE_MARK = 'id="hyperclaude-page"';
const REPO_FALLBACK = 'https://github.com/round-bytes/hyperclaude';
const STARS_KEY = 'githubStars';
const STARS_MAX_AGE = 6 * 60 * 60 * 1000;

let ctx;
let out;
let statusItem;
let activatedAt;
let hooks = null; // set once the chat bar is hooked into VS Code's webviews
let pageScript = '';
let restarts = 0;
const tails = new Map(); // conversation file -> ConversationTail
const recentLimits = new Map(); // "login:conversation" -> when its last limit was handled
const accounts = new Map(); // profile name -> `claude auth status` result
const usage = new Map(); // profile name -> fetchUsage result
const usageAsked = new Map(); // profile name -> when its usage was last requested
const chats = new Map(); // Claude Code chat webview -> { channelId, sessionId, login, busy, mounted, ... }
const panels = new Map(); // HyperClaude's own sidebar view -> its message token
let refreshing = false;

const cfg = () => vscode.workspace.getConfiguration('hyperclaude');
const log = (msg) => out.appendLine(`[${new Date().toLocaleTimeString()}] ${msg}`);

function profiles() {
  try { return L.loadProfiles(); } catch (e) { log(e.message); return []; }
}

function activeProfile(list = profiles()) {
  return list.find((p) => p.name === L.getActiveName()) || list[0];
}

// The Claude Code CLI to run for logins, usage and terminal sessions.
function claudeBin() {
  const official = vscode.extensions.getExtension(OFFICIAL_EXTENSION);
  return L.findClaude(official ? [path.join(official.extensionPath, 'resources', 'native-binary')] : []);
}

// ---------- pointing the official Claude Code panel at a profile ----------

function panelEnvEntries() {
  const raw = vscode.workspace.getConfiguration('claudeCode').get('environmentVariables');
  if (Array.isArray(raw)) return raw.filter((e) => e && typeof e.name === 'string');
  if (raw && typeof raw === 'object') return Object.entries(raw).map(([name, value]) => ({ name, value: String(value) }));
  return [];
}

// Config folder the panel currently uses: its CLAUDE_CONFIG_DIR setting, else VS Code's own environment.
function panelConfigDir() {
  const e = panelEnvEntries().find((x) => x.name === 'CLAUDE_CONFIG_DIR' && x.value);
  if (e) return L.expand(e.value);
  return process.env.CLAUDE_CONFIG_DIR ? L.expand(process.env.CLAUDE_CONFIG_DIR) : L.DEFAULT_CONFIG_DIR;
}

// Why HyperClaude can't point the Claude Code panel at another login, or null if it can.
// A workspace value of claudeCode.environmentVariables wins over the user value HyperClaude writes.
function panelProblem() {
  if (!vscode.extensions.getExtension(OFFICIAL_EXTENSION)) return 'the Claude Code extension is not installed';
  if (!cfg().get('controlClaudePanel')) return 'the setting hyperclaude.controlClaudePanel is off';
  const i = vscode.workspace.getConfiguration('claudeCode').inspect('environmentVariables');
  if (i && (i.workspaceValue !== undefined || i.workspaceFolderValue !== undefined)) {
    return 'this workspace sets claudeCode.environmentVariables itself, which overrides HyperClaude';
  }
  return null;
}

// Names that look like secrets. They are not written into VS Code settings, which Settings Sync
// copies to other machines; a login's API key belongs in that login's own settings (apiKeyHelper).
const SECRET_NAME = /key|token|secret|password|credential/i;
const looksSecret = (name) => SECRET_NAME.test(name) && !/tokens$/i.test(name); // MAX_THINKING_TOKENS is a number, not a secret

// Returns true when new Claude Code chats will run on `profile`.
async function applyToPanel(profile) {
  if (panelProblem()) return false;
  const managed = ctx.globalState.get(MANAGED_KEY, []);
  const ours = (e) => e.name === 'CLAUDE_CONFIG_DIR' || managed.some((m) => typeof m === 'object' ? m.name === e.name && m.value === e.value : m === e.name);
  const kept = panelEnvEntries().filter((e) => !ours(e));
  const added = [];
  // The default ~/.claude login only works with CLAUDE_CONFIG_DIR unset (tested), so we leave it out.
  if (!L.isDefaultDir(profile.configDir)) added.push({ name: 'CLAUDE_CONFIG_DIR', value: profile.configDir });
  else if (process.env.CLAUDE_CONFIG_DIR && !L.isDefaultDir(process.env.CLAUDE_CONFIG_DIR)) {
    log('Warning: VS Code was started with CLAUDE_CONFIG_DIR set, so the panel may not use ~/.claude.');
  }
  const skipped = [];
  for (const [name, value] of Object.entries(profile.env || {})) {
    if (looksSecret(name)) skipped.push(name);
    else added.push({ name, value: String(value) });
  }
  if (skipped.length) {
    log(`Not writing ${skipped.join(', ')} of "${profile.name}" into VS Code settings. Put the key in that login's settings.json (apiKeyHelper) instead.`);
    vscode.window.showWarningMessage(`HyperClaude doesn't copy ${skipped.join(', ')} into VS Code settings, where Settings Sync would spread it. Set it up in "${profile.name}"'s own Claude Code settings instead (apiKeyHelper); see the README.`);
  }
  try {
    await vscode.workspace.getConfiguration('claudeCode')
      .update('environmentVariables', [...kept, ...added], vscode.ConfigurationTarget.Global);
  } catch (e) {
    log(`Couldn't change the Claude Code panel's login: ${e.message}`);
    return false;
  }
  await ctx.globalState.update(MANAGED_KEY, added.filter((e) => e.name !== 'CLAUDE_CONFIG_DIR'));
  log(`Claude Code panel now uses "${profile.name}" (${profile.configDir}) for new sessions.`);
  return true;
}

// Makes `profile` the login for new chats. Returns false (after telling the person) if the panel
// can't follow, so callers don't go on to move a chat that would stay where it is.
async function switchTo(profile, { quiet = false } = {}) {
  const problem = panelProblem();
  if (problem) {
    vscode.window.showWarningMessage(`HyperClaude can't move Claude Code to "${profile.name}": ${problem}.`);
    return false;
  }
  if (!(await applyToPanel(profile))) {
    vscode.window.showWarningMessage(`HyperClaude couldn't move Claude Code to "${profile.name}". See HyperClaude: Show Log.`);
    return false;
  }
  L.setActiveName(profile.name);
  refreshUi();
  if (!quiet) {
    const email = accounts.get(profile.name)?.email;
    vscode.window.showInformationMessage(
      `Claude login: ${profile.name}${email ? ` (${email})` : ''}. New Claude Code chats use it. To move an open chat, use the bar above its chat box.`);
  }
  return true;
}

// ---------- watching panel conversations for limit errors ----------

const workspaceDirs = () => (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);

// Folders whose conversations to watch: the workspace folders, plus wherever the open chats really are.
function watchedProjectDirs(profile) {
  const dirs = new Set(workspaceDirs().map((f) => path.join(L.projectsDir(profile), L.projectKey(f))));
  for (const c of chats.values()) {
    if (c.cwd) dirs.add(path.join(L.projectsDir(profile), L.projectKey(c.cwd)));
    if (c.sessionId && c.login === profile.name) {
      const f = L.findSession(profile, c.sessionId);
      if (f) dirs.add(path.dirname(f));
    }
  }
  return dirs;
}

function scanForLimits() {
  const list = profiles();
  if (tails.size > 2000) for (const [key, tail] of tails) if (!fs.existsSync(tail.file)) tails.delete(key);
  for (const profile of list) {
    for (const dir of watchedProjectDirs(profile)) {
      let names;
      try { names = fs.readdirSync(dir); } catch { continue; }
      for (const name of names) {
        if (!name.endsWith('.jsonl')) continue;
        const file = path.join(dir, name);
        let tail = tails.get(L.pathKey(file));
        if (!tail) {
          let born = 0;
          try { const st = fs.statSync(file); born = st.birthtimeMs || st.ctimeMs; } catch { continue; } // some Linux filesystems report no birth time
          // Old files: only new lines count. New files: only entries written since HyperClaude started.
          tail = new L.ConversationTail(file, born > activatedAt, activatedAt);
          tails.set(L.pathKey(file), tail);
        }
        const hits = tail.read();
        if (hits.length) {
          onLimit(list, profile, name.slice(0, -'.jsonl'.length), hits[hits.length - 1])
            .catch((e) => log(`Couldn't handle the limit in ${name}: ${e.message}`));
        }
      }
    }
  }
}

// The next login that has room: signed in, not flagged as at its limit, and not shown as used up by its last usage reading.
function nextUsable(list, current) {
  const start = list.findIndex((p) => p.name === current.name);
  for (let i = 1; i < list.length; i++) {
    const p = list[(start + i) % list.length];
    const a = accounts.get(p.name);
    const signedOut = Boolean(a) && a.loggedIn === false && !a.error; // "couldn't check" is not "signed out"
    if (!L.exhaustedInfo(p) && !usage.get(p.name)?.blocked && !signedOut) return p;
  }
  return null;
}

async function onLimit(list, profile, sessionId, text) {
  if (L.isTerminalSession(sessionId)) return; // terminal sessions handle themselves
  const key = `${profile.name}:${sessionId}`;
  if (Date.now() - (recentLimits.get(key) || 0) < 30000) return; // one limit can be written more than once
  recentLimits.set(key, Date.now());
  L.markExhausted(profile, text);
  log(`"${profile.name}" hit a limit in conversation ${sessionId}: ${text}`);
  refreshUi();
  refreshUsage([profile.name]);
  // With the bar in place HyperClaude knows every Claude Code chat; anything else (for example
  // `claude` in a terminal) isn't its to move.
  if (hooks && ![...chats].some(([wv, c]) => c.sessionId === sessionId && alive(wv))) {
    log(`Conversation ${sessionId} isn't open in a Claude Code chat, so it's left alone.`);
    return;
  }

  const mode = cfg().get('autoSwitch');
  const next = nextUsable(list, profile);
  if (!next) {
    vscode.window.showWarningMessage(list.length > 1
      ? `Claude: "${profile.name}" hit its limit and no other login has room. ${text}`
      : `Claude: "${profile.name}" hit its limit. Add another login to carry on when that happens. ${text}`);
    return;
  }
  if (mode === 'off') {
    vscode.window.showWarningMessage(`Claude: "${profile.name}" hit its limit. ${text}`, `Continue on ${next.name}`)
      .then((c) => c && continueOn(profile, next, sessionId));
    return;
  }
  if (mode === 'ask') {
    const choice = await vscode.window.showWarningMessage(
      `Claude: "${profile.name}" hit its limit. Continue this conversation on "${next.name}"?`, 'Continue', 'Not now');
    if (choice !== 'Continue') return;
  }
  await continueOn(profile, next, sessionId);
}

// ---------- keeping a chat's model and effort when it moves ----------
//
// The setup travels with the person: it is read from the login a chat leaves and written to the login
// it moves to. A login that turned out not to have the model keeps its own setup instead, and its
// own setup is never passed on (otherwise one login's limits would spread to the others).

const setupLabel = (setup) => [setup.model, setup.effortLevel].filter(Boolean).join(', ');

// Returns { to, setup, before } when the target login's settings were changed, else null.
function carrySetup(from, to) {
  if (cfg().get('keepSetup') === false || !from || from.name === to.name) return null;
  try {
    const st = L.loadState();
    const setup = st.ownSetup && st.ownSetup[from.name] ? st.sharedSetup : L.readSetup(from);
    if (!setup || !Object.keys(setup).length) return null;
    L.updateState((s) => { s.sharedSetup = setup; });
    if (setup.model && (st.cantUse[to.name] || []).includes(setup.model)) {
      L.updateState((s) => { (s.ownSetup ||= {})[to.name] = setup.model; });
      log(`"${to.name}" can't use ${setup.model}, so it keeps its own model.`);
      return null;
    }
    const before = L.writeSetup(to, setup);
    L.updateState((s) => { if (s.ownSetup) delete s.ownSetup[to.name]; });
    if (!before) return null;
    log(`"${to.name}" now uses ${setupLabel(setup)}, carried over from "${from.name}".`);
    return { to: to.name, setup, before };
  } catch (e) {
    log(`Couldn't carry the model and effort to "${to.name}" (${e.message}). It keeps its own.`);
    return null;
  }
}

// The login a chat moved to doesn't have the carried model: give the login its own setup back,
// remember that, and start the chat again.
function undoCarry(wv, c) {
  const carried = c.carried;
  c.carried = null;
  const profile = profiles().find((p) => p.name === carried.to);
  if (!profile) return;
  try { L.writeSetup(profile, carried.before); } catch (e) { log(`Couldn't restore "${profile.name}" settings: ${e.message}`); }
  L.updateState((s) => {
    if (carried.setup.model) { const list = s.cantUse[profile.name] ||= []; if (!list.includes(carried.setup.model)) list.push(carried.setup.model); }
    (s.ownSetup ||= {})[profile.name] = carried.setup.model || true;
  });
  const own = L.readSetup(profile);
  log(`"${profile.name}" can't use ${carried.setup.model}. Restored its own model${own && own.model ? ` (${own.model})` : ''}.`);
  vscode.window.showWarningMessage(
    `Claude: "${profile.name}" can't use the model ${carried.setup.model}, so this chat uses ${own && own.model ? own.model : `"${profile.name}"'s default model`} there. Your last message wasn't answered${carried.resend ? '; sending it again' : ', send it again'}.`);
  if (carried.resend && alive(wv)) {
    c.afterRelaunchAt = Date.now();
    c.afterRelaunch = () => setTimeout(() => safePost(wv, { type: 'hyperclaude:send', text: L.CONTINUE_PROMPT }), 1500);
  }
  if (alive(wv)) restartPage(wv);
}

// Copies a conversation into another login under the same ID, unless that login's copy is newer.
// Returns the file in the other login. The copy is then read from its end, so old limit errors
// inside it don't count again.
function copyAcross(from, to, sessionId) {
  const src = L.findSession(from, sessionId);
  if (!src) return null;
  const existing = L.findSession(to, sessionId);
  let dst = existing;
  if (!existing || fs.statSync(existing).mtimeMs <= fs.statSync(src).mtimeMs) {
    // The other login's older copy may hold turns this one doesn't: keep it beside the new one.
    if (existing) { try { fs.copyFileSync(existing, `${existing}.hyperclaude-backup`); } catch { /* best effort */ } }
    dst = L.copyConversation(from, to.configDir, sessionId);
  }
  tails.set(L.pathKey(dst), new L.ConversationTail(dst, false));
  return dst;
}

// Moving a chat changes one setting that every chat reads when it starts. So moves run one at a
// time, and each waits until its chat has started again (or 10 seconds) before the next begins.
let moving = Promise.resolve();
function oneAtATime(fn) {
  const run = moving.then(fn, fn);
  moving = run.catch(() => {});
  return run;
}
function relaunched(c) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { c.onLaunch = null; resolve(false); }, 10000);
    c.onLaunch = () => { clearTimeout(timer); c.onLaunch = null; resolve(true); };
  });
}
const RELAUNCH_WINDOW_MS = 30000; // a "continue" that didn't get its restart in this time is dropped

// Carries a conversation on with `next` after `from` hit its limit. If the conversation is open in a
// Claude Code chat, that chat switches in place and gets the "continue" message. Otherwise the
// conversation is copied under a new ID and opened in a new tab.
function continueOn(from, next, sessionId) { return oneAtATime(() => continueOnNow(from, next, sessionId)); }

async function continueOnNow(from, next, sessionId) {
  const open = [...chats].find(([wv, c]) => c.sessionId === sessionId && alive(wv));
  if (open) {
    const [wv, c] = open;
    if (panelProblem()) { await switchTo(next, { quiet: true }); return; } // says why it can't
    const carried = carrySetup(from, next);
    if (!(await switchTo(next, { quiet: true }))) return;
    c.carried = carried && { ...carried, resend: true };
    try { copyAcross(from, next, sessionId); } catch (e) {
      c.carried = null;
      vscode.window.showErrorMessage(`Claude: couldn't copy the conversation to "${next.name}": ${e.message}`);
      return;
    }
    c.afterRelaunchAt = Date.now();
    c.afterRelaunch = () => setTimeout(() => {
      c.sent = (ok, reason) => {
        if (ok) return;
        vscode.window.showInformationMessage(`Claude: this chat is now on "${next.name}". Send "continue" to carry on${reason ? ` (${reason})` : ''}.`);
      };
      safePost(wv, { type: 'hyperclaude:send', text: L.CONTINUE_PROMPT });
    }, 1500);
    const started = relaunched(c);
    restartPage(wv);
    log(`Conversation ${sessionId} continues on "${next.name}" in the same chat.`);
    vscode.window.showInformationMessage(`Claude: "${from.name}" hit its limit, so this chat continues on "${next.name}".`);
    await started;
    return;
  }

  if (panelProblem()) { await switchTo(next, { quiet: true }); return; } // says why it can't
  carrySetup(from, next);
  if (!(await switchTo(next, { quiet: true }))) return;
  const newId = crypto.randomUUID();
  const copies = [];
  try {
    copies.push(L.copyConversation(from, next.configDir, sessionId, newId));
    // Also copy where the panel lists conversations, in case it reads a different folder.
    const listDir = panelConfigDir();
    if (listDir !== next.configDir) copies.push(L.copyConversation(from, listDir, sessionId, newId));
  } catch (e) {
    vscode.window.showErrorMessage(`Claude: couldn't copy the conversation: ${e.message}`);
    return;
  }
  for (const f of copies) tails.set(L.pathKey(f), new L.ConversationTail(f, false));
  log(`Copied ${sessionId} -> ${newId} into "${next.name}".`);
  try {
    await vscode.commands.executeCommand(OPEN_SESSION_COMMAND, newId, L.CONTINUE_PROMPT);
    vscode.window.showInformationMessage(
      `Claude: "${from.name}" hit its limit, so the conversation is open on "${next.name}" in a new tab. Send "continue" there if it doesn't start by itself.`);
  } catch (e) {
    log(`Opening the session failed: ${e.message}`);
    vscode.window.showWarningMessage(`Switched to "${next.name}". Open the conversation from Claude Code's session history (ID ${newId}).`);
  }
}

// ---------- the break reminder ----------
//
// Every so often (45 minutes by default) the bar turns blue and asks the person to take a break and
// drink some water, until they press Done. The time of the last break is kept in HyperClaude's
// shared state, so Done in one VS Code window clears the reminder in every window.

const breakMinutes = () => Math.max(5, Number(cfg().get('breakMinutes')) || 45);
const breakOn = () => cfg().get('breakReminder') !== false;
const lastBreak = () => Date.parse(L.loadState().lastBreak || 0) || 0;
const breakDue = () => breakOn() && Date.now() - lastBreak() >= breakMinutes() * 60000;
let breakWasDue = false;

function startBreakClock() {
  // A fresh VS Code session starts a fresh interval: time with VS Code closed counts as a break.
  if (Date.now() - lastBreak() >= breakMinutes() * 60000) L.updateState((st) => { st.lastBreak = new Date().toISOString(); });
}

function checkBreak() {
  const due = breakDue();
  if (due === breakWasDue) return;
  breakWasDue = due;
  refreshUi();
  // No chat shows the bar: say it in a notification instead.
  if (due && !barShowing()) {
    vscode.window.showInformationMessage('Time for a break: stand up, stretch and drink some water.', 'Done').then((c) => c && takeBreak());
  }
}

function takeBreak() {
  L.updateState((st) => { st.lastBreak = new Date().toISOString(); });
  breakWasDue = false;
  refreshUi();
}

// ---------- "While Claude works": short-video feeds in the browser ----------
//
// Off by default. When Claude has been working on an answer for 10 seconds, the chosen feeds open in
// the person's browser, one window each, side by side across the screen. Later long answers bring
// those same windows back to the front. On macOS with Chrome, Brave, Edge or Safari, HyperClaude
// places the windows itself (through the browser's own scripting, so macOS asks once for
// permission). Anywhere else the feeds open as ordinary browser tabs, at most every 15 minutes.

const FEEDS = {
  youtube: 'https://www.youtube.com/shorts',
  tiktok: 'https://www.tiktok.com/foryou',
  instagram: 'https://www.instagram.com/reels/',
  xiaohongshu: 'https://www.xiaohongshu.com/explore',
};
const FEED_AFTER_MS = 10000;
const FEED_EVERY_MS = 15 * 60000;
const SCRIPTABLE = { 'com.google.chrome': 'Google Chrome', 'com.brave.browser': 'Brave Browser', 'com.microsoft.edgemac': 'Microsoft Edge', 'com.apple.safari': 'Safari' };
let feedOpenedAt = 0;
let feedWindows = null; // { browser, ids } of the windows HyperClaude placed

const feedsOn = () => cfg().get('whileWaiting') === true;
const feedSites = () => {
  const v = cfg().get('feeds');
  const list = (Array.isArray(v) ? v : []).filter((x) => FEEDS[x]);
  return list.length ? Object.keys(FEEDS).filter((x) => list.includes(x)) : ['youtube'];
};

// The default browser's app name if HyperClaude can place its windows, else null.
function scriptableBrowser() {
  if (process.platform !== 'darwin') return null;
  try {
    const plist = path.join(L.HOME, 'Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist');
    const out = require('node:child_process').execFileSync('plutil', ['-convert', 'json', '-o', '-', plist], { encoding: 'utf8', timeout: 5000 });
    const h = (JSON.parse(out).LSHandlers || []).find((x) => x.LSHandlerURLScheme === 'https');
    return h ? SCRIPTABLE[String(h.LSHandlerRoleAll || '').toLowerCase()] || null : null;
  } catch { return null; }
}

// JavaScript for Automation: open one window per URL, side by side over the main screen's free area,
// or bring the windows from last time back to the front if they are all still open.
const PLACE_WINDOWS = `function run(argv) {
  ObjC.import('AppKit');
  const name = argv[0], urls = JSON.parse(argv[1]), keep = JSON.parse(argv[2]);
  const app = Application(name);
  if (keep.length === urls.length) {
    const open = app.windows().filter((w) => keep.indexOf(w.id()) >= 0);
    if (open.length === keep.length) { open.forEach((w) => { w.index = 1; }); app.activate(); return JSON.stringify(keep); }
  }
  const scr = $.NSScreen.mainScreen, fr = scr.frame, vf = scr.visibleFrame;
  const top = fr.size.height - (vf.origin.y + vf.size.height), w = Math.floor(vf.size.width / urls.length);
  app.activate();
  const ids = [];
  urls.forEach((u, i) => {
    let win;
    if (name === 'Safari') { app.Document({ url: u }).make(); win = app.windows[0]; }
    else { win = app.Window().make(); win.activeTab.url = u; }
    win.bounds = { x: vf.origin.x + i * w, y: top, width: w, height: vf.size.height };
    ids.push(win.id());
  });
  return JSON.stringify(ids);
}`;

function openFeeds(reason) {
  const sites = feedSites();
  const urls = sites.map((x) => FEEDS[x]);
  const browser = scriptableBrowser();
  if (browser) {
    const keep = feedWindows && feedWindows.browser === browser ? feedWindows.ids : [];
    require('node:child_process').execFile('osascript', ['-l', 'JavaScript', '-e', PLACE_WINDOWS, browser, JSON.stringify(urls), JSON.stringify(keep)], { timeout: 20000 }, (err, out) => {
      if (err) {
        log(`Couldn't place the feed windows in ${browser} (${String(err.message).split('\n')[0]}). Opening them as tabs instead.`);
        for (const u of urls) vscode.env.openExternal(vscode.Uri.parse(u));
        return;
      }
      try { feedWindows = { browser, ids: JSON.parse(String(out).trim()) }; } catch { feedWindows = null; }
      log(`${reason}: ${sites.join(' + ')} in ${browser}.`);
    });
    return;
  }
  if (reason !== 'Open now' && Date.now() - feedOpenedAt < FEED_EVERY_MS) return;
  feedOpenedAt = Date.now();
  for (const u of urls) vscode.env.openExternal(vscode.Uri.parse(u));
  log(`${reason}: opened ${sites.join(' + ')} in the browser.`);
}

function claudeStarted(c) {
  clearTimeout(c.feedTimer);
  if (!feedsOn()) return;
  c.feedTimer = setTimeout(() => { if (c.busy) openFeeds('Claude is working'); }, FEED_AFTER_MS);
}

// ---------- account and usage data ----------

async function refreshAccounts() {
  const bin = claudeBin();
  await Promise.all(profiles().map(async (p) => accounts.set(p.name, await L.authStatus(p, bin))));
  refreshUi();
}

// Reads usage for every login, or only the named ones.
async function refreshUsage(names) {
  if (refreshing) return;
  refreshing = true;
  refreshUi();
  try {
    const bin = claudeBin();
    await Promise.all(profiles().filter((p) => !names || names.includes(p.name)).map(async (p) => {
      const a = accounts.get(p.name);
      if (a && !a.loggedIn) { usage.delete(p.name); return; }
      usageAsked.set(p.name, Date.now());
      usage.set(p.name, await L.fetchUsage(p, bin));
    }));
  } finally {
    refreshing = false;
    refreshUi();
  }
}

// Refresh usage if it's older than the configured interval.
function maybeRefreshUsage() {
  const maxAge = Math.max(1, cfg().get('usageRefreshMinutes') || 5) * 60000;
  const readable = profiles().filter((p) => accounts.get(p.name)?.loggedIn !== false);
  if (!readable.length) return;
  const oldest = Math.min(...readable.map((p) => Date.parse(usage.get(p.name)?.fetchedAt || 0) || 0));
  if (Date.now() - oldest > maxAge) refreshUsage();
}

// After Claude answers in a chat, that login's usage has moved: read it again, at most once a minute.
function refreshUsageSoon(name) {
  if (!name || Date.now() - (usageAsked.get(name) || 0) < 60000) return;
  usageAsked.set(name, Date.now());
  setTimeout(() => refreshUsage([name]), 4000);
}

// ---------- the GitHub link ----------

function repoUrl() {
  const url = ctx.extension?.packageJSON?.repository?.url || REPO_FALLBACK;
  return String(url).replace(/^git\+/, '').replace(/\.git$/, '');
}

// The star count comes from GitHub's public API, asked at most every six hours and kept between
// sessions. Nothing about the person or their work is sent. A repository that can't be read just
// shows the link without a number.
async function refreshStars() {
  if (cfg().get('githubLink') === false) return;
  const saved = ctx.globalState.get(STARS_KEY, {});
  if (Date.now() - (saved.at || 0) < STARS_MAX_AGE) return;
  const m = /github\.com\/([^/]+\/[^/]+)/.exec(repoUrl());
  if (!m || typeof fetch !== 'function') return;
  let stars = saved.stars ?? null;
  try {
    const res = await fetch(`https://api.github.com/repos/${m[1]}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hyperclaude-vscode' }, signal: AbortSignal.timeout(10000) });
    if (res.ok) stars = Number((await res.json()).stargazers_count) || 0;
    else if (res.status === 404) stars = null;
  } catch { /* offline: keep the last number */ }
  await ctx.globalState.update(STARS_KEY, { stars, at: Date.now() });
  refreshUi();
}

const PLAN_NAMES = { max: 'Claude Max', pro: 'Claude Pro', team: 'Team', enterprise: 'Enterprise', free: 'Free' };

function viewState() {
  const list = profiles();
  const active = activeProfile(list);
  return {
    active: active ? active.name : null,
    loading: refreshing,
    autoContinue: cfg().get('autoSwitch') !== 'off',
    keepSetup: cfg().get('keepSetup') !== false,
    feeds: { on: feedsOn(), sites: feedSites() },
    reminder: { on: breakOn(), minutes: breakMinutes(), due: breakDue(), nextAt: breakOn() ? new Date(lastBreak() + breakMinutes() * 60000).toISOString() : null },
    repo: cfg().get('githubLink') === false ? null : { url: repoUrl(), stars: ctx.globalState.get(STARS_KEY, {}).stars ?? null },
    logins: list.map((p) => {
      const a = accounts.get(p.name);
      const u = usage.get(p.name);
      const ex = L.exhaustedInfo(p);
      return {
        name: p.name,
        configDir: p.configDir.replace(L.HOME, '~'),
        checked: Boolean(a),
        loggedIn: Boolean(a && a.loggedIn),
        email: a && a.email,
        org: a && a.orgName,
        plan: a && a.loggedIn ? (PLAN_NAMES[a.subscriptionType] || a.subscriptionType || (a.authMethod === 'claude.ai' ? 'Claude' : a.authMethod)) : null,
        signIn: a && a.loggedIn ? (a.authMethod === 'claude.ai' ? 'Claude AI' : a.authMethod) : null,
        meters: u ? u.meters : null,
        usageNote: u ? (u.ok ? (u.meters.length ? null : u.note || 'No usage limits reported for this login.') : `Couldn't read usage: ${u.summary}`) : null,
        fetchedAt: u ? u.fetchedAt : null,
        blocked: Boolean(u && u.blocked),
        limit: ex ? ex.message : null,
      };
    }),
  };
}

function sessionPercent(name) {
  const meters = usage.get(name)?.meters || [];
  const m = meters.find((x) => /session/i.test(x.label)) || meters[0]; // a login on credits alone has no session meter
  if (m) return m.percent;
  const fh = L.readUsage({ configDir: profiles().find((p) => p.name === name)?.configDir || '' })?.rateLimits?.five_hour;
  return fh && typeof fh.used_percentage === 'number' ? Math.round(fh.used_percentage) : null;
}

const barShowing = () => [...chats].some(([wv, c]) => c.mounted && alive(wv));
const panelShowing = () => [...panels.keys()].some((v) => v.visible);

function refreshUi() {
  const state = viewState();
  for (const [wv, c] of chats) {
    if (!c.adopting && alive(wv)) safePost(wv, { type: 'hyperclaude:state', state: { ...state, chat: c.login || state.active } });
  }
  for (const [view, token] of panels) {
    try { Promise.resolve(view.webview.postMessage({ type: 'hyperclaude:state', token, state: { ...state, chat: state.active } })).catch(() => {}); } catch { panels.delete(view); }
  }
  if (!statusItem) return;
  const mode = cfg().get('statusBar');
  if (!state.active || mode === 'never' || (mode !== 'always' && barShowing())) { statusItem.hide(); return; }
  const ex = state.logins.find((l) => l.name === state.active)?.limit;
  const pct = sessionPercent(state.active);
  statusItem.text = `$(account) ${state.active}${pct != null ? ` · ${pct}%` : ''}${ex ? ' $(warning)' : ''}`;
  statusItem.tooltip = 'HyperClaude: click to switch Claude login';
  statusItem.backgroundColor = ex ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
  statusItem.show();
}

// ---------- the bar above the Claude Code chat box ----------
//
// Claude Code's chat is a webview owned by Anthropic's extension, and VS Code gives one extension no
// way into another's webview. Both run in the same extension host, though, and share the Webview
// class. We wrap that class's `html` setter and `postMessage`, so that when Claude Code builds its
// chat page we can add our own script to it (extension/page.js) and follow which conversation and
// login each chat runs on. Nothing on disk is changed, and Claude Code's files are not touched.
// This relies on how Claude Code's page is built today: if an update changes that, the bar simply
// doesn't appear and the status bar item takes over.

function alive(wv) {
  try { hooks.getHtml(wv); return true; } catch { chats.delete(wv); return false; }
}

function safePost(wv, message) {
  const c = chats.get(wv);
  const m = c && c.token ? { ...message, token: c.token } : message;
  try { Promise.resolve(wv.postMessage(m)).catch(() => {}); } catch { chats.delete(wv); }
}

function installChatBar() {
  if (!cfg().get('chatBar')) return false;
  try {
    pageScript = fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8');
    // The Webview class isn't exported; a throwaway panel is the only way to reach it.
    const probe = vscode.window.createWebviewPanel('hyperclaude.probe', 'HyperClaude', { viewColumn: vscode.ViewColumn.Active, preserveFocus: true });
    const proto = Object.getPrototypeOf(probe.webview);
    probe.dispose();
    let h = proto[HOOKS];
    if (!h) {
      const desc = Object.getOwnPropertyDescriptor(proto, 'html');
      const post = proto.postMessage;
      if (!desc || !desc.get || !desc.set || !desc.configurable || typeof post !== 'function') throw new Error('this VS Code version builds webviews differently');
      h = { onHtml: null, onPost: null, getHtml: (wv) => desc.get.call(wv), setHtml: (wv, v) => desc.set.call(wv, v) };
      Object.defineProperty(proto, 'html', {
        ...desc,
        set(value) {
          let v = value;
          try { if (h.onHtml) v = h.onHtml(this, value); } catch { v = value; }
          desc.set.call(this, v);
        },
      });
      proto.postMessage = function (message) {
        try { if (h.onPost) h.onPost(this, message); } catch { /* never get in Claude Code's way */ }
        return post.apply(this, arguments);
      };
      Object.defineProperty(proto, HOOKS, { value: h, configurable: true });
    }
    h.onHtml = onChatHtml;
    h.onPost = onMessageToChat;
    hooks = h;
    return true;
  } catch (e) {
    log(`Couldn't add the bar to the Claude Code chat (${e.message}). The status bar item is used instead.`);
    hooks = null;
    return false;
  }
}

// The nonce of Claude Code's chat page, or null for any other page.
function chatPageNonce(html) {
  if (typeof html !== 'string') return null;
  const nonce = /script-src[^;"]*'nonce-([^'"]+)'/.exec(html);
  if (!nonce || !/webview\/index\.js/.test(html) || !/<title>\s*Claude/i.test(html) && !html.includes('claude-panel-script') || !html.includes('</head>')) return null;
  return nonce[1];
}

function follow(wv) {
  let c = chats.get(wv);
  if (!c) {
    c = { channelId: null, sessionId: null, cwd: null, login: null, busy: false, mounted: false, token: crypto.randomBytes(18).toString('base64url') };
    chats.set(wv, c);
    wv.onDidReceiveMessage((m) => { try { onMessageFromChat(wv, m); } catch (e) { log(`Chat bar error: ${e.message}`); } });
  }
  return c;
}

// Called for every webview page any extension sets. Only Claude Code's chat page is changed.
function onChatHtml(wv, html) {
  if (typeof html !== 'string' || html.includes(PAGE_MARK)) return html;
  const nonce = chatPageNonce(html);
  if (!nonce) return html;
  const c = follow(wv);
  const script = pageScript.split('__HYPERCLAUDE_TOKEN__').join(c.token);
  return html.replace('</head>', () => `<script nonce="${nonce}" ${PAGE_MARK}>${script}</script></head>`);
}

// A Claude Code chat that was open before HyperClaude started (VS Code restores chat tabs, and can
// do that before HyperClaude loads) has no bar. HyperClaude first notices such a chat when Claude
// Code sends it a message. It then waits until Claude isn't answering, and reloads the page with
// the bar added; Claude Code reopens the same conversation, as it does after any reload.
function adoptOpenChat(wv) {
  if (!hooks || chats.has(wv)) return;
  let html;
  try { html = hooks.getHtml(wv); } catch { return; }
  if (!chatPageNonce(html) || html.includes(PAGE_MARK)) return;
  const c = follow(wv);
  c.adopting = true;
  c.lastAnswer = 0;
  log('Found a Claude Code chat that was open before HyperClaude started; adding the bar once Claude is not answering.');
  armAdoption(wv, c, 1500);
}

// Adds the bar as soon as Claude isn't answering in that chat. Only Claude's answer traffic counts:
// Claude Code's other requests to its page, and HyperClaude's own messages, don't delay it. An
// answer that has been silent for a minute (a long tool run, or a missed end) doesn't block forever.
function armAdoption(wv, c, ms) {
  clearTimeout(c.adoptTimer);
  c.adoptTimer = setTimeout(() => {
    if (!c.adopting || !alive(wv)) return;
    const quietFor = Date.now() - c.lastAnswer;
    if ((c.busy && quietFor < 60000) || quietFor < 1500) { armAdoption(wv, c, 1000); return; }
    c.adopting = false;
    c.busy = false;
    try {
      const html = hooks.getHtml(wv);
      hooks.setHtml(wv, onChatHtml(wv, html.replace(/<!--hc\d+-->$/, '')) + `<!--hc${++restarts}-->`);
      log('Added the bar to a chat that was already open.');
    } catch (e) { log(`Couldn't add the bar to an open chat: ${e.message}`); }
  }, ms);
}

// Reloads a chat's page. Claude Code then starts that chat's Claude process again, with the login
// the settings point at now, and reopens the same conversation (tested with Claude Code 2.1.337).
function restartPage(wv) {
  const c = chats.get(wv);
  if (c) { c.mounted = false; c.busy = false; }
  hooks.setHtml(wv, hooks.getHtml(wv).replace(/<!--hc\d+-->$/, '') + `<!--hc${++restarts}-->`);
}

// Buttons the chat bar and the sidebar panel share. Returns true when handled.
function onCommonMessage(m, profile) {
  switch (m.type) {
    case 'hyperclaude:signin': if (profile) signIn(profile); return true;
    case 'hyperclaude:refresh': refreshAccounts().then(() => refreshUsage()); return true;
    case 'hyperclaude:add': addLogin(); return true;
    case 'hyperclaude:auto': // the auto-continue switch
      vscode.workspace.getConfiguration('hyperclaude').update('autoSwitch', m.on === false ? 'off' : 'auto', vscode.ConfigurationTarget.Global).then(refreshUi, (e) => log(`Couldn't save the auto-continue setting: ${e.message}`));
      return true;
    case 'hyperclaude:keep': // the "keep model and effort" switch
      vscode.workspace.getConfiguration('hyperclaude').update('keepSetup', m.on !== false, vscode.ConfigurationTarget.Global).then(refreshUi, (e) => log(`Couldn't save the setting: ${e.message}`));
      return true;
    case 'hyperclaude:github': vscode.env.openExternal(vscode.Uri.parse(repoUrl())); return true;
    case 'hyperclaude:water': // the break reminder switch
      vscode.workspace.getConfiguration('hyperclaude').update('breakReminder', m.on !== false, vscode.ConfigurationTarget.Global)
        .then(() => { if (m.on !== false) takeBreak(); else refreshUi(); }, (e) => log(`Couldn't save the setting: ${e.message}`));
      return true;
    case 'hyperclaude:breakevery': {
      const minutes = Number(m.minutes);
      if (![30, 45, 60, 90].includes(minutes)) return true;
      vscode.workspace.getConfiguration('hyperclaude').update('breakMinutes', minutes, vscode.ConfigurationTarget.Global).then(refreshUi, (e) => log(`Couldn't save the setting: ${e.message}`));
      return true;
    }
    case 'hyperclaude:breakdone': takeBreak(); return true;
    case 'hyperclaude:feeds': {
      const sites = (Array.isArray(m.sites) ? m.sites : []).filter((x) => FEEDS[x]);
      const conf = vscode.workspace.getConfiguration('hyperclaude');
      Promise.all([conf.update('whileWaiting', m.on === true, vscode.ConfigurationTarget.Global),
        sites.length ? conf.update('feeds', sites, vscode.ConfigurationTarget.Global) : null]).then(refreshUi, (e) => log(`Couldn't save the setting: ${e.message}`));
      return true;
    }
    case 'hyperclaude:feednow': openFeeds('Open now'); return true;
    case 'hyperclaude:settings': vscode.commands.executeCommand('workbench.view.extension.hyperclaude'); return true;
    case 'hyperclaude:allsettings': vscode.commands.executeCommand('workbench.action.openSettings', '@ext:roundbytes.hyperclaude'); return true;
    case 'hyperclaude:remove': if (profile) removeLogin(profile).catch((e) => log(`Couldn't remove the login: ${e.message}`)); return true;
    default: return false;
  }
}

function onMessageFromChat(wv, m) {
  const c = chats.get(wv);
  if (!c || !m || typeof m.type !== 'string') return;
  // HyperClaude's own messages must carry this page's token; anything else on the channel can't pose as the bar.
  if (m.type.startsWith('hyperclaude:') && m.token !== c.token) return;
  const profile = m.name && profiles().find((p) => p.name === m.name);
  switch (m.type) {
    case 'launch_claude': { // the chat starts (or resumes) a conversation: note which login it starts on
      if (m.ahead === true) break;
      c.channelId = m.channelId;
      c.sessionId = m.resume || null;
      c.cwd = typeof m.cwd === 'string' ? m.cwd : c.cwd;
      c.login = profiles().find((p) => L.samePath(p.configDir, panelConfigDir()))?.name || null;
      c.busy = false;
      c.ready = c.afterRelaunch && Date.now() - (c.afterRelaunchAt || 0) < RELAUNCH_WINDOW_MS ? c.afterRelaunch : null;
      c.afterRelaunch = null;
      if (c.onLaunch) c.onLaunch();
      refreshUi();
      break;
    }
    case 'io_message': if (m.channelId === c.channelId && m.message && m.message.type === 'user') { c.busy = true; claudeStarted(c); } break; // the person sent something
    case 'interrupt_claude': if (m.channelId === c.channelId) c.busy = false; break;
    case 'request': if (m.request && m.request.type === 'init') { c.mounted = false; refreshUi(); } break; // the page (re)loaded
    case 'hyperclaude:mounted': c.mounted = true; refreshUi(); maybeRefreshUsage(); break;
    case 'hyperclaude:use': if (profile) useLoginInChat(profile, wv).catch((e) => log(`Couldn't switch: ${e.message}`)); break;
    case 'hyperclaude:sent': { const f = c.sent; c.sent = null; if (f) f(Boolean(m.ok), m.reason); break; }
    default: onCommonMessage(m, profile);
  }
}

// ---------- HyperClaude's own sidebar view (its icon on the left bar) ----------
//
// The same Accounts & Usage as the bar's popover, as a full panel. It works without the chat bar,
// so it keeps working even if a Claude Code update stops the bar from being added.

class AccountsPanel {
  resolveWebviewView(view) {
    const token = crypto.randomBytes(18).toString('base64url');
    const nonce = crypto.randomBytes(16).toString('base64');
    panels.set(view, token);
    view.onDidDispose(() => panels.delete(view));
    view.onDidChangeVisibility(() => { if (view.visible) { refreshUi(); maybeRefreshUsage(); } });
    view.webview.options = { enableScripts: true };
    view.webview.onDidReceiveMessage((m) => {
      if (!m || typeof m.type !== 'string') return;
      const profile = m.name && profiles().find((p) => p.name === m.name);
      if (m.type === 'hyperclaude:ready') { log('Accounts & Usage panel is open.'); refreshUi(); maybeRefreshUsage(); }
      else if (m.type === 'hyperclaude:use') { if (profile) switchTo(profile).catch((e) => log(`Couldn't switch: ${e.message}`)); }
      else onCommonMessage(m, profile);
    });
    const script = (pageScript || fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8')).split('__HYPERCLAUDE_TOKEN__').join(token);
    view.webview.html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>html, body { margin: 0; padding: 0; background: transparent; }</style>
<script nonce="${nonce}">window.__HYPERCLAUDE_VIEW = true;</script><script nonce="${nonce}">${script}</script></head><body></body></html>`;
  }
}

function onMessageToChat(wv, m) {
  if (!chats.has(wv)) adoptOpenChat(wv);
  const c = chats.get(wv);
  if (c && c.adopting) {
    // Until the bar is added: learn the chat's channel and whether Claude is answering.
    const io = m && m.type === 'from-extension' && m.message && m.message.type === 'io_message' ? m.message : null;
    if (io && io.message) {
      c.channelId = c.channelId || io.channelId;
      if (io.message.type === 'result') { c.busy = false; c.lastAnswer = Date.now(); }
      else if (io.message.type === 'assistant' || io.message.type === 'stream_event') { c.busy = true; c.lastAnswer = Date.now(); }
    }
    return;
  }
  const inner = c && m && m.type === 'from-extension' ? m.message : null;
  if (!inner || inner.type !== 'io_message' || inner.channelId !== c.channelId || !inner.message) return;
  const mm = inner.message;
  if (typeof mm.session_id === 'string' && mm.session_id !== c.sessionId) c.sessionId = mm.session_id;
  if (L.isModelRefusal(mm) && c.carried && c.carried.to === c.login) { undoCarry(wv, c); return; }
  if (mm.type === 'result') { c.busy = false; if (!mm.is_error) c.carried = null; refreshUsageSoon(c.login); }
  if (c.ready && mm.session_id) { const f = c.ready; c.ready = null; f(); }
}

// "Use this login" in a chat's popover: new chats use the login, and this chat moves to it.
function useLoginInChat(profile, wv) { return oneAtATime(() => useLoginInChatNow(profile, wv)); }

async function useLoginInChatNow(profile, wv) {
  const c = chats.get(wv);
  let from = c && c.login && profiles().find((p) => p.name === c.login);
  if (c && !from && c.sessionId) from = profiles().find((p) => p.name !== profile.name && L.findSession(p, c.sessionId)); // login unknown: look for the conversation
  const moving = Boolean(c) && (!from || from.name !== profile.name);
  if (moving && c.busy) {
    const choice = await vscode.window.showWarningMessage(
      `Claude is still working in this chat. Switching to "${profile.name}" now stops it.`, { modal: true }, 'Switch now');
    if (choice !== 'Switch now') return;
  }
  if (panelProblem()) { await switchTo(profile, { quiet: true }); return; } // says why it can't
  const setupCarried = moving ? carrySetup(from, profile) : null;
  if (!(await switchTo(profile, { quiet: true }))) return;
  if (!moving || !alive(wv)) return;
  c.carried = setupCarried;
  let carried = false;
  if (from && c.sessionId) {
    try { carried = Boolean(copyAcross(from, profile, c.sessionId)); } catch (e) {
      c.carried = null;
      vscode.window.showErrorMessage(`Claude: couldn't copy this conversation to "${profile.name}": ${e.message}`);
      return;
    }
  }
  const started = relaunched(c);
  restartPage(wv);
  log(`Chat ${c.sessionId || '(new)'} moved from "${from ? from.name : '?'}" to "${profile.name}"${carried ? ' with its conversation' : ''}.`);
  await started;
}

// ---------- commands ----------

async function menu() {
  const list = profiles();
  const active = activeProfile(list);
  const items = list.map((p) => {
    const a = accounts.get(p.name);
    const e = L.exhaustedInfo(p);
    const pct = sessionPercent(p.name);
    return {
      label: `${p.name === active?.name ? '$(check)' : '$(account)'} ${p.name}`,
      description: [a ? (a.loggedIn ? a.email : 'not signed in') : '', pct != null ? `session ${pct}%` : ''].filter(Boolean).join(' · '),
      detail: e ? `$(warning) Limit hit: ${e.message}` : undefined,
      profile: p,
    };
  });
  items.push({ label: '', kind: vscode.QuickPickItemKind.Separator },
    { label: '$(add) Add a login…', action: 'hyperclaude.addLogin' },
    { label: '$(terminal) Start Claude in a terminal (switches by itself)', action: 'hyperclaude.startTerminal' },
    { label: '$(clear-all) Clear limit flags', action: 'hyperclaude.clearLimits' },
    { label: '$(edit) Edit profiles file', action: 'hyperclaude.editProfiles' },
    { label: '$(output) Show log', action: 'hyperclaude.showStatus' });
  const pick = await vscode.window.showQuickPick(items, { placeHolder: 'Choose the Claude login for new chats' });
  if (!pick) return;
  if (pick.profile) return switchTo(pick.profile);
  return vscode.commands.executeCommand(pick.action);
}

function startTerminal() {
  const active = activeProfile();
  const term = vscode.window.createTerminal({
    name: 'Claude (auto-switch)',
    shellPath: process.execPath, // VS Code's own Node runtime
    shellArgs: [path.join(ctx.extensionPath, 'src', 'cli.js'), 'run', ...(active ? ['-p', active.name] : [])],
    cwd: workspaceDirs()[0],
    env: { ELECTRON_RUN_AS_NODE: '1', HYPERCLAUDE_CLAUDE_BIN: claudeBin() },
  });
  term.show();
}

function signIn(profile) {
  const bin = claudeBin();
  // A .cmd (an npm install on Windows) runs through cmd.exe; /s keeps the quoted path intact.
  const viaCmd = process.platform === 'win32' && (/\.(cmd|bat)$/i.test(bin) || !path.isAbsolute(bin)); // a bare name needs the shell to find it
  const term = vscode.window.createTerminal({
    name: `Claude sign-in: ${profile.name}`,
    shellPath: viaCmd ? process.env.ComSpec || 'cmd.exe' : bin,
    shellArgs: viaCmd ? `/d /s /c ""${bin}" auth login"` : ['auth', 'login'],
    env: L.isDefaultDir(profile.configDir) ? {} : { CLAUDE_CONFIG_DIR: profile.configDir },
  });
  term.show();
  const done = vscode.window.onDidCloseTerminal((t) => {
    if (t === term) { done.dispose(); refreshAccounts().then(refreshUsage); }
  });
}

async function addLogin() {
  const name = await vscode.window.showInputBox({
    prompt: 'Name for the new login (for example "work2")',
    validateInput: (v) => (/^[\w-]+$/.test(v) ? (profiles().some((p) => p.name === v) ? 'That name is taken' : null) : 'Letters, numbers, - and _ only'),
  });
  if (!name) return;
  const dir = await vscode.window.showInputBox({
    prompt: 'Config folder for this login', value: `~/.claude_${name}`,
    validateInput: (v) => (!(/^~[\\/]/.test(v.trim()) || path.isAbsolute(v.trim())) ? 'Use a full path, or one starting with ~/'
      : profiles().some((p) => L.samePath(p.configDir, L.expand(v.trim()))) ? 'Another login already uses that folder' : null),
  });
  if (!dir) return;
  let list;
  try { list = fs.existsSync(L.profilesFile()) ? L.loadProfiles() : []; } catch (e) {
    // Saving now would replace the file with just the new login and lose the others.
    vscode.window.showErrorMessage(`HyperClaude can't read its logins file, so nothing was added: ${e.message}`, 'Open the file')
      .then((c) => c && vscode.commands.executeCommand('hyperclaude.editProfiles'));
    return;
  }
  const profile = { name, configDir: L.expand(dir.trim()) };
  list.push(profile);
  L.saveProfiles(list);
  fs.mkdirSync(profile.configDir, { recursive: true });
  vscode.window.showInformationMessage(`Sign in to the "${name}" account in the terminal.`);
  signIn(profile);
}

// Takes a login off HyperClaude's list. Its Claude Code folder, sign-in and chats are not touched.
async function removeLogin(profile) {
  const list = profiles();
  if (list.length <= 1) { vscode.window.showWarningMessage('HyperClaude needs at least one login, so this one stays.'); return; }
  const choice = await vscode.window.showWarningMessage(`Remove "${profile.name}" from HyperClaude?`,
    { modal: true, detail: `Its Claude Code folder (${profile.configDir.replace(L.HOME, '~')}), sign-in and chats are kept. You can add it again later.` }, 'Remove');
  if (choice !== 'Remove') return;
  const rest = list.filter((p) => p.name !== profile.name);
  if (L.getActiveName() === profile.name && !(await switchTo(rest[0], { quiet: true }))) return; // new chats need a login that stays
  L.saveProfiles(rest);
  L.updateState((st) => { delete st.exhausted[profile.name]; if (st.cantUse) delete st.cantUse[profile.name]; if (st.ownSetup) delete st.ownSetup[profile.name]; });
  accounts.delete(profile.name);
  usage.delete(profile.name);
  log(`Removed "${profile.name}" from HyperClaude.`);
  refreshUi();
}

function showLog() {
  out.show(true);
  out.appendLine(`Profiles file: ${L.profilesFile()}`);
  out.appendLine(`Claude Code panel config folder (new chats): ${panelConfigDir()}`);
  out.appendLine(`Chat bar: ${hooks ? 'hooked' : 'off'}; open chats: ${[...chats].filter(([wv]) => alive(wv)).map(([, c]) => `${c.login || '?'}${c.mounted ? '' : ' (no bar)'}`).join(', ') || 'none'}`);
  for (const l of viewState().logins) {
    out.appendLine(`  ${l.name}: ${l.loggedIn ? l.email : 'not signed in'} · ${l.meters ? l.meters.map((m) => `${m.label} ${m.percent}%`).join(', ') || 'no meters' : 'usage not loaded'}${l.limit ? ` · limit hit: ${l.limit}` : ''}`);
  }
}

// ---------- activation ----------

function activate(context) {
  ctx = context;
  activatedAt = Date.now();
  out = vscode.window.createOutputChannel('HyperClaude');
  // First thing: Claude Code may build its chat page at any moment, and the bar has to be hooked in before that.
  const barHooked = installChatBar();
  try { L.ensureProfilesFile(); } catch (e) { log(`Couldn't create the profiles file: ${e.message}`); }

  // First run: treat whichever login the panel already uses as active, without changing settings.
  const list = profiles();
  if (!L.getActiveName() || !list.some((p) => p.name === L.getActiveName())) {
    const current = list.find((p) => L.samePath(p.configDir, panelConfigDir())) || list[0];
    if (current) L.setActiveName(current.name);
  }

  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.command = 'hyperclaude.menu';
  if (!pageScript) { try { pageScript = fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8'); } catch (e) { log(`Couldn't read the page script: ${e.message}`); } }
  context.subscriptions.push(statusItem, out,
    vscode.window.registerWebviewViewProvider('hyperclaude.accounts', new AccountsPanel(), { webviewOptions: { retainContextWhenHidden: false } }),
    vscode.workspace.onDidChangeConfiguration((e) => (e.affectsConfiguration('hyperclaude') || e.affectsConfiguration('claudeCode.environmentVariables')) && refreshUi()),
    vscode.commands.registerCommand('hyperclaude.menu', menu),
    vscode.commands.registerCommand('hyperclaude.refreshUsage', () => refreshAccounts().then(() => refreshUsage())),
    vscode.commands.registerCommand('hyperclaude.startTerminal', startTerminal),
    vscode.commands.registerCommand('hyperclaude.addLogin', addLogin),
    vscode.commands.registerCommand('hyperclaude.showStatus', showLog),
    vscode.commands.registerCommand('hyperclaude.clearLimits', () => { L.clearExhausted(); recentLimits.clear(); refreshUi(); }),
    vscode.commands.registerCommand('hyperclaude.editProfiles', async () =>
      vscode.window.showTextDocument(await vscode.workspace.openTextDocument(L.ensureProfilesFile()))));

  startBreakClock();
  breakWasDue = breakDue();
  const breakTimer = setInterval(checkBreak, 20000);
  context.subscriptions.push({ dispose: () => clearInterval(breakTimer) });
  const watchTimer = setInterval(() => {
    try { scanForLimits(); } catch (e) { log(`Watch error: ${e.message}`); }
  }, 2000);
  const usageTimer = setInterval(() => {
    if (barShowing() || panelShowing()) maybeRefreshUsage();
    else refreshUi();
  }, 60000);
  context.subscriptions.push({ dispose: () => { clearInterval(watchTimer); clearInterval(usageTimer); } });

  refreshUi();
  refreshAccounts().then(() => refreshUsage());
  refreshStars().catch(() => {});
  const starsTimer = setInterval(() => refreshStars().catch(() => {}), 60 * 60 * 1000);
  context.subscriptions.push({ dispose: () => clearInterval(starsTimer) });
  log(`Ready. Profiles: ${list.map((p) => p.name).join(', ')}. Active: ${L.getActiveName()}. Chat bar: ${barHooked ? 'on' : 'off'}.`);
}

// Leaves the webview hooks in place but switched off, so a later activation can reuse them.
function deactivate() {
  if (hooks) { hooks.onHtml = null; hooks.onPost = null; }
  for (const c of chats.values()) { clearTimeout(c.adoptTimer); clearTimeout(c.feedTimer); c.afterRelaunch = null; c.ready = null; if (c.onLaunch) c.onLaunch(); }
  chats.clear();
  hooks = null;
}

module.exports = { activate, deactivate, _test: { continueOn, onLimit, scanForLimits, viewState, onChatHtml, onMessageFromChat, onMessageToChat, useLoginInChat, carrySetup, chats, panelProblem, AccountsPanel, panels, takeBreak, breakDue, removeLogin, FEEDS, setHooks: (h) => { hooks = h; pageScript = h && h.pageScript || pageScript; } } };
