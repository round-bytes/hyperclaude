// Runs the extension against a fake `vscode` module and fake config folders in a temp HOME.
// Simulates a Claude Code panel session hitting a limit and checks the extension:
//   - marks the profile as at its limit
//   - copies the conversation (new ID, content kept) into the next profile
//   - points claudeCode.environmentVariables at the next profile, keeping other entries
//   - opens the copy in the Claude Code panel with a "continue" prompt
// Then the chat bar: adding the page script, following a chat's login, switching a chat in place.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperclaude-test-'));
process.env.HOME = home;
process.env.USERPROFILE = home; // Windows takes the home folder from here
process.env.PATH = path.join(home, 'bin'); // no real `claude` here: account/usage lookups fail fast and harmlessly
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.HYPERCLAUDE_PROFILES;
const workspace = path.join(home, 'proj');
fs.mkdirSync(workspace);
for (const d of ['.claude', '.claude_work']) fs.mkdirSync(path.join(home, d, 'projects'), { recursive: true });

// ---- fake vscode ----
const settings = { 'claudeCode.environmentVariables': [{ name: 'KEEP_ME', value: '1' }], 'hyperclaude.autoSwitch': 'auto', 'hyperclaude.controlClaudePanel': true, 'hyperclaude.statusBar': 'auto' };
const workspaceEnv = { value: undefined }; // a workspace-level claudeCode.environmentVariables, when set
const executed = [];
const messages = [];
const globalState = new Map();
const vscode = {
  workspace: {
    workspaceFolders: [{ uri: { fsPath: workspace } }],
    getConfiguration: (section) => ({
      get: (k) => (section === 'claudeCode' && k === 'environmentVariables' && workspaceEnv.value !== undefined ? workspaceEnv.value : settings[`${section}.${k}`]),
      update: async (k, v) => { settings[`${section}.${k}`] = v; },
      inspect: (k) => (section === 'claudeCode' && k === 'environmentVariables' ? { globalValue: settings['claudeCode.environmentVariables'], workspaceValue: workspaceEnv.value } : {}),
    }),
    openTextDocument: async () => ({}),
    onDidChangeConfiguration: () => ({ dispose() {} }),
  },
  window: {
    createOutputChannel: () => ({ appendLine: () => {}, show: () => {}, dispose: () => {} }),
    createStatusBarItem: () => ({ show: () => {}, hide: () => {}, dispose: () => {} }),
    showInformationMessage: async (m) => { messages.push(m); },
    showWarningMessage: async (m) => { messages.push(m); },
    showErrorMessage: async (m) => { messages.push(`ERROR ${m}`); },
    registerWebviewViewProvider: () => ({ dispose() {} }),
    onDidCloseTerminal: () => ({ dispose() {} }),
  },
  commands: {
    registerCommand: () => ({ dispose() {} }),
    executeCommand: async (...args) => { if (args[0] !== 'setContext') executed.push(args); },
  },
  env: { openExternal: async (u) => { executed.push(['openExternal', String(u)]); } },
  Uri: { parse: (u) => u },
  extensions: { getExtension: (id) => (id === 'anthropic.claude-code' ? { extensionPath: '/nonexistent' } : undefined) },
  StatusBarAlignment: { Right: 2 }, ConfigurationTarget: { Global: 1 },
  ThemeColor: class {}, MarkdownString: class { appendMarkdown() {} },
  QuickPickItemKind: { Separator: -1 },
};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) { return req === 'vscode' ? 'vscode' : origResolve.call(this, req, ...rest); };
require.cache.vscode = { id: 'vscode', filename: 'vscode', loaded: true, exports: vscode };

const L = require('../src/lib.cjs');
fs.mkdirSync(path.dirname(L.profilesFile()), { recursive: true });
fs.writeFileSync(L.profilesFile(), JSON.stringify({ profiles: [
  { name: 'personal', configDir: '~/.claude' }, { name: 'work', configDir: '~/.claude_work' },
] }));

