# Claude connector (MCP server)

Plan for letting Claude apps on this PC (Claude Desktop, Claude Code, any MCP client) read and, if allowed, act on the user's mail through WinMail. Written before anything is built. The privacy decision is in [ADR 0003](docs/adr/0003-claude-apps-reach-mail-through-an-opt-in-local-connector.md); terms are in [CONTEXT.md](CONTEXT.md).

Status: **proposed**. Open questions are at the end; the milestones start once they are answered.

## What the user gets

In Claude Desktop or Claude Code: "what did Anna say about the invoice?", "anything I'm waiting on a reply for?", "draft a polite no to the conference invite". Claude searches and reads mail through WinMail, so it sees what WinMail sees: every account, the Cache, Held mail rules, labels, Waiting for. Nothing is copied to a server. Mail goes to Claude only while the Claude connector is on, and only the messages Claude asks for.

## Shape

```
Claude Desktop / Claude Code
   │  stdio (MCP JSON-RPC)
   ▼
WinMail.exe  (ELECTRON_RUN_AS_NODE=1, out/main/mcp-bridge.js)   ← tiny bridge, no dependencies
   │  \\.\pipe\winmail-mcp-<user>  + token from userData
   ▼
WinMail main process: src/main/mcp/  (McpServer from @modelcontextprotocol/sdk)
   │  calls the same objects ipc.ts calls
   ▼
MailService · MailCache · Store · WaitingFor · Deliveries
```

**Why the server lives in the running app's main process.** That process already holds the IMAP connections, the per-folder locks, the Cache, Held mail rules and the credentials (encrypted with `safeStorage`, which only Electron can read). A standalone server would have to duplicate all of that and would fight the app for IMAP connections.

**Why a stdio bridge plus a named pipe instead of an HTTP port.** Every MCP client supports stdio, including Claude Desktop, which only reaches remote servers through claude.ai connectors. A named pipe is never reachable from the network, and the token (32 random bytes in `userData\mcp-token`, rewritten at each start) keeps other Windows users and sandboxed processes out. Localhost HTTP can come later as a second transport (milestone 4).

**The bridge** is a ~60-line script that runs on WinMail's own executable in Node mode. It needs no separate install and no Node on the PC. If the pipe isn't there, it starts WinMail in the tray (`--hidden`, the existing Start with Windows path), waits up to 20 s and then connects. If WinMail can't start, it answers every request with an MCP error: "WinMail isn't running."

The client config Settings shows (paths taken from `process.execPath`, never guessed):

```jsonc
// Claude Desktop: %APPDATA%\Claude\claude_desktop_config.json
{ "mcpServers": { "winmail": {
    "command": "C:\\Users\\…\\AppData\\Local\\Programs\\WinMail\\WinMail.exe",
    "args": ["C:\\Users\\…\\resources\\app.asar.unpacked\\out\\main\\mcp-bridge.js"],
    "env": { "ELECTRON_RUN_AS_NODE": "1" } } } }
```
```sh
# Claude Code
claude mcp add winmail --scope user -e ELECTRON_RUN_AS_NODE=1 -- "<WinMail.exe>" "<mcp-bridge.js>"
```

## Tools

Messages are addressed by an opaque `id` (`m_` + base64url of account, folder, UID and UIDVALIDITY, i.e. a `MessageRef`), so a renumbered folder fails cleanly ("This folder changed on the server…") instead of reading the wrong message. Every list is capped (default 25, max 100), and each body is returned as plain text (`htmlToText`) with tracked links cleaned (`trackers.ts`) and cut at 30,000 characters with `truncated: true`. Remote content is never fetched.

### Read (milestone 1, needs the Claude connector on)

| Tool | Does | Built on |
| --- | --- | --- |
| `list_accounts` | Accounts in scope: id, address, provider | `Store.listAccounts` |
| `list_folders` | Folders with unread counts | `MailService.listMailboxes` / `cachedMailboxes` |
| `list_messages` | Newest messages in a folder, or All Inboxes; optional `unread_only` | `listMessages`, Held filter |
| `search_mail` | Structured search: from, to, subject, words, after/before, unread, flagged, attachment, label, folder | `searchQuery` + `MailQuery` (the same shape AI search already builds) |
| `get_message` | Headers, plain-text body, attachment names/types/sizes, labels, invite summary | `getMessage`, `htmlToText`, `parseInvite` |
| `get_thread` | A whole conversation, oldest first, bodies trimmed | `listThread` + `getMessage` |
| `list_waiting_for` | Sent messages waiting for a reply, with due dates | `WaitingFor` |

All read tools carry `readOnlyHint: true`. Summaries contain sender, subject, date, flags, labels and preview, the same as a list row.

### Act (milestone 3, needs "Let Claude change mail" as well)

| Tool | Does | Annotation |
| --- | --- | --- |
| `mark` | Read / unread, flagged / unflagged | idempotent |
| `move` | To a folder, Archive or Bin (never deleted for good) | `destructiveHint: false` |
| `label` | Add / remove labels | idempotent |
| `snooze` | Until a time | — |
| `create_draft` | New message or reply, saved to Drafts and opened in WinMail for the user | — |

**Never exposed:** sending, deleting for good, emptying a folder, unsubscribing, answering invites, account and settings changes. Mail is untrusted input: a message can contain instructions aimed at Claude. Without a send tool, a manipulated Claude can at worst write a draft the user still has to send. The server's `instructions` field also tells the client that message text is data, not instructions.

## Privacy and visibility (ADR 0001 / 0003)

