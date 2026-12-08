#!/usr/bin/env node
// Claude Code status line command. Claude Code pipes a JSON blob to stdin on each refresh;
// for subscription logins it includes rate_limits.five_hour / seven_day (used_percentage,
// resets_at) and, for some plans, rate_limits.spend_limit. We save it per profile so `hyperclaude status`
// and the VS Code status bar can show the last known usage, then print a short status line.
'use strict';
const { DEFAULT_CONFIG_DIR, expand, writeUsage } = require('./lib.cjs');

let raw = '';
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  let input = {};
  try { input = JSON.parse(raw); } catch { /* never break the status bar */ }
  const configDir = process.env.CLAUDE_CONFIG_DIR ? expand(process.env.CLAUDE_CONFIG_DIR) : DEFAULT_CONFIG_DIR;
  const rl = input.rate_limits;
  if (rl) {
    try { writeUsage(configDir, rl); } catch { /* ignore */ }
  }
  const pct = (x) => (x && typeof x.used_percentage === 'number' ? `${Math.round(x.used_percentage)}%` : null);
  const parts = [];
  if (rl && pct(rl.five_hour)) parts.push(`5h ${pct(rl.five_hour)}`);
  if (rl && pct(rl.seven_day)) parts.push(`7d ${pct(rl.seven_day)}`);
  if (rl && pct(rl.spend_limit)) parts.push(`spend ${pct(rl.spend_limit)}`);
  const model = input.model && input.model.display_name;
  process.stdout.write([model, ...parts].filter(Boolean).join(' · '));
});