// Paths and the Claude CLI on every OS.
assert.strictEqual(L.HOME, home);
assert.strictEqual(L.expand('~/.claude_work'), path.join(home, '.claude_work'));
assert.strictEqual(L.expand('~\\.claude_work'), process.platform === 'win32' ? path.join(home, '.claude_work') : path.resolve('~\\.claude_work'));
assert.ok(L.isDefaultDir('~/.claude') && !L.isDefaultDir('~/.claude_work'));
assert.strictEqual(L.samePath(path.join(home, 'A'), path.join(home, 'a')), process.platform === 'win32', 'case only matters off Windows');
if (!['/opt/homebrew/bin/claude', '/usr/local/bin/claude'].some((f) => fs.existsSync(f))) assert.strictEqual(L.findClaude(), 'claude', 'falls back to PATH when no install is found');
{
  const extDir = path.join(home, 'official');
  const exe = path.join(extDir, process.platform === 'win32' ? 'claude.exe' : 'claude');
  fs.mkdirSync(extDir);
  fs.writeFileSync(exe, '');
  assert.strictEqual(L.findClaude([extDir]), exe, "uses the Claude Code extension's own copy");
  fs.rmSync(extDir, { recursive: true });
}
assert.deepStrictEqual(L.claudeCommand('/x/claude', ['auth', 'status']), ['/x/claude', ['auth', 'status'], {}]);
if (process.platform === 'win32') {
  assert.deepStrictEqual(L.claudeCommand('C:\\Program Files\\npm\\claude.cmd', ['-p', 'say "hi"']),
    ['"C:\\Program Files\\npm\\claude.cmd"', ['"-p"', '"say ""hi"""'], { shell: true }], 'a .cmd runs through the shell, quoted');
}

// /usage parsing, on the exact text Claude Code 2.1.331 printed for a Max plan and for an Enterprise plan.
const max = L.parseUsage('You are currently using your subscription to power your Claude Code usage\n\n' +
  'Current session: 21% used · resets Dec 8 at 8pm (UTC)\n' +
  'Current week (all models): 16% used · resets Dec 15 at 10am (UTC)\n' +
  'Current week (Fable): 28% used · resets Dec 15 at 9:59am (UTC)\n\n' +
  "What's contributing to your usage?\nApproximate · sessions on this machine only · shares overlap\n\n" +
  'Last 24h · 2 requests · 2 sessions\n  100%  Start fresh when you switch tasks · run /clear\n');
assert.deepStrictEqual(max.meters, [
  { label: 'Session', percent: 21, resets: 'Dec 8 at 8pm (UTC)' },
  { label: 'Week (all models)', percent: 16, resets: 'Dec 15 at 10am (UTC)' },
  { label: 'Week (Fable)', percent: 28, resets: 'Dec 15 at 9:59am (UTC)' },
]);
const ent = L.parseUsage("You are currently using your subscription to power your Claude Code usage\n\nWhat's contributing to your usage?\n" +
  'Last 24h · 74 requests · 6 sessions\n  30%  See what fills your context · run /context\n');
assert.deepStrictEqual(ent.meters, [], 'tips after "contributing" are not limits');

// No network in tests: GitHub's API is answered here.
const fetched = [];
global.fetch = async (url) => { fetched.push(String(url)); return { ok: true, status: 200, json: async () => ({ stargazers_count: 1234 }) }; };

// Usage as the Claude process reports it (shapes captured from Claude Code 2.1.337): a Max plan, and an
// Enterprise seat that runs on monthly usage credits alone.
const maxUsage = L.usageFromControl({ subscription_type: 'max', rate_limits: {
  limits: [
    { kind: 'session', group: 'session', percent: 92, resets_at: '2026-12-08T12:00:00.587742+00:00', percent_precise: 91.4 },
    { kind: 'weekly_all', group: 'weekly', percent: 25, resets_at: '2026-12-15T02:00:00.587764+00:00' },
    { kind: 'weekly_scoped', group: 'weekly', percent: 38, resets_at: '2026-12-15T02:00:00.587936+00:00', scope: { model: { display_name: 'Fable', id: null }, surface: null } },
  ],
  extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null, currency: null, decimal_places: null, spend_limit_reached: false },
} });
assert.deepStrictEqual(maxUsage.meters.map((m) => [m.kind, m.label, m.percent]), [['session', 'Session', 92], ['weekly_all', 'Week (all models)', 25], ['weekly_scoped', 'Week (Fable)', 38]]);
assert.ok(maxUsage.meters[0].resets && !maxUsage.blocked);
const creditUsage = L.usageFromControl({ subscription_type: 'enterprise', rate_limits: { five_hour: null, seven_day: null, limits: [],
  extra_usage: { is_enabled: true, monthly_limit: 5000, used_credits: 1458, utilization: 29.160000000000004, currency: 'USD', decimal_places: 2, spend_limit_reached: false } } });
