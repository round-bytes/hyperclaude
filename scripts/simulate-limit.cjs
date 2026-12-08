#!/usr/bin/env node
// Fakes a usage limit in the newest Claude Code conversation for a folder, so you can test
// HyperClaude's auto-switch without waiting for a real limit. It appends one line shaped exactly
// like Claude Code's real limit error to that conversation file.
//
//   node scripts/simulate-limit.cjs [folder] [--profile NAME]
//
// folder defaults to the current directory; the profile defaults to the active one.
// Use a throwaway conversation: the fake error stays in that conversation's history.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/lib.cjs');

const args = process.argv.slice(2);
const pi = args.indexOf('--profile');
const profileName = pi >= 0 ? args.splice(pi, 2)[1] : null;
const folder = path.resolve(args[0] || process.cwd());

const profiles = L.loadProfiles();
const profile = profileName ? L.getProfile(profiles, profileName)
  : profiles.find((p) => p.name === L.getActiveName()) || profiles[0];
const dir = path.join(L.projectsDir(profile), L.projectKey(folder));
let files = [];
try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')); } catch { /* none */ }
if (!files.length) {
  console.error(`No Claude Code conversations for ${folder} in profile "${profile.name}" (${dir}).`);
  console.error('Open the folder in VS Code, send one message in the Claude Code panel, then run this again.');
  process.exit(1);
}
const newest = files.map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
const sessionId = path.basename(newest, '.jsonl');
const entry = {
  type: 'assistant', isApiErrorMessage: true, error: 'rate_limit', apiErrorStatus: 429, sessionId,
  timestamp: new Date().toISOString(),
  message: { role: 'assistant', content: [{ type: 'text', text: "(simulated by HyperClaude) You've hit your 5-hour limit" }] },
};
fs.appendFileSync(newest, `${JSON.stringify(entry)}\n`);
console.log(`Simulated a limit on "${profile.name}" in conversation ${sessionId}.`);
console.log('Within a few seconds HyperClaude should move that chat to the next login and carry on.');
