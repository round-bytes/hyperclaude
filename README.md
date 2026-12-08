# HyperClaude

Use several Claude Code logins in VS Code, and keep working when one runs out.

HyperClaude adds a small bar to the top of the Claude Code chat box. It shows which login the chat
runs on and how much of that login's usage is left. Click it to move the chat to another login,
conversation included. When a chat hits its usage limit, HyperClaude moves it to a login that still
has room and tells Claude to carry on.

> HyperClaude is an independent project by [Round Bytes](https://github.com/round-bytes). It is not
> made by, affiliated with, or endorsed by Anthropic. It works alongside the official
> [Claude Code extension](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code),
> which you need to install too.

## Contents

- [What it does](#what-it-does)
- [Requirements](#requirements)
- [Install](#install)
- [Getting started](#getting-started)
- [Using it](#using-it)
- [Logins](#logins)
- [Settings](#settings)
- [Commands](#commands)
- [Terminal mode](#terminal-mode)
- [How it works](#how-it-works)
- [What it reads, writes and sends](#what-it-reads-writes-and-sends)
- [Platform support](#platform-support)
- [Limitations](#limitations)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Trademarks](#trademarks)
- [License](#license)

## What it does

| Feature | In short |
|---|---|
| **Bar on the chat box** | The chat's login, its usage, a GitHub link and a profile button, attached to the top of the Claude Code chat box. |
| **Accounts & Usage** | Every login's account, plan and usage: session, weekly and per-model limits with reset times, and monthly usage credits. Includes logins you aren't using. |
| **Move a chat to another login** | Click the login, pick another one. The chat moves in place and keeps its conversation. |
| **Auto-continue** | When a chat hits its usage limit, it moves to the next login with room and carries on. On by default. |
| **Keep model and effort** | A chat keeps its model and effort level when it moves. On by default. |
| **Used-up logins in red** | A login that can't take another message is marked red, and auto-continue skips it. |
| **Break reminder** | Every 45 minutes the bar turns blue and asks you to take a break and drink water. On by default. |
| **While Claude works** | Optionally opens short-video feeds in your browser while Claude works on a long answer. Off by default. |
| **Left-bar panel** | HyperClaude's own panel, with Accounts & Usage and every switch. Works even if the bar can't be added. |
| **Terminal mode** | A `hyperclaude` command that runs Claude Code in a terminal and switches logins on a limit. |

## Requirements

- VS Code 1.94 or newer.
- The official Claude Code extension, signed in to at least one account.
- A second Claude Code login if you want switching and auto-continue to do anything. With one
  login you still get the usage bar and the break reminder.

## Install

In VS Code, open the Extensions view, search for **HyperClaude** (by Round Bytes) and install it.
Or from a terminal:

```bash
code --install-extension roundbytes.hyperclaude
```

To install a build from this repository instead:

```bash
git clone https://github.com/round-bytes/hyperclaude.git
cd hyperclaude
npm run package
code --install-extension hyperclaude-1.0.0.vsix
```

## Getting started

1. **Open a Claude Code chat.** The bar appears above the chat box. A chat that was already open
   gets it within a few seconds, once Claude isn't answering in it.
2. **Add a second login.** Click the login name on the bar, then **+ Add a login**. Give it a name
   (for example `work`) and accept the suggested folder. A terminal opens with Claude Code's
   sign-in; sign in with the other account.
3. **Switch.** Click the login name again and pick the other login. The chat reloads on it and the
   conversation is still there.

That's all the setup. Auto-continue is already on.

## Using it

### The bar

| Part | What it shows | Click |
|---|---|---|
| Login pill (left) | The login this chat runs on. A green dot means it has room, red means used up, grey means signed out. | Opens the login switcher. |
| Usage (middle) | Session usage for a subscription plan, or credits for a login that runs on monthly usage credits. | — |
| GitHub chip | A link to this project, with its star count. | Opens the repository. |
| Profile button (right) | — | Opens Accounts & Usage. |

Each chat's bar shows the login that chat is really on. Different chats can be on different logins.

### Moving a chat

Pick a login in the switcher, or press **Use this login** in Accounts & Usage. HyperClaude copies
the conversation to that login and reloads the chat on it. New chats use that login too. If Claude
is in the middle of an answer, HyperClaude asks first, because moving stops it.

### Auto-continue

When Claude Code reports a usage limit in a chat, HyperClaude:

1. marks that login as used up,
2. picks the next login that is signed in and has room,
3. moves the chat there, in the same tab,
4. sends "You were switched to another account after a usage limit. Continue where you left off."

Turn it off with the **Auto-continue** switch in the left-bar panel. With it off you get a
notification with a **Continue on …** button instead. `hyperclaude.autoSwitch` also has an `ask`
mode.

### Keep model and effort

Claude Code stores the model and effort level per login. With this on, a chat's model and effort
follow it to the login it moves to. If that login doesn't have the model, it gets its own settings
back and the chat continues on those.

Permission mode, plugins, skills, MCP servers and hooks are never copied between logins.

### Break reminder

Every 45 minutes the bar turns blue, its pixels flash, and "TAKE A BREAK · DRINK WATER NOW" scrolls
across it until you press **Done**. Pressing Done in one window clears it in all of them. Choose 30,
45, 60 or 90 minutes in the panel, or any interval of 5 minutes or more in settings. Time with VS
Code closed counts as a break.

### While Claude works

Off by default. Pick any of YouTube Shorts, TikTok, Instagram Reels and Xiaohongshu in the panel.
When Claude has been working on an answer for 10 seconds, they open in your default browser. Later
long answers bring the same windows back to the front. **Open now** opens them straight away.

On macOS with Chrome, Brave, Edge or Safari, each feed gets its own window, side by side across the
screen; macOS asks once to let VS Code control the browser. Elsewhere they open as ordinary tabs,
at most every 15 minutes.

### The left-bar panel

HyperClaude's icon on the left bar opens Accounts & Usage as a full panel, with all the switches
and a link to its VS Code settings. **More settings** on the bar opens the same panel.

## Logins

A login is a Claude Code config folder:

| Login | Folder |
|---|---|
| Your normal one | `~/.claude` |
| Any extra one | for example `~/.claude_work` |

On first run HyperClaude finds your `~/.claude*` folders and lists them in
`~/.hyperclaude/profiles.json`:

```json
{ "profiles": [
  { "name": "personal", "configDir": "~/.claude" },
  { "name": "work", "configDir": "~/.claude_work" }
] }
```

- **Add:** **+ Add a login** creates the folder and opens Claude Code's sign-in in a terminal.
- **Remove:** **Remove** in a login's Accounts & Usage takes it off HyperClaude's list. Its Claude
  Code folder, sign-in and chats are kept.
- **Edit by hand:** run **HyperClaude: Edit Profiles File**. The order in the file is the order
  auto-continue tries logins in.

**API-key logins.** Put the key in that login's own Claude Code settings, not in `profiles.json`.
For example, keep it in the macOS Keychain and add this to `~/.claude_api/settings.json`:

```json
{ "apiKeyHelper": "security find-generic-password -s claude-api-key -w" }
```

**Extra environment variables.** A profile can have an `env` object. HyperClaude writes those into
VS Code's `claudeCode.environmentVariables` setting. Settings Sync copies that setting to your
other machines, so HyperClaude skips any variable whose name looks like a secret (`KEY`, `TOKEN`,
`SECRET`, `PASSWORD`, `CREDENTIAL`).

## Settings

| Setting | Default | What it does |
|---|---|---|
| `hyperclaude.chatBar` | `true` | Show the bar above the Claude Code chat box. Reload the window after changing it. |
| `hyperclaude.autoSwitch` | `auto` | What to do on a usage limit: `auto`, `ask` or `off`. The Auto-continue switch sets `auto` or `off`. |
| `hyperclaude.keepSetup` | `true` | Keep a chat's model and effort level when it moves to another login. |
| `hyperclaude.controlClaudePanel` | `true` | Let HyperClaude change which login Claude Code uses. With it off, HyperClaude can't move chats. |
| `hyperclaude.usageRefreshMinutes` | `5` | How often usage is refreshed while a chat is open. |
| `hyperclaude.statusBar` | `auto` | Show the login in VS Code's status bar: `auto` (only when no chat shows the bar), `always` or `never`. |
| `hyperclaude.githubLink` | `true` | Show the GitHub link and star count. Turning it off also stops the star-count request. |
| `hyperclaude.breakReminder` | `true` | Remind you to take a break and drink water. |
| `hyperclaude.breakMinutes` | `45` | Minutes between break reminders (5 or more). |
| `hyperclaude.whileWaiting` | `false` | Open short-video feeds in your browser while Claude works. |
| `hyperclaude.feeds` | `["youtube"]` | Which feeds: `youtube`, `tiktok`, `instagram`, `xiaohongshu`. |

## Commands

Run these from the Command Palette, under **HyperClaude**:

| Command | What it does |
|---|---|
| Switch Login | Pick the login for new chats. |
| Refresh Usage | Read every login's account and usage again. |
| Add a Login | Create a login and sign in. |
| Start Claude in Terminal (Auto-Switch) | Run `hyperclaude run` in a VS Code terminal. |
| Clear Limit Flags | Forget that logins hit their limit. |
| Edit Profiles File | Open `~/.hyperclaude/profiles.json`. |
| Show Log | Open HyperClaude's log, with the state of each login and open chat. |

## Terminal mode

The same switching for `claude` in a terminal. From a clone:

```bash
npm install -g .           # installs the `hyperclaude` command
hyperclaude init           # list the ~/.claude* folders found as logins
hyperclaude status         # each login's account, last known usage and limit state
hyperclaude run            # Claude Code on the active login; switches on a limit
hyperclaude run -p work -- --model opus      # a named login, with arguments for claude
hyperclaude use work       # set the active login (shared with the extension)
hyperclaude handoff ID --from personal --to work   # copy one conversation across
hyperclaude clear [NAME]   # forget that a login hit its limit
```

`hyperclaude status` shows usage from what Claude Code last reported. To record it, set
HyperClaude's status line in each login's `settings.json` (use the path of your clone):

```json
{ "statusLine": { "type": "command", "command": "node /path/to/hyperclaude/src/statusline.js" } }
```

## How it works

| Piece | How |
|---|---|
| **The bar** | Claude Code's chat is a webview that belongs to Anthropic's extension. Both extensions run in the same VS Code extension host, so HyperClaude wraps the shared webview class and adds its own script to Claude Code's chat page as the page is built. No files are changed, on disk or in Claude Code. The bar lives in a shadow root, so its styles and Claude Code's don't touch. |
| **Starting early** | HyperClaude starts with VS Code (`"activationEvents": ["*"]`) so it is ready when Claude Code builds a chat page. A chat VS Code restored before that gets the bar once Claude isn't answering in it: HyperClaude reloads that page and Claude Code reopens the same conversation. |
| **Usage** | Starts `claude` for each login and sends the `get_usage` request the Claude Code panel itself uses. It returns plan limits and usage credits. No model tokens are used. If it isn't answered, HyperClaude falls back to the text of Claude Code's `/usage` command. |
| **Switching** | Sets `CLAUDE_CONFIG_DIR` in Claude Code's `claudeCode.environmentVariables` setting, keeping your other entries. The default `~/.claude` login needs the variable unset, so it is removed for that one. Claude Code picks a chat's login when the chat starts, so HyperClaude copies the conversation into the new login under the same ID and reloads that chat's page. Moves run one at a time. |
| **Spotting a limit** | Watches the conversation files Claude Code writes (`<config>/projects/<folder>/<id>.jsonl`) for its usage-limit error. A short rate-limit throttle, which Claude Code retries by itself, doesn't count. Only conversations open in a Claude Code chat are moved. |
| **Continuing** | Moves the chat as above, then types the "continue" message into its chat box. If the chat box already has a draft, it leaves the draft alone and tells you instead. |

## What it reads, writes and sends

HyperClaude has no server and no telemetry.

**Reads**
- Each login's Claude Code folder: conversation files (to spot limits and copy a conversation),
  and `settings.json` (model and effort).
- The output of `claude auth status` and the `get_usage` request, for each login.

**Writes**
- `~/.hyperclaude/`: your list of logins and HyperClaude's own state.
- VS Code's `claudeCode.environmentVariables` setting: the `CLAUDE_CONFIG_DIR` entry.
- A login's `projects/` folder: a copy of a conversation when a chat moves there. If that login
  already had an older copy, the older one is kept beside it as `<id>.jsonl.hyperclaude-backup`.
- A login's `settings.json`: the `model`, `effortLevel` and per-model effort values, only when
  **Keep model and effort** is on.

**Sends over the network**
- One request to GitHub's public API for this repository's star count, at most every six hours.
  Nothing about you or your work is in it. `hyperclaude.githubLink` turns it off.
- Everything else goes through Claude Code itself, as it would without HyperClaude.

## Platform support

| System | Status |
|---|---|
| **macOS** | Built and tested here, including a real usage limit and the side-by-side feed windows. |
| **Linux** | Same code paths, not tested. Feeds open as browser tabs. |
| **Windows** | New and not yet tried on a real machine. The automated tests run on Windows in CI. Feeds open as browser tabs. Reports are welcome. |

Tested with Claude Code 2.1.337 and 2.1.339.

## Limitations

- **It relies on Claude Code's internals.** The bar depends on how Claude Code builds its chat
  page. Switching depends on `claudeCode.environmentVariables`, the conversation file format and
  Claude Code's internal messages. None of these are documented, and a Claude Code update can break
  them. If the bar can't be added, Claude Code works as normal, and the left-bar panel, the status
  bar item and **HyperClaude: Switch Login** still work.
- **A switch re-sends the conversation.** The new login reads the whole conversation again, so a
  long one uses a lot of that login's quota at once.
- **Carried settings are shared.** The model and effort written into a login apply to that login's
  other chats too.
- **Each login has its own chat history.** A conversation appears under a login once a chat has
  moved there. Conversations you never moved are listed only under the login they ran on.
- **A limit right after VS Code starts can be missed** in a chat that was already open, during the
  few seconds before it gets the bar.
- **After HyperClaude itself updates,** reload the window. Bars in chats that were open stop
  responding until you do.
- **Claude Code's log gets "Unknown message" lines.** Clicks in the bar travel over Claude Code's
  message channel, and Claude Code logs each one it doesn't recognise. They're harmless.
- **Terms.** Use logins you're allowed to use. Check your plan's terms and your organisation's
  policies before moving conversations between accounts.

## Troubleshooting

**The bar doesn't appear.**
Run **Developer: Reload Window**. Check that `hyperclaude.chatBar` is on and that the Claude Code
extension is installed. Then run **HyperClaude: Show Log**: it says whether the bar is hooked in. If
Claude Code has just updated, the bar may need an update too; please open an issue with the Claude
Code version.

**A chat won't move to another login.**
HyperClaude says why in a notification. The usual causes are `hyperclaude.controlClaudePanel`
being off, or the workspace setting `claudeCode.environmentVariables` itself, which overrides
HyperClaude.

**A login shows "not signed in".**
Open its Accounts & Usage and press **Sign in**.

**A login stays red after its limit reset.**
Press refresh in Accounts & Usage, or run **HyperClaude: Clear Limit Flags**.

**Usage says "unavailable".**
Hover it for the reason. HyperClaude needs to be able to run the `claude` command; it uses the one
in `~/.local/bin`, Homebrew's, the Claude Code extension's own copy, or whatever is on your `PATH`.

**The feed windows don't tile on macOS.**
Allow VS Code to control your browser in System Settings → Privacy & Security → Automation.

## Development

Plain JavaScript, no build step and no runtime dependencies.

```bash
npm test                                   # extension logic against a mock VS Code
node scripts/simulate-limit.cjs <folder>   # fakes a usage limit in that folder's newest chat
npm run package                            # builds the .vsix with @vscode/vsce
```

| File | What's in it |
|---|---|
| `extension/extension.js` | The extension: logins, usage, limits, moving chats, the reminder and the feeds. |
| `extension/page.js` | The bar, its sheets and the panel. Runs inside the chat page and the panel. |
| `src/lib.cjs` | Shared helpers: profiles, usage, conversation files, limit detection, state. |
| `src/cli.js` | The `hyperclaude` terminal command. |
| `src/statusline.js` | Optional status line that records usage for `hyperclaude status`. |
| `test/extension.test.cjs` | The tests. |

To try a change, run `code --extensionDevelopmentPath=/path/to/hyperclaude`, which opens a VS Code
window with your working copy loaded.

Issues and pull requests are welcome. When reporting a problem, include your OS, your VS Code and
Claude Code versions, and the output of **HyperClaude: Show Log** with anything private removed.

## Trademarks

Claude and Claude Code are trademarks of Anthropic. GitHub, YouTube, TikTok, Instagram and
Xiaohongshu are trademarks of their owners. Their names and icons are used only to identify
those services; HyperClaude isn't affiliated with or endorsed by any of them.

## License

[MIT](LICENSE)