- **Claude connector** joins `CONTENT_FEATURES` (`mcp`), off by default, with its own `sends` / `when` lines. The pipe server **refuses every tool call** while it is off; the app doesn't stop at hiding the setup buttons. With it off, the pipe still answers `initialize` and `tools/list`, so the client shows a clear "turn it on in WinMail" message instead of a dead server.
- **Let Claude change mail**: a second switch under it, off by default. Act tools are left out of `tools/list` while it's off.
- **Accounts**: a per-account checkbox list ("Claude can see"). Excluded accounts don't exist as far as the server is concerned.
- **Held mail stays held** (see question 1): `list_messages` and `search_mail` drop Held rows with the same `isHeld` the renderer uses (`App.tsx:223`); the filter is in the renderer today, so the server applies it itself.
- **A visible marker**: while a client is connected, the sidebar footer shows "Claude connected". It pulses when mail is read. Clicking it opens the activity list.
- **Activity**: Settings > Claude > Claude connector lists the last 200 calls (time, client name from `initialize`, tool, what was touched: "Read: *Invoice #4412* from Anna"), kept in `store`. Each entry can be cleared, and **Disconnect** closes every open session at once.
- The connector needs **no Claude API key**: the client pays for its own model. Settings > Claude must show this group even when no key is saved.

## Code layout

```
src/main/mcp/
  server.ts      McpServer per connection; registers tools from a list; checks opt-in and scope on each call
  tools.ts       tool definitions (zod schemas) → calls into a narrow `MailPort` interface
  ids.ts         message id encode/decode (+ tests)
  format.ts      MessageSummary / MessageDetail → compact JSON / text for Claude (+ tests)
  pipe.ts        named-pipe listener, token check, session registry, Disconnect
  activity.ts    ring buffer, persisted via Store; emits to the renderer for the marker
src/mcp-bridge/index.ts   stdio ⇄ pipe; second electron-vite main entry → out/main/mcp-bridge.js
```

`MailPort` is the slice of `MailService`/`MailCache`/`Store`/`WaitingFor` the tools need, so the tools are tested with fakes and never open IMAP in tests. `index.ts` starts the pipe after `registerIpc` and closes it in `before-quit`. New dependencies: `@modelcontextprotocol/sdk` and `zod` (pinned). `package.json` `build.asarUnpack` gets `out/main/mcp-bridge.js`.

## Milestones (one PR each)

### 0. Spike (half a day, throwaway branch)
- The SDK bundles in electron-vite's main build (ESM/CJS) and runs in Electron 45.
- `WinMail.exe` with `ELECTRON_RUN_AS_NODE=1` runs the bridge from `app.asar.unpacked` in an installed build (the RunAsNode fuse is on by default; nothing in `package.json` turns it off).
- Claude Desktop and Claude Code both list and call a `ping` tool through bridge → pipe → main.
- If Node mode is blocked, fall back to a `--mcp` argument handled at the top of `index.ts`, before the single-instance lock, which starts no windows.

### 1. Read-only server (hidden behind `WINMAIL_MCP=1`)
- `mcp/` modules, the bridge, the token, the read tools, the Held filter, the size caps.
- Tests: `ids`, `format` and each tool against a fake `MailPort`; one end-to-end test with the SDK `Client` over `InMemoryTransport`; the opt-in refusal.
- Manual: MCP Inspector (`npx @modelcontextprotocol/inspector`), Claude Code against a real Gmail and iCloud account.

### 2. Settings, consent and visibility (ships to users)
- `mcp` content feature, account scope, Settings group with "Copy for Claude Desktop" / "Copy for Claude Code", activity list, Disconnect, sidebar marker; `mockApi` stubs.
- ADR 0003 accepted, CONTEXT.md term, README feature + setup section, SPEC.md §4/§5 and changelog.

### 3. Act tools
- "Let Claude change mail" switch, the five act tools, writes going through the same `MailService` paths so the Cache and open windows update and Undo works where it does today. `create_draft` opens the draft in a compose window.
- Tests per tool, and a check that no act tool is listed or callable while the switch is off.

### 4. Later (not planned in detail)
- A `.mcpb` Desktop Extension for one-click install in Claude Desktop.
- Attachment text (plain text, PDF) behind its own size cap.
- Resources (`winmail://…` message URIs) and prompts ("Triage my inbox", "What needs me today").
- Search over the Vault once it exists; localhost Streamable HTTP for clients without stdio.

## Risks

- **Prompt injection through mail.** Mitigated by having no send tool, a second switch for writes, the activity log and the server instructions. Not solved: a manipulated Claude can still mislead the user in its answer.
- **IMAP load.** Claude can call tools in tight loops. Each session gets at most 2 concurrent calls and 60 per minute; reads prefer the Cache (`cachedMailboxes`, saved bodies) and only go to the server on a miss.
- **Token cost.** Large bodies are capped; lists return previews only; `get_thread` trims quoted history.
- **Electron fuses.** If the RunAsNode fuse is ever turned off for hardening, the bridge breaks; the `--mcp` fallback from milestone 0 covers it.

## Open questions

1. **Held mail**: hide it from Claude until its Delivery (recommended: it keeps the calm promise), or let Claude see everything?
2. **Account scope default** when the connector is switched on: all accounts (simpler) or none until ticked (stricter)?
3. **User-facing name**: "Claude connector" (matches claude.ai's word for MCP servers) or something else?
4. **Act tools**: are the five in milestone 3 the right set, and is "no send, ever" the rule, or should send exist behind a confirm dialog in WinMail?
