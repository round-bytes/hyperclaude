#!/usr/bin/env node
// hyperclaude: run Claude Code across several logins and switch to the next one when a limit is hit.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const L = require('./lib.cjs');

const say = (msg) => process.stderr.write(`\x1b[36m[hyperclaude]\x1b[0m ${msg}\n`);

// Stops claude. On Windows it may run under cmd.exe (an npm install), so the whole process tree goes.
function stopChild(child) {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' }).on('error', () => child.kill());
  else child.kill('SIGTERM');
}

function usage() {
  console.log(`hyperclaude - several Claude Code logins, switching on a usage limit

  hyperclaude init                         Create ${L.profilesFile()} from the ~/.claude* folders found
  hyperclaude status                       Show each profile: login, last known usage, limit state
  hyperclaude run [-p NAME] [-- ARGS...]   Start Claude Code; on a usage limit, move the conversation
                                           to the next profile and continue automatically
      --resume ID                          Resume an existing conversation instead of starting one
      --no-auto-continue                   After switching, wait for you instead of sending "continue"
  hyperclaude use NAME                     Make NAME the active profile (also used by the VS Code extension)
  hyperclaude handoff ID --from A --to B   Copy a conversation to another profile (then: hyperclaude run -p B --resume ID)
  hyperclaude clear [NAME]                 Forget that a profile (or every profile) hit its limit`);
}

function parseArgs(argv) {
  const opts = { _: [], extra: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { opts.extra = argv.slice(i + 1); break; }
    if (a === '-p' || a === '--profile') opts.profile = argv[++i];
    else if (a === '--from') opts.from = argv[++i];
    else if (a === '--to') opts.to = argv[++i];
    else if (a === '--resume') opts.resume = argv[++i];
    else if (a === '--no-auto-continue') opts.noAutoContinue = true;
    else if (a === '-h' || a === '--help') opts.help = true;
    else opts._.push(a);
  }
  return opts;
}

function cmdInit() {
  const file = L.profilesFile();
  if (fs.existsSync(file)) { say(`${file} already exists; edit it directly.`); return; }
  L.ensureProfilesFile();
  say(`Created ${file}:`);
  console.log(fs.readFileSync(file, 'utf8'));
}

async function cmdStatus() {
  const profiles = L.loadProfiles();
  const active = L.getActiveName();
  const pct = (x) => (x && typeof x.used_percentage === 'number' ? `${Math.round(x.used_percentage)}%` : '?');
  const bin = process.env.HYPERCLAUDE_CLAUDE_BIN || L.findClaude();
  const results = await Promise.all(profiles.map((p) => L.authStatus(p, bin)));
  profiles.forEach((p, i) => {
    const a = results[i];
    const login = a.loggedIn
      ? `${a.email || '?'} (${a.subscriptionType || a.authMethod || '?'}${a.orgName ? `, ${a.orgName}` : ''})`
      : `NOT LOGGED IN${a.error ? `: ${a.error}` : ''}`;
    const ex = L.exhaustedInfo(p);
    const u = L.readUsage(p);
    const rl = u && u.rateLimits;
    console.log(`\n${p.name}${p.name === active ? ' (active)' : ''}  [${p.configDir}]`);
    console.log(`  login:  ${login}`);
    console.log(`  usage:  ${rl ? `5h ${pct(rl.five_hour)}, 7d ${pct(rl.seven_day)} (as of ${u.updatedAt})` : 'unknown (see "Usage in the terminal" in the README)'}`);
    console.log(`  limit:  ${ex ? `HIT at ${ex.at}: ${ex.message}` : 'ok'}`);
  });
}

function cmdHandoff(opts) {
  const sid = opts._[1];
  if (!sid || !opts.from || !opts.to) throw new Error('Usage: hyperclaude handoff ID --from A --to B');
  const profiles = L.loadProfiles();
  const dst = L.handoff(L.getProfile(profiles, opts.from), L.getProfile(profiles, opts.to), sid);
  say(`Copied to ${dst}`);
  say(`Continue with: hyperclaude run -p ${opts.to} --resume ${sid}`);
}

