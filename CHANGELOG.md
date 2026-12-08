# Changelog

## 1.0.0

First release.

- A bar attached to the top of the Claude Code chat box: the chat's login, its usage, a link to
  the project on GitHub, and Accounts & Usage for every login (session, weekly, per-model limits
  and monthly usage credits).
- Move a chat to another login in place, with its conversation.
- Auto-continue: when a chat hits its usage limit, it carries on with the next login that has room.
- Keep model and effort: a chat keeps its model and effort level when it moves to another login.
- Chats that were already open when VS Code started get the bar too.
- A login that is used up shows in red.
- Break reminder: every 45 minutes by default, the bar turns blue and asks you to take a break and drink water.
- While Claude works: optionally open YouTube Shorts, TikTok, Instagram Reels and Xiaohongshu side by side in your browser. Off by default.
- HyperClaude's own panel on the left bar, and Remove for a login.
- `hyperclaude` command for terminal sessions that switch logins on a limit.