assert.deepStrictEqual(creditUsage.meters, [{ kind: 'credits', label: 'Usage credits (monthly)', percent: 29, resets: null, note: '$14.58 / $50.00 spent' }], 'monthly credits become a meter');
assert.strictEqual(creditUsage.blocked, false);
const spent = L.usageFromControl({ rate_limits: { limits: [], extra_usage: { is_enabled: true, monthly_limit: 5000, used_credits: 5000, utilization: 100, currency: 'USD', decimal_places: 2 } } });
assert.strictEqual(spent.blocked, true, 'a login on credits alone is out of room when they are spent');
const overflow = L.usageFromControl({ rate_limits: { limits: [{ kind: 'session', percent: 40 }], extra_usage: { is_enabled: true, monthly_limit: 2000, used_credits: 2000, utilization: 100, currency: 'USD', decimal_places: 2 } } });
assert.strictEqual(overflow.blocked, false, 'spent overflow credits do not block a plan that still has room');

// A 429 without limit wording is a short throttle (Claude Code retries it), not a usage limit.
const err = (text, extra) => ({ type: 'assistant', isApiErrorMessage: true, error: 'rate_limit', apiErrorStatus: 429, message: { content: [{ type: 'text', text }] }, ...extra });
assert.strictEqual(L.isLimitEntry(err('API Error: Rate limited, please slow down')), false, 'a throttle is not a limit');
assert.strictEqual(L.isLimitEntry(err("You've hit your 5-hour limit · resets 3pm")), true);
assert.strictEqual(L.isLimitEntry(err('Claude usage limit reached')), true);
assert.strictEqual(L.isLimitEntry({ type: 'assistant', isApiErrorMessage: true, error: 'billing_error', message: { content: 'Credit balance is too low' } }), true);
{
  const f = path.join(home, 'tail.jsonl');
  fs.writeFileSync(f, JSON.stringify(err("You've hit your 5-hour limit", { timestamp: '2020-01-01T00:00:00Z' })) + '\n');
  assert.deepStrictEqual(new L.ConversationTail(f, true, Date.now() - 1000).read(), [], 'an old limit inside a new file is ignored');
  fs.appendFileSync(f, JSON.stringify(err("You've hit your 5-hour limit", { timestamp: new Date().toISOString() })) + '\n');
  fs.appendFileSync(f, '{"type":"assistant","half-writ');
  const t = new L.ConversationTail(f, true, Date.now() - 1000);
  assert.strictEqual(t.read().length, 1, 'a new limit counts; a half-written line is skipped');
}

const ext = require('../extension/extension.js');
const subscriptions = [];
ext.activate({ subscriptions, globalState: { get: (k, d) => (globalState.has(k) ? globalState.get(k) : d), update: async (k, v) => globalState.set(k, v) }, extensionPath: path.join(__dirname, '..') });
assert.strictEqual(L.getActiveName(), 'personal', 'first run picks the login the panel already uses');

// A panel conversation on "personal" that then hits a limit.
const sid = '11111111-2222-4333-8444-555555555555';
const convDir = path.join(home, '.claude', 'projects', L.projectKey(workspace));
fs.mkdirSync(convDir, { recursive: true });
const convFile = path.join(convDir, `${sid}.jsonl`);
const line = (o) => `${JSON.stringify(o)}\n`;
fs.writeFileSync(convFile, line({ type: 'user', sessionId: sid, message: { role: 'user', content: 'Remember PINEAPPLE-42' } }));

