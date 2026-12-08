// HyperClaude page script. The extension adds this to the Claude Code chat page; it draws the bar
// above the chat box and the Accounts & Usage popover. It only adds its own element (kept in a
// shadow root, so neither side's styles leak into the other) and never changes Claude Code's own.
// Left: the chat's login, which opens the login switcher. Then session usage. Right: the GitHub link
// and Accounts & Usage. Both sheets end with the auto-continue switch.
(() => {
  'use strict';
  if (window.__hyperclaude) return;
  window.__hyperclaude = true;
  // Set by the extension for this page only. Messages without it are ignored, so a frame inside
  // Claude Code's page (an MCP app, rendered content) can't pose as HyperClaude.
  const TOKEN = '__HYPERCLAUDE_TOKEN__';
  // In HyperClaude's own sidebar view the page is just Accounts & Usage, always open; in a Claude
  // Code chat it's the bar above the chat box, with the two sheets.
  const VIEW = window.__HYPERCLAUDE_VIEW === true;

  // A page may call acquireVsCodeApi() only once, so share the one handle with Claude Code's script.
  const acquire = window.acquireVsCodeApi;
  let api;
  if (typeof acquire === 'function') window.acquireVsCodeApi = () => api || (api = acquire());
  const post = (m) => { try { window.acquireVsCodeApi().postMessage({ ...m, token: TOKEN }); } catch { /* not in VS Code */ } };

  const CLAUDE = '#d97757';
  const ALL = '__all__';
  const BITS = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='24' shape-rendering='crispEdges' fill='rgb(217,119,87)'%3E%3Crect x='0' y='0' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='8' y='0' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='12' y='0' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='16' y='0' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='20' y='0' width='4' height='4' fill-opacity='0.14'/%3E%3Crect x='28' y='0' width='4' height='4' fill-opacity='0.14'/%3E%3Crect x='36' y='0' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='40' y='0' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='52' y='0' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='64' y='0' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='68' y='0' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='88' y='0' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='8' y='4' width='4' height='4' fill-opacity='0.14'/%3E%3Crect x='40' y='4' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='48' y='4' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='52' y='4' width='4' height='4' fill-opacity='0.46'/%3E%3Crect x='64' y='4' width='4' height='4' fill-opacity='0.14'/%3E%3Crect x='68' y='4' width='4' height='4' fill-opacity='0.46'/%3E%3Crect x='72' y='4' width='4' height='4' fill-opacity='0.32'/%3E%3Crect x='76' y='4' width='4' height='4' fill-opacity='0.46'/%3E%3Crect x='88' y='4' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='4' y='8' width='4' height='4' fill-opacity='0.32'/%3E%3Crect x='36' y='8' width='4' height='4' fill-opacity='0.32'/%3E%3Crect x='52' y='8' width='4' height='4' fill-opacity='0.46'/%3E%3Crect x='80' y='8' width='4' height='4' fill-opacity='0.32'/%3E%3Crect x='84' y='8' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='4' y='12' width='4' height='4' fill-opacity='0.46'/%3E%3Crect x='24' y='12' width='4' height='4' fill-opacity='0.46'/%3E%3Crect x='40' y='12' width='4' height='4' fill-opacity='0.14'/%3E%3Crect x='44' y='12' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='52' y='12' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='56' y='12' width='4' height='4' fill-opacity='0.32'/%3E%3Crect x='60' y='12' width='4' height='4' fill-opacity='0.46'/%3E%3Crect x='72' y='12' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='92' y='12' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='8' y='16' width='4' height='4' fill-opacity='0.46'/%3E%3Crect x='12' y='16' width='4' height='4' fill-opacity='0.14'/%3E%3Crect x='24' y='16' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='28' y='16' width='4' height='4' fill-opacity='0.14'/%3E%3Crect x='48' y='16' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='56' y='16' width='4' height='4' fill-opacity='0.32'/%3E%3Crect x='72' y='16' width='4' height='4' fill-opacity='0.46'/%3E%3Crect x='88' y='16' width='4' height='4' fill-opacity='0.14'/%3E%3Crect x='16' y='20' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='36' y='20' width='4' height='4' fill-opacity='0.14'/%3E%3Crect x='44' y='20' width='4' height='4' fill-opacity='0.32'/%3E%3Crect x='56' y='20' width='4' height='4' fill-opacity='0.62'/%3E%3Crect x='64' y='20' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='80' y='20' width='4' height='4' fill-opacity='0.22'/%3E%3Crect x='92' y='20' width='4' height='4' fill-opacity='0.62'/%3E%3C/svg%3E";

  const BITS_BLUE = BITS.replace('rgb(217,119,87)', 'rgb(140,195,255)');
  const CSS = `
:host { all: initial; display: block; position: relative; flex: none; width: 95%; margin: 0 auto -1px; container-type: inline-size;
  --hc: ${CLAUDE}; --hc-on: #1f1a17;
  --ink: var(--vscode-foreground, #cccccc); --dim: var(--vscode-descriptionForeground, #9d9d9d);
  --base: var(--vscode-input-background, var(--vscode-editor-background, #1f1f1f));
  --bg: color-mix(in srgb, var(--hc) 14%, var(--base));
  --line: var(--vscode-contrastBorder, color-mix(in srgb, var(--hc) 34%, var(--base)));
  --chip: color-mix(in srgb, var(--ink) 10%, transparent); --chip-hover: color-mix(in srgb, var(--ink) 18%, transparent);
  --cell: color-mix(in srgb, var(--ink) 20%, transparent);
  --warn: var(--vscode-editorWarning-foreground, #d29922); --bad: #ff4646;
  --ok: var(--vscode-testing-iconPassed, #3fb950); --water: #2f81f7;
  --pop: var(--vscode-editorWidget-background, var(--base));
  --edge: var(--vscode-contrastBorder, var(--vscode-editorWidget-border, color-mix(in srgb, var(--ink) 22%, var(--base))));
  --mono: var(--vscode-editor-font-family, ui-monospace, "SF Mono", Menlo, Consolas, monospace);
  font-family: var(--mono); font-size: 11px; line-height: 1; color: var(--ink); }
/* A clear red for a used-up login. Themes' own "error" colour is often salmon, which reads as orange next to Claude orange. */
:host-context(.vscode-light) { --bad: #d91d1d; }
:host-context(.vscode-high-contrast) { --bad: var(--vscode-errorForeground, #ff4646); }
* { box-sizing: border-box; }
button { font: inherit; color: inherit; background: none; border: 0; margin: 0; padding: 0; cursor: pointer; }
button:focus-visible, select:focus-visible { outline: 2px solid var(--vscode-focusBorder, var(--hc)); outline-offset: 1px; }
.bar button:focus-visible { outline-offset: -2px; }
svg { display: block; flex: none; fill: currentColor; shape-rendering: crispEdges; }
svg.mark { shape-rendering: geometricPrecision; }

/* ---- the bar: a tab sitting on top of the chat box ---- */
.bar { position: relative; display: flex; align-items: center; gap: 10px; height: 30px; padding: 0 5px; overflow: hidden;
  background: rgba(217, 119, 87, 0.14); background: var(--bg); border: 1px solid var(--line); border-bottom: 0; border-radius: 9px 9px 0 0;
  text-transform: uppercase; letter-spacing: 0.06em; }
.bits { position: absolute; inset: 0; pointer-events: none; image-rendering: pixelated; background-image: url("${BITS}"); background-size: 96px 24px; opacity: 0.7;
  -webkit-mask-image: linear-gradient(90deg, rgba(0,0,0,0.5), rgba(0,0,0,0.1) 30%, rgba(0,0,0,0.1) 60%, #000);
  mask-image: linear-gradient(90deg, rgba(0,0,0,0.5), rgba(0,0,0,0.1) 30%, rgba(0,0,0,0.1) 60%, #000); }
.acct, .use, .me { position: relative; }
.acct { flex: 0 1 auto; display: flex; align-items: center; gap: 6px; min-width: 0; max-width: 46%; height: 20px; padding: 0 7px 0 8px; border-radius: 999px;
  background: var(--chip); font-weight: 700; }
.acct:hover, .acct[aria-expanded="true"] { background: var(--chip-hover); }
.acct .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.acct .caret { flex: none; opacity: 0.7; }
.sq { flex: none; width: 7px; height: 7px; border-radius: 2px; background: var(--ok); }
.sq.warn { background: var(--warn); } .sq.bad { background: var(--bad); } .sq.off { background: var(--dim); } .sq.hollow { background: transparent; box-shadow: inset 0 0 0 1.5px var(--dim); }
.flag { flex: none; padding: 2px 4px; border-radius: 3px; background: var(--bad); color: #fff; font-size: 9px; font-weight: 700; }
.use { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; white-space: nowrap; overflow: hidden; }
.use .lbl, .use .txt { color: var(--dim); }
.use .pct { font-weight: 700; font-variant-numeric: tabular-nums; }
.cells { display: inline-flex; gap: 2px; flex: none; }
.cells i { display: block; width: 5px; height: 10px; border-radius: 1px; background: var(--cell); }
.cells i.on { background: var(--hc); } .cells i.on.high { background: var(--warn); } .cells i.on.full { background: var(--bad); }
.cells.wait i { animation: hcblink 1.2s steps(2, end) infinite; }
.cells.wait i:nth-child(3n+1) { animation-delay: 0.2s; } .cells.wait i:nth-child(3n+2) { animation-delay: 0.4s; }
@keyframes hcblink { 50% { background: color-mix(in srgb, var(--hc) 55%, transparent); } }
@media (prefers-reduced-motion: reduce) { .cells.wait i { animation: none; } }
.gh { position: relative; flex: none; display: flex; align-items: center; gap: 5px; height: 20px; padding: 0 7px; border-radius: 999px; background: var(--chip); color: var(--ink); }
.gh:hover { background: var(--chip-hover); }
.gh[hidden] { display: none; }
.gh .lbl { color: var(--ink); }
.gh .star { color: var(--hc); }
.gh .n { font-weight: 700; font-variant-numeric: tabular-nums; }
.me { flex: none; display: grid; place-items: center; width: 22px; height: 20px; border-radius: 5px; color: var(--hc-on); background: var(--hc); }
.me:hover, .me[aria-expanded="true"] { background: color-mix(in srgb, var(--hc) 82%, #fff); }
@container (max-width: 560px) { .gh .lbl { display: none; } }
@container (max-width: 430px) { .gh .star, .gh .n { display: none; } .gh { padding: 0 5px; } .use .lbl { display: none; } .bar .cells i:nth-child(even) { display: none; } }
@container (max-width: 260px) { .bar .cells { display: none; } }
@container (max-width: 200px) { .gh { display: none; } }

/* ---- the two sheets that open above the bar: the login switcher and Accounts & Usage ---- */
.sheet { position: absolute; bottom: calc(100% + 6px); z-index: 50; max-height: min(82vh, 580px); overflow: auto; background: var(--pop); color: var(--ink);
  font-size: 12px; line-height: 1.35; border: 1px solid var(--edge); border-radius: 8px; box-shadow: 0 6px 22px var(--vscode-widget-shadow, rgba(0,0,0,0.36)); }
.sheet[hidden] { display: none; }
.menu { left: 0; width: min(290px, 100%); padding: 5px; }
.pop { right: 0; width: min(340px, 100%); padding: 10px 12px 12px; }
.opt { display: grid; grid-template-columns: 7px minmax(0, 1fr) auto; gap: 9px; align-items: center; width: 100%; padding: 6px 8px; border-radius: 5px; text-align: left; }
.opt:hover { background: var(--vscode-list-hoverBackground, var(--chip)); }
.opt.cur { background: color-mix(in srgb, var(--hc) 14%, transparent); }
.opt .right.bad { color: var(--bad); font-weight: 700; }
.opt .right { text-align: right; color: var(--dim); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.opt .tick { color: var(--hc); }
.sheet hr { border: 0; border-top: 1px solid var(--edge); margin: 10px 0 8px; opacity: 0.7; }
.opt2 { display: flex; align-items: center; gap: 10px; width: 100%; padding: 4px 8px; border-radius: 5px; text-align: left; }
.pop .opt2 { padding: 4px 0; }
.opt2 .txt { flex: 1; min-width: 0; }
.opt2 .hint { display: block; color: var(--dim); font-size: 11px; margin-top: 1px; }
button.opt2:hover .txt b { text-decoration: underline; text-underline-offset: 3px; }
.opt2 .star { flex: none; color: var(--hc); margin-right: -5px; }
.opt2.ghrow { margin-top: 10px; }
.opt2 .ico { flex: none; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 5px; color: var(--hc); background: color-mix(in srgb, var(--hc) 14%, transparent); align-self: flex-start; margin-top: 1px; }
.opt2 .ico.water { color: var(--water); background: color-mix(in srgb, var(--water) 16%, transparent); }
.every { display: flex; gap: 4px; margin: 2px 0 4px 32px; flex-wrap: wrap; }
.every button { padding: 3px 7px; border-radius: 4px; font-size: 10px; letter-spacing: 0.05em; color: var(--dim); box-shadow: inset 0 0 0 1px var(--edge); font-variant-numeric: tabular-nums; }
.every button:hover { color: var(--ink); }
.every button.sel { background: var(--water); color: #fff; box-shadow: none; font-weight: 700; }
.every.feeds button { display: inline-flex; align-items: center; gap: 5px; }
.every.feeds button.on { color: var(--ink); box-shadow: inset 0 0 0 1.5px var(--hc); background: color-mix(in srgb, var(--hc) 12%, transparent); font-weight: 700; }
svg.brand { fill: currentColor; shape-rendering: geometricPrecision; }
.opt2 .ico.ig { background: color-mix(in srgb, #e4405f 14%, transparent); }
button.opt2 .n { font-size: 14px; }
.rm { color: var(--dim); text-transform: uppercase; letter-spacing: 0.05em; font-size: 10px; }
.rm:hover { color: var(--bad); text-decoration: underline; }
h3 .rm { float: right; font-weight: 400; letter-spacing: 0.05em; }

/* ---- break time: the bar turns blue, its pixels flash and drift, and a message runs across like a train sign ---- */
.bar.brk { --hc: var(--water); --bg: color-mix(in srgb, var(--water) 30%, var(--base)); --line: var(--water); }
.bar.brk .bits { background-image: url("${BITS_BLUE}"); opacity: 0.55; animation: hcflash 0.5s steps(2, end) infinite, hcdrift 2.4s steps(24, end) infinite; }
@keyframes hcflash { 50% { opacity: 0.2; } }
@keyframes hcdrift { to { background-position: 96px 0; } }
.ticker { position: relative; flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; font-weight: 700; color: #fff; letter-spacing: 0.12em; align-self: stretch; display: flex; align-items: center;
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 12px, #000 calc(100% - 12px), transparent); mask-image: linear-gradient(90deg, transparent, #000 12px, #000 calc(100% - 12px), transparent); }
.ticker span { display: inline-block; animation: hcticker 16s steps(320, end) infinite; text-shadow: 0 1px 0 rgba(0,0,0,0.45); }
.ticker .sep { display: inline-block; width: 6px; height: 6px; margin: 0 12px 1px; background: #fff; vertical-align: middle; }
@keyframes hcticker { to { transform: translateX(-50%); } }
.done { flex: none; display: flex; align-items: center; gap: 5px; height: 20px; padding: 0 9px; border-radius: 5px; background: #fff; color: #0b3d91; font-weight: 700; letter-spacing: 0.08em;
  animation: hcpulse 1s steps(2, end) infinite; }
.done:hover { background: #dbe9ff; }
@keyframes hcpulse { 50% { box-shadow: 0 0 0 2px rgba(255,255,255,0.45); } }
.bar.brk .gh { display: none; }
@media (prefers-reduced-motion: reduce) { .bar.brk .bits, .done { animation: none; } .ticker span { animation: none; } }
.ibtn { flex: none; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 5px; color: var(--dim); }
.ibtn:hover { color: var(--ink); background: var(--chip-hover); }
.ibtn.spin svg { animation: hcspin 0.8s steps(8, end) infinite; }
@keyframes hcspin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ibtn.spin svg { animation: none; } }
:host(.view) { width: 100%; margin: 0; font-size: 12px; }
:host(.view) .pop { position: static; width: 100%; max-height: none; overflow: visible; border: 0; border-radius: 0; box-shadow: none; background: transparent; padding: 10px 14px 16px; }
.opt2 .mark { width: 14px; height: 14px; }
.opt2 .n { color: var(--dim); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.sw { flex: none; position: relative; width: 30px; height: 16px; border-radius: 5px; background: var(--cell); box-shadow: inset 0 0 0 1px var(--edge); }
.sw i { position: absolute; top: 3px; left: 3px; width: 10px; height: 10px; border-radius: 2px; background: var(--dim); transition: left 0.12s steps(3, end); }
.sw[aria-checked="true"] { background: var(--hc); box-shadow: none; }
.sw[aria-checked="true"] i { left: 17px; background: var(--hc-on); }
@media (prefers-reduced-motion: reduce) { .sw i { transition: none; } }
.menu hr { border: 0; border-top: 1px solid var(--edge); margin: 5px 3px; opacity: 0.7; }
.menu .foot { display: flex; justify-content: space-between; gap: 8px; padding: 3px 8px 4px; }
.top { display: flex; align-items: center; gap: 8px; }
.tabs { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; flex: 1; }
.tab { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 5px; color: var(--dim); text-transform: uppercase; letter-spacing: 0.05em; font-size: 11px;
  box-shadow: inset 0 0 0 1px var(--edge); }
.tab:hover { color: var(--ink); }
.tab.sel { background: var(--hc); color: var(--hc-on); font-weight: 700; box-shadow: none; }
.tab.sel .sq { box-shadow: 0 0 0 1px var(--hc-on); }
select { flex: 1; min-width: 0; font: inherit; padding: 3px 4px; color: var(--vscode-dropdown-foreground, var(--ink)); background: var(--vscode-dropdown-background, var(--base));
  border: 1px solid var(--vscode-dropdown-border, var(--edge)); border-radius: 5px; }
.link { color: var(--vscode-textLink-foreground, var(--hc)); text-transform: uppercase; letter-spacing: 0.05em; font-size: 11px; white-space: nowrap; }
.link:hover { text-decoration: underline; }
h3 { margin: 12px 0 6px; font-size: 10px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); }
.kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 12px; }
.kv .k { color: var(--dim); } .kv .v { text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meter { margin-bottom: 10px; }
.meter .row { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
.meter .row b { font-variant-numeric: tabular-nums; }
.meter .cells { display: flex; gap: 2px; }
.meter .cells i { flex: 1; width: auto; height: 8px; }
.sub { color: var(--dim); font-size: 11px; margin-top: 3px; }
.note { color: var(--dim); margin: 0; } .note.pad { padding: 6px 8px; }
.alert { margin-top: 8px; padding: 6px 8px; border-radius: 5px; box-shadow: inset 3px 0 0 0 var(--warn); background: color-mix(in srgb, var(--warn) 14%, transparent); }
.actions { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
.grow { flex: 1; }
.btn { padding: 5px 10px; border-radius: 5px; background: var(--hc); color: var(--hc-on); font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; font-size: 11px; }
.btn:hover { background: color-mix(in srgb, var(--hc) 82%, #fff); }
.pill { padding: 4px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--hc); box-shadow: inset 0 0 0 1px var(--hc); }
.pill.sm { padding: 1px 5px; font-size: 9px; }
.ov { margin-top: 10px; display: flex; flex-direction: column; }
.ovh, .ovr { display: grid; grid-template-columns: 8px minmax(0, 1fr) repeat(3, 58px); gap: 8px; align-items: center; }
.ovh { padding: 0 4px 4px; font-size: 9px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--dim); }
.ovr { width: 100%; padding: 6px 4px; border-radius: 5px; text-align: left; }
.ovr:hover { background: var(--vscode-list-hoverBackground, var(--chip)); }
.who2 { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
.nm { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.em { color: var(--dim); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mini { display: flex; flex-direction: column; gap: 3px; font-size: 10px; font-variant-numeric: tabular-nums; }
.mini .cells i { width: auto; flex: 1; height: 5px; }
.mini .cells { display: flex; }
.none { color: var(--dim); font-size: 10px; }
.span3 { grid-column: span 3; text-align: center; }
.mini.span3 { text-align: left; }
`;

  // ---- data helpers ----
  let state = null;
  let open = null; // which sheet is open: 'menu' (login switcher), 'pop' (Accounts & Usage) or null
  let selected = null;
  let userPicked = false;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ago = (iso) => { if (!iso) return ''; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m + ' min ago'; };
  const meter = (l, re) => ((l && l.meters) || []).find((m) => re.test(m.label));
  // The meter the bar shows: session usage, or for a login that runs on credits alone, its credits.
  const primary = (l) => meter(l, /session/i) || ((l && l.meters) || [])[0];
  const short = (m) => (/session/i.test(m.label) ? 'Session' : m.kind === 'credits' || /credit/i.test(m.label) ? 'Credits' : m.label);
  const detail = (m) => [m.note, m.resets ? 'resets ' + m.resets : ''].filter(Boolean).join(' · ');
  const signedOut = (l) => l.checked && !l.loggedIn;
  const out = (l) => Boolean(l.blocked || l.limit || (primary(l) && primary(l).percent >= 100));
  const sqClass = (l) => (signedOut(l) ? 'off' : out(l) ? 'bad' : '');
  const cells = (pct, n, extra) => {
    const on = pct == null ? 0 : Math.min(n, Math.max(pct > 0 ? 1 : 0, Math.round((pct / 100) * n)));
    const lvl = pct >= 100 ? ' full' : pct >= 80 ? ' high' : '';
    let h = '<span class="cells' + (extra || '') + '">';
    for (let i = 0; i < n; i++) h += '<i' + (i < on ? ' class="on' + lvl + '"' : '') + '></i>';
    return h + '</span>';
  };
  const PERSON = '<svg width="12" height="12" viewBox="0 0 8 8" aria-hidden="true"><path d="M3 0h2v1h1v2h-1v1h-2v-1h-1v-2h1zM2 5h4v1h1v2h-6v-2h1z"/></svg>';
  const CARET = '<svg class="caret" width="7" height="4" viewBox="0 0 7 4" aria-hidden="true"><path d="M0 0h7v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1v-1h-1z"/></svg>';
  const STAR = '<svg class="star" width="11" height="11" viewBox="0 0 11 11" aria-hidden="true"><path d="M5 0h1v2h1v2h4v1h-1v1h-1v1h-1v1h1v3h-1v-1h-1v-1h-1v-1h-1v1h-1v1h-1v1h-1v-3h1v-1h-1v-1h-1v-1h-1v-1h4v-2h1z"/></svg>';
  // GitHub's mark, used only to link to the project on GitHub.
  const MARK = '<svg class="mark" width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>';
  const count = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k' : String(n));
  // Auto-continue: an arrow that loops back. Keep model and effort: a chip. Break reminder: a water drop.
  const ICO_AUTO = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 2h5v1h1v1h1v3h-2v-2h-1v-1h-4v4h3v-1h1v1h1v1h-1v1h-1v1h-1v-1h-4v-1h-1v-6h1v-1h1z"/><path d="M8 7h2v1h1v1h-1v1h-1v-1h-1z"/></svg>';
  const ICO_KEEP = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 0h1v2h1v-2h2v2h1v-2h1v2h1v1h2v1h-2v1h2v2h-2v1h2v1h-2v1h-1v2h-1v-2h-1v2h-2v-2h-1v2h-1v-2h-1v-1h-2v-1h2v-1h-2v-2h2v-1h-2v-1h2v-1h1zM4 4v4h4v-4z"/></svg>';
  const ICO_WATER = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M5 0h2v2h1v2h1v2h1v4h-1v1h-1v1h-4v-1h-1v-1h-1v-4h1v-2h1v-2h1zM3 7v2h1v1h1v-1h-1v-2z"/></svg>';
  // Brand marks (from Simple Icons, CC0), used only to label the sites they link to.
  const brand = (d, color, size) => '<svg class="brand" width="' + (size || 12) + '" height="' + (size || 12) + '" viewBox="0 0 24 24" aria-hidden="true" style="color:' + color + '"><path d="' + d + '"/></svg>';
  const B_YT = 'm18.931 9.99-1.441-.601 1.717-.913a4.48 4.48 0 0 0 1.874-6.078 4.506 4.506 0 0 0-6.09-1.874L4.792 5.929a4.504 4.504 0 0 0-2.402 4.193 4.521 4.521 0 0 0 2.666 3.904c.036.012 1.442.6 1.442.6l-1.706.901a4.51 4.51 0 0 0-2.369 3.967A4.528 4.528 0 0 0 6.93 24c.725 0 1.437-.174 2.08-.508l10.21-5.406a4.494 4.494 0 0 0 2.39-4.192 4.525 4.525 0 0 0-2.678-3.904ZM9.597 15.19V8.824l6.007 3.184z';
  const B_TT = 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z';
  const B_IG = 'M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077';
  const B_XHS = 'M22.405 9.879c.002.016.01.02.07.019h.725a.797.797 0 0 0 .78-.972.794.794 0 0 0-.884-.618.795.795 0 0 0-.692.794c0 .101-.002.666.001.777zm-11.509 4.808c-.203.001-1.353.004-1.685.003a2.528 2.528 0 0 1-.766-.126.025.025 0 0 0-.03.014L7.7 16.127a.025.025 0 0 0 .01.032c.111.06.336.124.495.124.66.01 1.32.002 1.981 0 .01 0 .02-.006.023-.015l.712-1.545a.025.025 0 0 0-.024-.036zM.477 9.91c-.071 0-.076.002-.076.01a.834.834 0 0 0-.01.08c-.027.397-.038.495-.234 3.06-.012.24-.034.389-.135.607-.026.057-.033.042.003.112.046.092.681 1.523.787 1.74.008.015.011.02.017.02.008 0 .033-.026.047-.044.147-.187.268-.391.371-.606.306-.635.44-1.325.486-1.706.014-.11.021-.22.03-.33l.204-2.616.022-.293c.003-.029 0-.033-.03-.034zm7.203 3.757a1.427 1.427 0 0 1-.135-.607c-.004-.084-.031-.39-.235-3.06a.443.443 0 0 0-.01-.082c-.004-.011-.052-.008-.076-.008h-1.48c-.03.001-.034.005-.03.034l.021.293c.076.982.153 1.964.233 2.946.05.4.186 1.085.487 1.706.103.215.223.419.37.606.015.018.037.051.048.049.02-.003.742-1.642.804-1.765.036-.07.03-.055.003-.112zm3.861-.913h-.872a.126.126 0 0 1-.116-.178l1.178-2.625a.025.025 0 0 0-.023-.035l-1.318-.003a.148.148 0 0 1-.135-.21l.876-1.954a.025.025 0 0 0-.023-.035h-1.56c-.01 0-.02.006-.024.015l-.926 2.068c-.085.169-.314.634-.399.938a.534.534 0 0 0-.02.191.46.46 0 0 0 .23.378.981.981 0 0 0 .46.119h.59c.041 0-.688 1.482-.834 1.972a.53.53 0 0 0-.023.172.465.465 0 0 0 .23.398c.15.092.342.12.475.12l1.66-.001c.01 0 .02-.006.023-.015l.575-1.28a.025.025 0 0 0-.024-.035zm-6.93-4.937H3.1a.032.032 0 0 0-.034.033c0 1.048-.01 2.795-.01 6.829 0 .288-.269.262-.28.262h-.74c-.04.001-.044.004-.04.047.001.037.465 1.064.555 1.263.01.02.03.033.051.033.157.003.767.009.938-.014.153-.02.3-.06.438-.132.3-.156.49-.419.595-.765.052-.172.075-.353.075-.533.002-2.33 0-4.66-.007-6.991a.032.032 0 0 0-.032-.032zm11.784 6.896c0-.014-.01-.021-.024-.022h-1.465c-.048-.001-.049-.002-.05-.049v-4.66c0-.072-.005-.07.07-.07h.863c.08 0 .075.004.075-.074V8.393c0-.082.006-.076-.08-.076h-3.5c-.064 0-.075-.006-.075.073v1.445c0 .083-.006.077.08.077h.854c.075 0 .07-.004.07.07v4.624c0 .095.008.084-.085.084-.37 0-1.11-.002-1.304 0-.048.001-.06.03-.06.03l-.697 1.519s-.014.025-.008.036c.006.01.013.008.058.008 1.748.003 3.495.002 5.243.002.03-.001.034-.006.035-.033v-1.539zm4.177-3.43c0 .013-.007.023-.02.024-.346.006-.692.004-1.037.004-.014-.002-.022-.01-.022-.024-.005-.434-.007-.869-.01-1.303 0-.072-.006-.071.07-.07l.733-.003c.041 0 .081.002.12.015.093.025.16.107.165.204.006.431.002 1.153.001 1.153zm2.67.244a1.953 1.953 0 0 0-.883-.222h-.18c-.04-.001-.04-.003-.042-.04V10.21c0-.132-.007-.263-.025-.394a1.823 1.823 0 0 0-.153-.53 1.533 1.533 0 0 0-.677-.71 2.167 2.167 0 0 0-1-.258c-.153-.003-.567 0-.72 0-.07 0-.068.004-.068-.065V7.76c0-.031-.01-.041-.046-.039H17.93s-.016 0-.023.007c-.006.006-.008.012-.008.023v.546c-.008.036-.057.015-.082.022h-.95c-.022.002-.028.008-.03.032v1.481c0 .09-.004.082.082.082h.913c.082 0 .072.128.072.128V11.19s.003.117-.06.117h-1.482c-.068 0-.06.082-.06.082v1.445s-.01.068.064.068h1.457c.082 0 .076-.006.076.079v3.225c0 .088-.007.081.082.081h1.43c.09 0 .082.007.082-.08v-3.27c0-.029.006-.035.033-.035l2.323-.003c.098 0 .191.02.28.061a.46.46 0 0 1 .274.407c.008.395.003.79.003 1.185 0 .259-.107.367-.33.367h-1.218c-.023.002-.029.008-.028.033.184.437.374.871.57 1.303a.045.045 0 0 0 .04.026c.17.005.34.002.51.003.15-.002.517.004.666-.01a2.03 2.03 0 0 0 .408-.075c.59-.18.975-.698.976-1.313v-1.981c0-.128-.01-.254-.034-.38 0 .078-.029-.641-.724-.998z';
  // [id, name, icon path, colour]. TikTok's mark is black, so it takes the text colour instead.
  const FEEDS = [['youtube', 'YouTube Shorts', B_YT, '#ff0033'], ['tiktok', 'TikTok', B_TT, 'var(--ink)'], ['instagram', 'Instagram Reels', B_IG, '#e4405f'], ['xiaohongshu', 'Xiaohongshu', B_XHS, '#ff2442']];
  const ICO_GEAR = '<span class="ico"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M5 0h2v2h1v-1h1v1h1v1h-1v1h2v2h-2v1h1v1h1v1h-1v1h-1v-1h-1v2h-2v-2h-1v1h-1v-1h-1v-1h1v-1h-2v-2h2v-1h-1v-1h1v-1h1v1h1zM5 4v1h-1v2h1v1h2v-1h1v-2h-1v-1z"/></svg></span>';
  const REFRESH = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 1h5v1h1v1h1v-2h1v4h-4v-1h2v-1h-1v-1h-4v1h-1v1h-1v4h1v1h1v1h4v-1h1v-1h1v-1h1v2h-1v1h-1v1h-5v-1h-1v-1h-1v-1h-1v-4h1v-1h1v-1h1z"/></svg>';
  const refreshBtn = () => '<button type="button" class="ibtn' + (state.loading ? ' spin' : '') + '" data-act="refresh" title="Refresh usage" aria-label="Refresh usage">' + REFRESH + '</button>';

  // ---- elements ----
  const host = document.createElement('div');
  host.id = 'hyperclaude-bar';
  const root = host.attachShadow({ mode: 'open' });
  if (VIEW) host.className = 'view';
  root.innerHTML = VIEW ? '<style>' + CSS + '</style><div class="sheet menu" hidden></div><div class="sheet pop"></div>'
    : '<style>' + CSS + '</style><div class="sheet menu" hidden></div><div class="sheet pop" hidden></div><div class="bar"><span class="bits"></span>' +
    '<button class="acct" type="button" aria-haspopup="true" aria-expanded="false"></button><div class="use"></div>' +
    '<button class="gh" type="button" hidden></button>' +
    '<button class="me" type="button" aria-label="Accounts and usage" aria-expanded="false" title="Accounts &amp; usage">' + PERSON + '</button></div>';
  const $ = (sel) => root.querySelector(sel);
  const menu = $('.menu');
  const pop = $('.pop');
  const send = (type, name) => post({ type: 'hyperclaude:' + type, name });

  function setOpen(which) {
    open = VIEW ? 'pop' : which;
    menu.hidden = open !== 'menu';
    pop.hidden = open !== 'pop';
    if (VIEW) { renderPop(); return; }
    $('.acct').setAttribute('aria-expanded', String(open === 'menu'));
    $('.me').setAttribute('aria-expanded', String(open === 'pop'));
    if (open === 'pop') userPicked = false;
    renderMenu();
    renderPop();
  }
  if (!VIEW) {
    $('.acct').onclick = () => setOpen(open === 'menu' ? null : 'menu');
    $('.me').onclick = () => setOpen(open === 'pop' ? null : 'pop');
    $('.gh').onclick = () => send('github');
    document.addEventListener('pointerdown', (e) => { if (open && !e.composedPath().includes(host)) setOpen(null); }, true);
  }
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    const back = open === 'menu' ? '.acct' : '.me';
    setOpen(null);
    $(back).focus();
  });

  // ---- the bar ----
  function renderBar() {
    if (VIEW) return;
    const acct = $('.acct');
    const use = $('.use');
    const due = Boolean(state && state.reminder && state.reminder.due);
    $('.bar').classList.toggle('brk', due);
    if (due) {
      if (!use.querySelector('.ticker')) {
        const SEP = '<i class="sep"></i>';
        const msg = ['TAKE A BREAK', 'DRINK WATER NOW', 'STAND UP AND STRETCH', 'DRINK WATER NOW'];
        use.innerHTML = '<div class="ticker" role="status" aria-label="Time for a break: drink some water"><span>' + msg.concat(msg).map(esc).join(SEP) + SEP + '</span></div>' +
          '<button type="button" class="done" title="I took a break">' + ICO_WATER + 'DONE</button>';
        use.querySelector('.done').onclick = () => { state.reminder.due = false; post({ type: 'hyperclaude:breakdone' }); renderBar(); };
      }
      use.title = '';
    } else if (use.querySelector('.ticker')) use.innerHTML = '';
    const gh = $('.gh');
    const repo = state && state.repo;
    gh.hidden = !repo;
    if (repo) {
      gh.title = 'HyperClaude on GitHub' + (repo.stars ? ' · ' + repo.stars + (repo.stars === 1 ? ' star' : ' stars') : '') + ' · click to open';
      gh.setAttribute('aria-label', gh.title);
      gh.innerHTML = MARK + '<span class="lbl">GitHub</span>' + (repo.stars ? STAR + '<span class="n">' + esc(count(repo.stars)) + '</span>' : '');
    }
    if (!state) { acct.innerHTML = '<span class="sq hollow"></span><span class="name">HyperClaude</span>'; use.innerHTML = cells(null, 20, ' wait'); return; }
    const l = state.logins.find((x) => x.name === state.chat);
    if (!l) {
      acct.innerHTML = '<span class="sq hollow"></span><span class="name">' + esc(state.logins.length ? state.chat || 'No login' : 'No logins yet') + '</span>' + CARET;
      if (!due) use.innerHTML = '';
      return;
    }
    acct.title = ['This chat runs on ' + l.name, l.email, l.plan, 'Click to switch login'].filter(Boolean).join(' · ');
    acct.innerHTML = '<span class="sq ' + sqClass(l) + '"></span><span class="name">' + esc(l.name) + '</span>' + (out(l) ? '<span class="flag">Limit</span>' : '') + CARET;
    if (due) return; // the break message takes the usage spot until Done
    const m = primary(l);
    use.title = '';
    if (signedOut(l)) use.innerHTML = '<span class="txt">Not signed in</span>';
    else if (m) {
      use.title = m.label + ': ' + m.percent + '% used' + (detail(m) ? ' · ' + detail(m) : '');
      use.innerHTML = '<span class="lbl">' + esc(short(m)) + '</span>' + cells(m.percent, 20) + '<span class="pct">' + esc(m.percent) + '%</span>';
    } else if (l.meters && !l.meters.length) { use.title = l.usageNote || ''; use.innerHTML = '<span class="txt">No usage limits</span>'; }
    else if (l.usageNote) { use.title = l.usageNote; use.innerHTML = '<span class="txt">Usage unavailable</span>'; }
    else use.innerHTML = '<span class="lbl">Session</span>' + cells(null, 20, ' wait');
  }

  // ---- the bottom of the sheets. In the bar: a link to the settings and the GitHub link. In
  // HyperClaude's own panel (left bar): every switch. ----
  function extras() {
    let h = '<hr>';
    if (!VIEW) {
      h += '<button type="button" class="opt2" data-x="settings" title="Open HyperClaude in the left bar">' + ICO_GEAR + '<span class="txt"><b>More settings</b>' +
        '<span class="hint">Auto-continue, model and effort, break reminder, feeds.</span></span><span class="n">›</span></button>';
    } else {
      h += '<div class="opt2"><span class="ico">' + ICO_AUTO + '</span><span class="txt"><b>Auto-continue</b><span class="hint">When a chat hits its usage limit, carry on with the next login.</span></span>' +
        '<button type="button" class="sw" role="switch" aria-checked="' + (state.autoContinue !== false) + '" aria-label="Auto-continue on a usage limit" data-x="auto"><i></i></button></div>';
      h += '<div class="opt2"><span class="ico">' + ICO_KEEP + '</span><span class="txt"><b>Keep model and effort</b><span class="hint">A chat keeps its model and effort level when it moves to another login.</span></span>' +
        '<button type="button" class="sw" role="switch" aria-checked="' + (state.keepSetup !== false) + '" aria-label="Keep model and effort when switching login" data-x="keep"><i></i></button></div>';
      const r = state.reminder || {};
      const next = r.on && r.nextAt ? Math.max(0, Math.round((Date.parse(r.nextAt) - Date.now()) / 60000)) : null;
      h += '<div class="opt2"><span class="ico water">' + ICO_WATER + '</span><span class="txt"><b>Break reminder</b><span class="hint">' +
        (r.on ? (r.due ? 'Time for a break now.' : 'Every ' + r.minutes + ' minutes' + (next != null ? ' · next in ' + next + ' min' : '') + '. Stand up, stretch, drink some water.') : 'Off. Turn it on for a nudge to rest and drink water.') +
        '</span></span><button type="button" class="sw" role="switch" aria-checked="' + Boolean(r.on) + '" aria-label="Break reminder" data-x="water"><i></i></button></div>';
      if (r.on) {
        h += '<div class="every" role="group" aria-label="Remind me every">' + [30, 45, 60, 90].map((m) => '<button type="button" data-every="' + m + '" class="' + (m === r.minutes ? 'sel' : '') + '"' +
          (m === 45 ? ' title="Recommended for long sessions at a desk"' : '') + '>' + m + ' min' + (m === 45 ? ' ★' : '') + '</button>').join('') + '</div>';
      }
      const f = state.feeds || { on: false, sites: [] };
      const names = FEEDS.filter((x) => f.sites.includes(x[0])).map((x) => x[1]);
      h += '<div class="opt2"><span class="ico ig">' + brand(B_IG, '#e4405f', 13) + '</span><span class="txt"><b>While Claude works</b><span class="hint">' +
        (f.on ? 'When Claude has worked 10 seconds, ' + esc(names.join(' and ') || 'your feeds') + (names.length > 1 ? ' open side by side, splitting your screen.' : ' opens in its own window.') + ' Later answers bring them back to the front.'
          : 'Off. Pick short-video feeds to watch while Claude works.') +
        '</span></span><button type="button" class="sw" role="switch" aria-checked="' + Boolean(f.on) + '" aria-label="Open feeds while Claude works" data-x="feed"><i></i></button></div>';
      if (f.on) {
        h += '<div class="every feeds" role="group" aria-label="Feeds to open">' + FEEDS.map((x) => '<button type="button" data-feed="' + x[0] + '" aria-pressed="' + f.sites.includes(x[0]) + '" class="' +
          (f.sites.includes(x[0]) ? 'on' : '') + '">' + brand(x[2], x[3]) + esc(x[1]) + '</button>').join('') + '</div>' +
          '<div class="every"><button type="button" class="link" data-x="feednow" title="Open the feeds now">Open now</button></div>';
      }
      h += '<button type="button" class="opt2" data-x="allsettings">' + ICO_GEAR + '<span class="txt"><b>All settings</b><span class="hint">Every HyperClaude setting, in VS Code Settings.</span></span><span class="n">›</span></button>';
    }
    if (state.repo) {
      h += '<button type="button" class="opt2 ghrow" data-x="github" title="' + esc(state.repo.url) + '">' + MARK + '<span class="txt"><b>HyperClaude on GitHub</b></span>' +
        (state.repo.stars ? STAR + '<span class="n">' + esc(count(state.repo.stars)) + '</span>' : '<span class="n">Leave a star</span>') + '</button>';
    }
    return h;
  }
  function wireExtras(sheet) {
    const flip = (x, key) => {
      const sw = sheet.querySelector('[data-x="' + x + '"]');
      if (sw) sw.onclick = () => {
        state[key] = state[key] === false;
        post({ type: 'hyperclaude:' + x, on: state[key] });
        renderMenu();
        renderPop();
        const again = sheet.querySelector('[data-x="' + x + '"]');
        if (again) again.focus();
      };
    };
    flip('auto', 'autoContinue');
    flip('keep', 'keepSetup');
    const on = (x, f) => { const el = sheet.querySelector('[data-x="' + x + '"]'); if (el) el.onclick = f; };
    const again = (x) => { const el = sheet.querySelector('[data-x="' + x + '"]'); if (el) el.focus(); };
    on('water', () => {
      state.reminder = { ...(state.reminder || {}), on: !(state.reminder && state.reminder.on), due: false };
      post({ type: 'hyperclaude:water', on: state.reminder.on });
      renderBar(); renderMenu(); renderPop(); again('water');
    });
    sheet.querySelectorAll('[data-every]').forEach((b) => { b.onclick = () => post({ type: 'hyperclaude:breakevery', minutes: Number(b.dataset.every) }); });
    on('feed', () => {
      const f = state.feeds || { on: false, sites: [] };
      state.feeds = { on: !f.on, sites: f.sites.length ? f.sites : ['youtube'] };
      post({ type: 'hyperclaude:feeds', on: state.feeds.on, sites: state.feeds.sites });
      renderPop(); again('feed');
    });
    sheet.querySelectorAll('[data-feed]').forEach((b) => {
      b.onclick = () => {
        const f = state.feeds;
        const sites = f.sites.includes(b.dataset.feed) ? f.sites.filter((x) => x !== b.dataset.feed) : f.sites.concat(b.dataset.feed);
        if (!sites.length) return; // at least one feed while the switch is on
        state.feeds = { on: true, sites: FEEDS.map((x) => x[0]).filter((x) => sites.includes(x)) };
        post({ type: 'hyperclaude:feeds', on: true, sites: state.feeds.sites });
        renderPop();
      };
    });
    on('feednow', () => send('feednow'));
    on('settings', () => { send('settings'); setOpen(null); });
    on('allsettings', () => send('allsettings'));
    on('github', () => send('github'));
  }

  // ---- the login switcher: one row per login, click to move this chat to it ----
  function renderMenu() {
    if (open !== 'menu' || !state) return;
    let h = '';
    for (const l of state.logins) {
      const m = primary(l);
      const cur = l.name === state.chat;
      const right = signedOut(l) ? 'Sign in' : out(l) ? (m ? m.percent + '% · used up' : 'Used up') : m ? m.percent + '%' : l.meters && !l.meters.length ? 'No limits' : '';
      h += '<button type="button" class="opt' + (cur ? ' cur' : '') + '" data-login="' + esc(l.name) + '" title="' + esc(cur ? 'This chat runs on ' + l.name : signedOut(l) ? 'Sign in to ' + l.name : 'Move this chat to ' + l.name) + '">' +
        '<span class="sq ' + sqClass(l) + '"></span><span class="who2"><span class="nm">' + esc(l.name) + '</span><span class="em">' + esc(l.email || l.configDir) + '</span></span>' +
        '<span class="right' + (out(l) && !signedOut(l) ? ' bad' : '') + '">' + esc(right) + '</span></button>';
    }
    if (!state.logins.length) h += '<p class="note pad">No logins yet.</p>';
    h += '<hr><div class="foot"><button type="button" class="link" data-act="add">+ Add a login</button><button type="button" class="link" data-act="details">Usage details</button></div>' + extras();
    menu.innerHTML = h;
    wireExtras(menu);
    menu.querySelectorAll('[data-login]').forEach((b) => {
      b.onclick = () => {
        const l = state.logins.find((x) => x.name === b.dataset.login);
        if (l && l.name !== state.chat) send(signedOut(l) ? 'signin' : 'use', l.name);
        setOpen(null);
      };
    });
    menu.querySelector('[data-act="add"]').onclick = () => { send('add'); setOpen(null); };
    menu.querySelector('[data-act="details"]').onclick = () => setOpen('pop');
  }

  // ---- the popover: Accounts & Usage ----
  function renderPop() {
    if (open !== 'pop' || !state) return;
    const logins = state.logins;
    if (!logins.length) {
      pop.innerHTML = '<p class="note">No logins yet.</p><div class="actions"><button class="btn" data-act="add" type="button">Add a login</button></div>' + extras();
      pop.querySelector('[data-act]').onclick = () => send('add');
      wireExtras(pop);
      return;
    }
    const withOverview = logins.length >= 3;
    if (!userPicked || !(logins.some((l) => l.name === selected) || (selected === ALL && withOverview))) selected = state.chat;
    if (!logins.some((l) => l.name === selected) && selected !== ALL) selected = logins[0].name;
    const pick = (name) => { selected = name; userPicked = true; renderPop(); };

    let h = '<div class="top">';
    if (logins.length > 4) {
      const label = (l) => l.name + (l.name === state.chat ? '  (this chat)' : '') + (primary(l) ? '  ·  ' + primary(l).percent + '%' : '') +
        (out(l) ? '  ·  used up' : '') + (signedOut(l) ? '  ·  not signed in' : '');
      h += '<select aria-label="Login"><option value="' + ALL + '"' + (selected === ALL ? ' selected' : '') + '>All logins (' + logins.length + ')</option>' +
        logins.map((l) => '<option value="' + esc(l.name) + '"' + (l.name === selected ? ' selected' : '') + '>' + esc(label(l)) + '</option>').join('') + '</select>';
    } else {
      const tab = (name, text, sq, title) => '<button type="button" class="tab' + (name === selected ? ' sel' : '') + '" data-tab="' + esc(name) + '" title="' + esc(title) +
        '" aria-pressed="' + (name === selected) + '">' + (sq == null ? '' : '<span class="sq ' + sq + '"></span>') + esc(text) + '</button>';
      h += '<div class="tabs">' + (withOverview ? tab(ALL, 'All', null, 'All logins') : '') +
        logins.map((l) => tab(l.name, l.name, l.name === state.chat || sqClass(l) ? sqClass(l) : null, l.email || l.configDir)).join('') + '</div>';
    }
    h += '<button type="button" class="link" data-act="add" title="Add a login">+ Add</button></div>';

    if (selected === ALL) {
      // A plan can have one weekly limit of its own for a model (for example Fable); show whichever each login has.
      const scoped = (l) => (l.meters || []).find((m) => m.kind === 'weekly_scoped') || meter(l, /^week \((?!all models)/i);
      const named = logins.map(scoped).find(Boolean);
      const scopedName = named ? (/\(([^)]+)\)/.exec(named.label) || [])[1] || 'Model' : 'Model';
      h += '<div class="ov"><div class="ovh"><span></span><span>Login</span><span>Session</span><span>Week</span><span>' + esc(scopedName) + '</span></div>';
      const mini = (m) => (m ? '<span class="mini" title="' + esc(m.label + ': ' + m.percent + '%' + (detail(m) ? ', ' + detail(m) : '')) + '">' + esc(m.percent) + '%' + cells(m.percent, 8) + '</span>' : '<span class="none">–</span>');
      for (const l of logins) {
        const sub = signedOut(l) ? 'not signed in' : out(l) ? 'used up' : l.email || '';
        const noMeters = l.loggedIn && l.meters && !l.meters.length;
        const credits = !meter(l, /session/i) && !meter(l, /week/i) ? (l.meters || []).find((m) => m.kind === 'credits' || /credit/i.test(m.label)) : null;
        h += '<button type="button" class="ovr" data-tab="' + esc(l.name) + '"><span class="sq ' + (sqClass(l) || (l.name === state.chat ? '' : 'hollow')) + '"></span>' +
          '<span class="who2"><span class="nm">' + esc(l.name) + (l.name === state.chat ? ' <span class="pill sm">' + (VIEW ? 'in use' : 'this chat') + '</span>' : '') + '</span><span class="em">' + esc(sub) + '</span></span>' +
          (noMeters ? '<span class="none span3">no limits</span>' : credits ? '<span class="mini span3" title="' + esc(credits.label + ': ' + credits.percent + '%') + '">' +
            esc(credits.percent + '% of credits' + (credits.note ? ' · ' + credits.note : '')) + cells(credits.percent, 24) + '</span>' : mini(meter(l, /session/i)) + mini(meter(l, /all models|^week$/i)) +
            (l.meters && l.meters.length ? (scoped(l) ? mini(scoped(l)) : '<span class="none">Unavailable</span>') : mini(null))) + '</button>';
      }
      h += '</div><div class="actions"><span class="sub">' + (state.loading ? 'Refreshing…' : 'Click a login for details') + '</span><span class="grow"></span>' + refreshBtn() + '</div>';
    } else {
      const l = logins.find((x) => x.name === selected);
      const rmBtn = logins.length > 1 ? '<button type="button" class="rm" data-act="remove" title="Take this login off HyperClaude. Its Claude Code folder and sign-in are kept.">Remove</button>' : '';
      const row = (k, v) => (v ? '<span class="k">' + esc(k) + '</span><span class="v" title="' + esc(v) + '">' + esc(v) + '</span>' : '');
      if (signedOut(l)) {
        h += '<h3>Account' + rmBtn + '</h3><p class="note">Not signed in (' + esc(l.configDir) + ').</p><div class="actions"><button type="button" class="btn" data-act="signin">Sign in</button></div>';
      } else {
        h += '<h3>Account' + rmBtn + '</h3><div class="kv">' + row('Sign-in', l.signIn) + row('Email', l.email) + row('Organization', l.org) + row('Plan', l.plan) + '</div><h3>Usage</h3>';
        if (l.meters && l.meters.length) {
          for (const m of l.meters) {
            h += '<div class="meter"><div class="row"><span>' + esc(m.label) + '</span><b>' + esc(m.percent) + '%</b></div>' + cells(m.percent, 30) +
              (m.note ? '<div class="sub">' + esc(m.note) + '</div>' : '') + (m.resets ? '<div class="sub">Resets ' + esc(m.resets) + '</div>' : '') + '</div>';
          }
        } else h += '<p class="note">' + esc(l.usageNote || (state.loading ? 'Loading usage…' : 'Usage not loaded yet.')) + '</p>';
        if (l.limit) h += '<div class="alert">Hit a limit: ' + esc(l.limit) + '</div>';
        h += '<div class="actions">' + (l.name === state.chat ? '<span class="pill">' + (VIEW ? 'In use' : 'This chat') + '</span>'
          : '<button type="button" class="btn" data-act="use"' + (VIEW ? ' title="New Claude Code chats use this login"' : '') + '>' + (VIEW ? 'Use for new chats' : 'Use this login') + '</button>') +
          '<span class="grow"></span><span class="sub">' + (state.loading ? 'Refreshing…' : esc(ago(l.fetchedAt))) + '</span>' + refreshBtn() + '</div>';
      }
    }
    pop.innerHTML = h + extras();
    wireExtras(pop);
    const sel = pop.querySelector('select');
    if (sel) sel.onchange = () => pick(sel.value);
    pop.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => pick(b.dataset.tab); });
    pop.querySelectorAll('[data-act]').forEach((b) => {
      b.onclick = () => { send(b.dataset.act, selected === ALL ? undefined : selected); if (b.dataset.act !== 'refresh' && !VIEW) setOpen(null); };
    });
  }

  // ---- typing a message for the person (used to carry on after a login hits its limit) ----
  function sendPrompt(text, tries) {
    const box = document.querySelector('[class*="inputContainer_"] [contenteditable="true"], [class*="inputContainer_"] [contenteditable="plaintext-only"], [class*="inputContainer_"] textarea');
    if (!box) { if (tries > 0) setTimeout(() => sendPrompt(text, tries - 1), 400); else post({ type: 'hyperclaude:sent', ok: false, reason: 'no chat box' }); return; }
    if ((box.value || box.innerText || '').trim()) { post({ type: 'hyperclaude:sent', ok: false, reason: 'the chat box has a draft in it' }); return; }
    box.focus();
    const typed = document.execCommand('insertText', false, text);
    setTimeout(() => {
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      post({ type: 'hyperclaude:sent', ok: Boolean(typed) });
    }, 300);
  }

  // ---- messages from the extension. Caught first and stopped, so Claude Code's page never sees them. ----
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || typeof d.type !== 'string' || d.type.indexOf('hyperclaude:') !== 0) return;
    e.stopImmediatePropagation();
    if (d.token !== TOKEN) return;
    if (d.type === 'hyperclaude:state') {
      const before = state && state.chat;
      state = d.state;
      if (before !== state.chat) userPicked = false;
      renderBar();
      renderMenu();
      renderPop();
    } else if (d.type === 'hyperclaude:send') sendPrompt(String(d.text || ''), 12);
  }, true);

  // ---- keeping the bar on top of the chat box. Claude Code redraws its page, so check after every change. ----
  let told = false;
  let queued = false;
  let anchored = null;
  function mount() {
    queued = false;
    if (anchored && anchored.isConnected && host.nextSibling === anchored) return; // still in place: the usual case
    const box = document.querySelector('[class*="chatContainer_"] > [class*="inputContainer_"]');
    if (!box) return;
    // The chat box itself is the part of `box` that holds the form; the bar goes straight above it.
    let anchor = box.querySelector('form');
    while (anchor && anchor.parentNode !== box) anchor = anchor.parentNode;
    if (anchor) { if (host.parentNode !== box || host.nextSibling !== anchor) box.insertBefore(host, anchor); }
    else if (host.parentNode !== box) box.insertBefore(host, box.firstChild);
    anchored = anchor;
    if (!told) { told = true; post({ type: 'hyperclaude:mounted' }); }
  }
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(mount); } };
  const start = () => {
    if (VIEW) { document.body.appendChild(host); open = 'pop'; renderPop(); post({ type: 'hyperclaude:ready' }); return; }
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
    renderBar();
    mount();
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  setInterval(renderPop, 60000); // keeps "n min ago" fresh
})();