// Follows the conversation a running claude writes and calls onLimit on new limit errors.
// If Claude Code moves to a different conversation (e.g. /clear), it follows the newest one.
function watchConversation(profile, cwd, sessionId, launchedAt, onLimit) {
  const dir = path.join(L.projectsDir(profile), L.projectKey(cwd));
  let current = sessionId;
  let file = L.findSession(profile, sessionId) || path.join(dir, `${sessionId}.jsonl`);
  let tail = new L.ConversationTail(file, false);

  const tick = () => {
    try {
      const curMtime = fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0;
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.jsonl')) continue;
        const full = path.join(dir, f);
        if (full === file) continue;
        const st = fs.statSync(full);
        // Some Linux file systems don't record when a file was created; ctime stands in there.
        if ((st.birthtimeMs || st.ctimeMs) > launchedAt && st.mtimeMs > curMtime) {
          file = full; current = f.slice(0, -'.jsonl'.length); tail = new L.ConversationTail(file, true);
          L.markTerminalSession(current);
        }
      }
    } catch { /* folder may not exist yet */ }
    for (const text of tail.read()) onLimit(current, text);
  };
  const timer = setInterval(tick, 1000);
  // Read once more on stop, so an error written just before claude exited still counts.
  return () => { clearInterval(timer); tick(); };
}

async function cmdRun(opts) {
  const profiles = L.loadProfiles();
  const cwd = process.cwd();
  const preferred = opts.profile || L.getActiveName();
  let profile = preferred ? L.getProfile(profiles, preferred) : profiles.find((p) => !L.exhaustedInfo(p));
  if (!profile) throw new Error('Every profile is at its limit. See "hyperclaude status".');
  if (L.exhaustedInfo(profile)) {
    const alt = L.nextProfile(profiles, profile);
    if (alt && !opts.profile) { say(`"${profile.name}" hit a limit recently; using "${alt.name}".`); profile = alt; }
    else say(`Note: "${profile.name}" hit a limit recently; trying it anyway.`);
  }

  let sessionId = opts.resume || crypto.randomUUID();
  let resuming = Boolean(opts.resume);
  let continuePrompt = null;

  for (;;) {
    const args = resuming ? ['--resume', sessionId] : ['--session-id', sessionId];
    args.push(...opts.extra);
    if (continuePrompt) args.push(continuePrompt);
    L.markTerminalSession(sessionId);
    say(`Profile "${profile.name}" · conversation ${sessionId}`);

    const launchedAt = Date.now();
    const env = L.profileEnv(profile);
    delete env.ELECTRON_RUN_AS_NODE; // set when VS Code starts us with its own Node runtime
    const [cmd, cmdArgs, cmdOpts] = L.claudeCommand(process.env.HYPERCLAUDE_CLAUDE_BIN || L.findClaude(), args);
    const child = spawn(cmd, cmdArgs, { ...cmdOpts, stdio: 'inherit', env, cwd });
    let hit = null;
    const stop = watchConversation(profile, cwd, sessionId, launchedAt, (sid, text) => {
      if (hit) return;
      hit = { sid, text };
      // Give the person a moment to see Claude's own limit message before we close it.
      setTimeout(() => { if (child.exitCode === null) stopChild(child); }, 1500);
    });
    const code = await new Promise((resolve) => child.on('exit', (c, sig) => resolve(c ?? (sig ? 1 : 0))));
    stop();

    if (!hit) process.exit(code);

    sessionId = hit.sid;
    L.markExhausted(profile, hit.text);
    say(`"${profile.name}" hit a limit: ${hit.text}`);
    const next = L.nextProfile(profiles, profile);
    if (!next) {
      say('Every profile is at its limit. Resume later with:');
      say(`  hyperclaude run --resume ${sessionId}`);
      process.exit(1);
    }
    L.handoff(profile, next, sessionId);
    say(`Switched to "${next.name}". Conversation copied; resuming...`);
    profile = next;
    resuming = true;
    continuePrompt = opts.noAutoContinue ? null : L.CONTINUE_PROMPT;
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cmd = opts._[0];
  if (opts.help || !cmd) return usage();
  switch (cmd) {
    case 'init': return cmdInit();
    case 'status': return cmdStatus();
    case 'run': return cmdRun(opts);
    case 'handoff': return cmdHandoff(opts);
    case 'use': L.getProfile(L.loadProfiles(), opts._[1]); L.setActiveName(opts._[1]); return say(`Active profile: ${opts._[1]}`);
    case 'clear': L.clearExhausted(opts._[1]); return say(`Cleared limit state for ${opts._[1] ? `"${opts._[1]}"` : 'every profile'}.`);
    default: usage(); process.exit(2);
  }
}

main().catch((e) => { say(`error: ${e.message}`); process.exit(1); });