(async () => {
  ext._test.scanForLimits(); // picks up the new file, no limit yet
  assert.strictEqual(executed.length, 0);
  fs.appendFileSync(convFile, line({ type: 'assistant', sessionId: sid, isApiErrorMessage: true, error: 'rate_limit', apiErrorStatus: 429,
    message: { role: 'assistant', content: [{ type: 'text', text: "You've hit your 5-hour limit · resets 3pm" }] } }));
  ext._test.scanForLimits();
  await new Promise((r) => setTimeout(r, 200));

  assert.ok(L.exhaustedInfo({ name: 'personal' }), 'personal marked as at its limit');
  assert.strictEqual(L.getActiveName(), 'work', 'active login switched to work');
  const env = settings['claudeCode.environmentVariables'];
  assert.deepStrictEqual(env.find((e) => e.name === 'KEEP_ME'), { name: 'KEEP_ME', value: '1' }, 'other panel variables kept');
  assert.strictEqual(env.find((e) => e.name === 'CLAUDE_CONFIG_DIR').value, path.join(home, '.claude_work'), 'panel points at work');

  assert.strictEqual(executed.length, 1, 'opened one panel session');
  const [cmd, newId, prompt] = executed[0];
  assert.strictEqual(cmd, 'claude-vscode.editor.open');
  assert.notStrictEqual(newId, sid);
  assert.match(prompt, /Continue where you left off/);
  const copy = path.join(home, '.claude_work', 'projects', L.projectKey(workspace), `${newId}.jsonl`);
  const text = fs.readFileSync(copy, 'utf8');
  assert.match(text, /PINEAPPLE-42/, 'conversation content copied');
  assert.ok(!text.includes(sid), 'old ID replaced in the copy');

  // Scanning again must not trigger another switch (old error is inside the copy too).
  ext._test.scanForLimits();
  await new Promise((r) => setTimeout(r, 100));
  assert.strictEqual(executed.length, 1, 'no repeat switch');

  // Switching back to the default login removes CLAUDE_CONFIG_DIR (explicit ~/.claude breaks its login).
  L.clearExhausted();
  fs.appendFileSync(copy, line({ type: 'assistant', sessionId: newId, isApiErrorMessage: true, error: 'rate_limit', apiErrorStatus: 429,
    message: { role: 'assistant', content: [{ type: 'text', text: "You've hit your 5-hour limit (work)" }] } }));
  ext._test.scanForLimits();
  await new Promise((r) => setTimeout(r, 200));
  assert.strictEqual(L.getActiveName(), 'personal');
  assert.ok(!settings['claudeCode.environmentVariables'].some((e) => e.name === 'CLAUDE_CONFIG_DIR'), 'CLAUDE_CONFIG_DIR removed for the default login');
  assert.strictEqual(executed.length, 2);

  // View state lists every login, marks the active one and carries the limit message.
  const vs = ext._test.viewState();
  assert.strictEqual(vs.active, 'personal');
  assert.deepStrictEqual(vs.logins.map((x) => x.name), ['personal', 'work']);
  assert.ok(vs.logins.find((x) => x.name === 'work').limit, 'work shows its limit');

  // ---- the bar in the Claude Code chat ----
  const T = ext._test;
  const pages = new Map();
  T.setHooks({ pageScript: '/*hyperclaude page*/const TOKEN="__HYPERCLAUDE_TOKEN__";', getHtml: (wv) => { if (!pages.has(wv)) throw new Error('disposed'); return pages.get(wv); }, setHtml: (wv, v) => pages.set(wv, v) });
  const fakeWebview = () => ({ posted: [], listeners: [], postMessage(m) { this.posted.push(m); return Promise.resolve(true); }, onDidReceiveMessage(f) { this.listeners.push(f); } });
  const chatPage = '<!DOCTYPE html><html><head><title>Claude Code</title><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'nonce-N1\';">' +
    '</head><body><script nonce="N1" id="claude-panel-script" src="x/webview/index.js"></script></body></html>';
  const wv = fakeWebview();
  const injected = T.onChatHtml(wv, chatPage);
  const tokenIn = /const TOKEN="([^"]+)"/.exec(injected);
  assert.ok(injected.includes('<script nonce="N1" id="hyperclaude-page">/*hyperclaude page*/const TOKEN="') && tokenIn && tokenIn[1] !== '__HYPERCLAUDE_TOKEN__', 'page script added with the page\'s own nonce and a token');
  assert.strictEqual(T.onChatHtml(wv, injected), injected, 'never added twice');
  const other = fakeWebview();
  const otherPage = '<html><head><meta http-equiv="Content-Security-Policy" content="script-src \'nonce-Z\';"></head><body>another extension</body></html>';
  assert.strictEqual(T.onChatHtml(other, otherPage), otherPage, 'other webviews are left alone');
  assert.ok(T.chats.has(wv) && !T.chats.has(other));
  pages.set(wv, injected);

  // The chat starts on the login the settings point at; its conversation ID comes from Claude's messages.
  // The page adds its token to HyperClaude's own messages; Claude Code's messages don't have one.
  const fromChat = (m) => wv.listeners[0](String(m.type).startsWith('hyperclaude:') ? { ...m, token: T.chats.get(wv).token } : m);
  const toChat = (channelId, message) => T.onMessageToChat(wv, { type: 'from-extension', message: { type: 'io_message', channelId, message } });
  const sid2 = '99999999-2222-4333-8444-555555555555';
  fromChat({ type: 'launch_claude', channelId: 'c1', cwd: workspace });
  toChat('c1', { type: 'system', subtype: 'hook_started', session_id: sid2 });
  const chat = T.chats.get(wv);
  assert.deepStrictEqual([chat.login, chat.sessionId], ['personal', sid2]);
  const lastState = () => wv.posted.filter((m) => m.type === 'hyperclaude:state').pop().state;
  assert.strictEqual(lastState().chat, 'personal', 'the bar shows this chat\'s login');
  assert.ok(wv.posted.filter((m) => String(m.type).startsWith('hyperclaude:')).every((m) => m.token === tokenIn[1]), 'every message to the page carries its token');
  fs.writeFileSync(path.join(convDir, `${sid2}.jsonl`), line({ type: 'user', sessionId: sid2, message: { role: 'user', content: 'Remember MANGO-7' } }));

  // "Use this login" moves the chat in place: settings, conversation copy (same ID), page restart.
  const work = L.loadProfiles().find((p) => p.name === 'work');
  await T.useLoginInChat(work, wv);
  assert.strictEqual(L.getActiveName(), 'work');
  assert.strictEqual(settings['claudeCode.environmentVariables'].find((e) => e.name === 'CLAUDE_CONFIG_DIR').value, path.join(home, '.claude_work'));
  const workCopy = path.join(home, '.claude_work', 'projects', L.projectKey(workspace), `${sid2}.jsonl`);
  assert.match(fs.readFileSync(workCopy, 'utf8'), /MANGO-7/, 'conversation copied to work under the same ID');
  assert.match(pages.get(wv), /<!--hc1-->$/, 'the chat page was restarted');
  assert.strictEqual(executed.length, 2, 'no new tab was opened');
  fromChat({ type: 'launch_claude', channelId: 'c2', resume: sid2, cwd: workspace });
  assert.strictEqual(chat.login, 'work', 'after the restart the chat runs on work');
  assert.strictEqual(lastState().chat, 'work');

  // While Claude is answering, switching asks first; declining changes nothing.
  fromChat({ type: 'io_message', channelId: 'c2', message: { type: 'control_response' } });
  assert.strictEqual(chat.busy, false, 'only a message from the person counts as Claude working');
  fromChat({ type: 'io_message', channelId: 'c2', message: { type: 'user', message: { role: 'user', content: 'hi' } } });
  const personal = L.loadProfiles().find((p) => p.name === 'personal');
  await T.useLoginInChat(personal, wv);
  assert.strictEqual(L.getActiveName(), 'work', 'busy chat: not switched without a yes');
  toChat('c2', { type: 'result', session_id: sid2 });

  // A limit in a conversation that is open in a chat: the same chat carries on with the next login.
  L.clearExhausted();
  fs.appendFileSync(workCopy, line({ type: 'assistant', sessionId: sid2, isApiErrorMessage: true, error: 'rate_limit', apiErrorStatus: 429,
    message: { role: 'assistant', content: [{ type: 'text', text: "You've hit your 5-hour limit (work again)" }] } }));
  T.scanForLimits();
  await new Promise((r) => setTimeout(r, 200));
  assert.strictEqual(L.getActiveName(), 'personal');
  assert.strictEqual(executed.length, 2, 'still no new tab');
  assert.match(pages.get(wv), /<!--hc2-->$/, 'restarted again');
  assert.match(fs.readFileSync(path.join(convDir, `${sid2}.jsonl`), 'utf8'), /hit your 5-hour limit \(work again\)/, 'the newer conversation was copied back');
  fromChat({ type: 'launch_claude', channelId: 'c3', resume: sid2, cwd: workspace });
  toChat('c3', { type: 'system', subtype: 'hook_started', session_id: sid2 });
  await new Promise((r) => setTimeout(r, 1700));
  const sent = wv.posted.filter((m) => m.type === 'hyperclaude:send');
  assert.strictEqual(sent.length, 1, 'the continue message is sent once, after the chat restarted');
  assert.match(sent[0].text, /Continue where you left off/);
  T.scanForLimits();
  await new Promise((r) => setTimeout(r, 100));
  assert.strictEqual(L.getActiveName(), 'personal', 'the copied-back limit line does not trigger another switch');

  // ---- keeping the model and effort when a chat moves ----
  const settingsOf = (dir) => JSON.parse(fs.readFileSync(path.join(home, dir, 'settings.json'), 'utf8'));
  L.clearExhausted();
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ model: 'opus[1m]', effortLevel: 'high', modelSettings: { 'claude-opus-5-5': { effortLevel: 'high' } },
    enabledPlugins: { 'secret-plugin': true }, permissions: { defaultMode: 'auto' } }));
  const workOwn = '{\n    "model": "opus",\n    "hooks": { "Stop": [] }\n}\n'.replace('{ "Stop": [] }', '{\n        "Stop": []\n    }');
  fs.writeFileSync(path.join(home, '.claude_work', 'settings.json'), workOwn);
  assert.strictEqual(lastState().keepSetup, true, 'on by default');
  assert.strictEqual(chat.login, 'personal');
  await T.useLoginInChat(work, wv);
  fromChat({ type: 'launch_claude', channelId: 'c4', resume: sid2, cwd: workspace });
  assert.deepStrictEqual(settingsOf('.claude_work'), { model: 'opus[1m]', hooks: { Stop: [] }, effortLevel: 'high', modelSettings: { 'claude-opus-5-5': { effortLevel: 'high' } } },
    'model and effort carried; the login\'s other settings kept; plugins and permissions not copied');

  // The login turns out not to have that model: it gets its own back, and the chat restarts.
  const restartsBefore = pages.get(wv);
  toChat('c4', { type: 'assistant', error: 'model_not_found', session_id: sid2, message: { content: [{ type: 'text', text: "There's an issue with the selected model" }] } });
  assert.strictEqual(fs.readFileSync(path.join(home, '.claude_work', 'settings.json'), 'utf8'), workOwn, 'work has its own settings back, byte for byte');
  assert.notStrictEqual(pages.get(wv), restartsBefore, 'chat restarted on the login\'s own model');
  assert.deepStrictEqual(L.loadState().cantUse.work, ['opus[1m]']);
  fromChat({ type: 'launch_claude', channelId: 'c5', resume: sid2, cwd: workspace });

  // Going back: work's own model must not overwrite personal's, and a later move doesn't retry the refused model.
  await T.useLoginInChat(personal, wv);
  fromChat({ type: 'launch_claude', channelId: 'c6', resume: sid2, cwd: workspace });
  assert.strictEqual(settingsOf('.claude').model, 'opus[1m]', 'personal keeps its model');
  await T.useLoginInChat(work, wv);
  fromChat({ type: 'launch_claude', channelId: 'c7', resume: sid2, cwd: workspace });
  assert.strictEqual(settingsOf('.claude_work').model, 'opus', 'the refused model is not tried again');

  // A model work can use is carried again; with the switch off nothing is written.
  await T.useLoginInChat(personal, wv);
  fromChat({ type: 'launch_claude', channelId: 'c8', resume: sid2, cwd: workspace });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ model: 'sonnet', effortLevel: 'low' }));
  await T.useLoginInChat(work, wv);
  fromChat({ type: 'launch_claude', channelId: 'c9', resume: sid2, cwd: workspace });
  assert.deepStrictEqual([settingsOf('.claude_work').model, settingsOf('.claude_work').effortLevel], ['sonnet', 'low']);
  toChat('c9', { type: 'result', session_id: sid2 });
  fromChat({ type: 'hyperclaude:keep', on: false });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(settings['hyperclaude.keepSetup'], false);
  fs.writeFileSync(path.join(home, '.claude_work', 'settings.json'), JSON.stringify({ model: 'haiku' }));
  await T.useLoginInChat(personal, wv);
  fromChat({ type: 'launch_claude', channelId: 'c10', resume: sid2, cwd: workspace });
  assert.strictEqual(settingsOf('.claude').model, 'sonnet', 'switch off: nothing carried');
  // A settings file that isn't plain JSON is left alone.
  fromChat({ type: 'hyperclaude:keep', on: true });
  await new Promise((r) => setTimeout(r, 20));
  fs.writeFileSync(path.join(home, '.claude_work', 'settings.json'), '{ // my notes\n "model": "haiku" }');
  await T.useLoginInChat(work, wv);
  fromChat({ type: 'launch_claude', channelId: 'c11', resume: sid2, cwd: workspace });
  assert.match(fs.readFileSync(path.join(home, '.claude_work', 'settings.json'), 'utf8'), /my notes/, 'unreadable settings are not rewritten');
  await T.useLoginInChat(personal, wv);
  fromChat({ type: 'launch_claude', channelId: 'c12', resume: sid2, cwd: workspace });
  assert.strictEqual(chat.login, 'personal');

  // A workspace value of claudeCode.environmentVariables overrides HyperClaude's: nothing moves, and it says so.
  workspaceEnv.value = [{ name: 'FROM_WORKSPACE', value: '1' }];
  assert.match(T.panelProblem(), /workspace/);
  const pageBeforeBlocked = pages.get(wv);
  const msgsBefore = messages.length;
  await T.useLoginInChat(work, wv);
  assert.strictEqual(chat.login, 'personal');
  assert.strictEqual(L.getActiveName(), 'personal', 'not switched');
  assert.strictEqual(pages.get(wv), pageBeforeBlocked, 'the chat is not restarted');
  assert.match(messages.slice(msgsBefore).join(' '), /can't move Claude Code to "work".*workspace/, 'the person is told why');
  workspaceEnv.value = undefined;

  // A login's API key is not written into VS Code settings.
  fs.writeFileSync(L.profilesFile(), JSON.stringify({ profiles: [
    { name: 'personal', configDir: '~/.claude' }, { name: 'work', configDir: '~/.claude_work', env: { ANTHROPIC_API_KEY: 'not-a-real-key', FOO: 'bar' } },
  ] }));
  await T.useLoginInChat(L.loadProfiles().find((p) => p.name === 'work'), wv);
  fromChat({ type: 'launch_claude', channelId: 'c13', resume: sid2, cwd: workspace });
  const envNow = settings['claudeCode.environmentVariables'];
  assert.ok(!JSON.stringify(envNow).includes('not-a-real-key'), 'the key stays out of VS Code settings');
  assert.ok(envNow.some((e) => e.name === 'FOO' && e.value === 'bar') && envNow.some((e) => e.name === 'KEEP_ME'), 'other variables are written; the person\'s own are kept');
  await T.useLoginInChat(personal, wv);
  fromChat({ type: 'launch_claude', channelId: 'c14', resume: sid2, cwd: workspace });
  assert.ok(!settings['claudeCode.environmentVariables'].some((e) => e.name === 'FOO'), 'and removed again when switching away');
  fs.writeFileSync(L.profilesFile(), JSON.stringify({ profiles: [{ name: 'personal', configDir: '~/.claude' }, { name: 'work', configDir: '~/.claude_work' }] }));

  // A limit in a conversation no chat has open (say `claude` in a terminal) is noted but not acted on.
  L.clearExhausted();
  const cliSid = '77777777-2222-4333-8444-555555555555';
  const cliFile = path.join(convDir, `${cliSid}.jsonl`);
  fs.writeFileSync(cliFile, line({ type: 'user', sessionId: cliSid, message: { role: 'user', content: 'hello from a terminal' } }));
  T.scanForLimits();
  fs.appendFileSync(cliFile, line(err("You've hit your 5-hour limit (terminal)", { sessionId: cliSid, timestamp: new Date().toISOString() })));
  const pageBeforeCli = pages.get(wv);
  const execBeforeCli = executed.length;
  T.scanForLimits();
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(L.exhaustedInfo({ name: 'personal' }), 'the limit is noted');
  assert.strictEqual(L.getActiveName(), 'personal', 'but nothing switches');
  assert.strictEqual(pages.get(wv), pageBeforeCli);
  assert.strictEqual(executed.length, execBeforeCli, 'and no tab opens');
  L.clearExhausted();

  // A chat that was open before HyperClaude started gets the bar once it's idle.
  const early = fakeWebview();
  pages.set(early, chatPage);
  T.onMessageToChat(early, { type: 'from-extension', message: { type: 'io_message', channelId: 'e1', message: { type: 'stream_event', session_id: sid2 } } });
  assert.ok(T.chats.get(early).adopting, 'noticed when Claude Code sends it a message');
  for (let i = 0; i < 6; i++) { // Claude Code's other traffic to the page doesn't delay it
    T.onMessageToChat(early, { type: 'from-extension', message: { type: 'request', request: { type: 'visibility_changed' } } });
    await new Promise((r) => setTimeout(r, 400));
  }
  assert.ok(!pages.get(early).includes('hyperclaude-page'), 'not reloaded while Claude is answering');
  T.onMessageToChat(early, { type: 'from-extension', message: { type: 'io_message', channelId: 'e1', message: { type: 'result', session_id: sid2 } } });
  await new Promise((r) => setTimeout(r, 3200));
  assert.ok(pages.get(early).includes('id="hyperclaude-page"') && /<!--hc\d+-->$/.test(pages.get(early)), 'reloaded with the bar once idle');
  assert.ok(!T.chats.get(early).adopting);
  pages.delete(early);

  // A login whose logins file can't be read is never overwritten by "Add a login".
  // (Covered at the library level: loadProfiles throws instead of returning an empty list.)
  const good = fs.readFileSync(L.profilesFile(), 'utf8');
  fs.writeFileSync(L.profilesFile(), '{ broken');
  assert.throws(() => L.loadProfiles());
  fs.writeFileSync(L.profilesFile(), good);

  // The auto-continue switch and the GitHub link in the bar.
  assert.strictEqual(lastState().autoContinue, true, 'auto-continue is on by default');
  assert.deepStrictEqual(lastState().repo, { url: 'https://github.com/round-bytes/hyperclaude', stars: 1234 }, 'GitHub link carries the star count');
  assert.deepStrictEqual(fetched, ['https://api.github.com/repos/round-bytes/hyperclaude'], 'GitHub is asked once, then the count is kept');
  fromChat({ type: 'hyperclaude:auto', on: false });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(settings['hyperclaude.autoSwitch'], 'off');
  assert.strictEqual(lastState().autoContinue, false, 'the switch turns auto-continue off');
  L.clearExhausted(); // so there is a login to continue on
  const pageBeforeLimit = pages.get(wv);
  fs.appendFileSync(path.join(convDir, `${sid2}.jsonl`), line({ type: 'assistant', sessionId: sid2, isApiErrorMessage: true, error: 'rate_limit', apiErrorStatus: 429,
    message: { role: 'assistant', content: [{ type: 'text', text: "You've hit your 5-hour limit (auto-continue off)" }] } }));
  T.scanForLimits();
  await new Promise((r) => setTimeout(r, 200));
  assert.strictEqual(L.getActiveName(), 'personal', 'with auto-continue off, a limit does not move the chat');
  assert.strictEqual(pages.get(wv), pageBeforeLimit, 'and the chat page is not restarted');
  fromChat({ type: 'hyperclaude:auto', on: true });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(settings['hyperclaude.autoSwitch'], 'auto');
  fromChat({ type: 'hyperclaude:github' });
  assert.deepStrictEqual(executed[executed.length - 1], ['openExternal', 'https://github.com/round-bytes/hyperclaude']);

  // The break reminder: due after the interval, cleared by Done, off when switched off.
  assert.strictEqual(lastState().reminder.on, true, 'on by default');
  assert.strictEqual(lastState().reminder.minutes, 45, 'every 45 minutes by default');
  L.updateState((st) => { st.lastBreak = new Date(Date.now() - 46 * 60000).toISOString(); });
  assert.strictEqual(T.breakDue(), true, 'due after 45 minutes');
  fromChat({ type: 'hyperclaude:breakdone' });
  assert.strictEqual(T.breakDue(), false, 'Done clears it');
  assert.strictEqual(lastState().reminder.due, false);
  fromChat({ type: 'hyperclaude:breakevery', minutes: 30 });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(settings['hyperclaude.breakMinutes'], 30);
  fromChat({ type: 'hyperclaude:breakevery', minutes: 1 }); // only the offered choices
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(settings['hyperclaude.breakMinutes'], 30);
  fromChat({ type: 'hyperclaude:water', on: false });
  await new Promise((r) => setTimeout(r, 20));
  L.updateState((st) => { st.lastBreak = new Date(Date.now() - 999 * 60000).toISOString(); });
  assert.strictEqual(T.breakDue(), false, 'never due when switched off');
  assert.deepStrictEqual(lastState().feeds, { on: false, sites: ['youtube'] }, 'feeds are off by default');
  fromChat({ type: 'hyperclaude:feeds', on: true, sites: ['instagram', 'tiktok', 'https://evil.example'] }); // only the known sites
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(settings['hyperclaude.whileWaiting'], true);
  assert.deepStrictEqual(lastState().feeds, { on: true, sites: ['tiktok', 'instagram'] }, 'chosen feeds, in a fixed order');
  fromChat({ type: 'hyperclaude:feeds', on: false, sites: ['tiktok', 'instagram'] });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(settings['hyperclaude.whileWaiting'], false);

  // Removing a login: asks first, keeps its folder, and moves new chats off it when it was in use.
  const warn = vscode.window.showWarningMessage;
  vscode.window.showWarningMessage = async (m, ...rest) => { messages.push(m); return /Remove "/.test(m) ? 'Remove' : undefined; };
  fs.writeFileSync(L.profilesFile(), JSON.stringify({ profiles: [{ name: 'personal', configDir: '~/.claude' }, { name: 'work', configDir: '~/.claude_work' }, { name: 'extra', configDir: '~/.claude_extra' }] }));
  L.setActiveName('extra');
  fromChat({ type: 'hyperclaude:remove', name: 'extra' });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepStrictEqual(L.loadProfiles().map((p) => p.name), ['personal', 'work'], 'removed from the list');
  assert.strictEqual(L.getActiveName(), 'personal', 'new chats moved to a login that stays');
  assert.ok(fs.existsSync(path.join(home, '.claude_work')), 'folders are left alone');
  fromChat({ type: 'hyperclaude:remove', name: 'work' });
  await new Promise((r) => setTimeout(r, 50));
  fromChat({ type: 'hyperclaude:remove', name: 'personal' });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepStrictEqual(L.loadProfiles().map((p) => p.name), ['personal'], 'the last login stays');
  vscode.window.showWarningMessage = warn;

  // A closed chat is forgotten.
  pages.delete(wv);
  T.viewState(); // no throw
  ext.deactivate();

  for (const s of subscriptions) s.dispose && s.dispose();
  fs.rmSync(home, { recursive: true, force: true });
  console.log('extension test: all checks passed');
  console.log(messages.map((m) => `  message: ${m}`).join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
