# 0003. Claude apps reach mail through an opt-in local connector

Status: proposed

## Context

Users want Claude Desktop and Claude Code to search and read their mail, and sometimes act on it. The Model Context Protocol (MCP) lets WinMail offer tools those apps can call. This is a new way for message content to leave the PC: the Claude app sends what it reads to Anthropic as part of the conversation. Unlike the features in ADR 0001, it doesn't use the user's saved API key, and Claude, not the user, decides which messages to read.

Options considered:

- **No MCP server.** Rejected: users then copy and paste mail into Claude, which sends more than the connector would and leaves no record.
- **A standalone server that reads the Cache file and logs in to IMAP itself.** Rejected: credentials are encrypted with Electron's `safeStorage`, the Cache is partial and disposable, and a second IMAP client fights the app's connections and locks.
- **A server in WinMail's main process, reached through a local stdio bridge and a named pipe.** Chosen.

## Decision

- The Claude connector is a Content opt-in (ADR 0001), off by default. While it is off, the server refuses every tool call; the setup buttons being hidden is not treated as enough.
- Tools that change mail need a second switch, also off by default. Sending, deleting for good, unsubscribing and account or settings changes are never offered: mail is untrusted input and may try to instruct Claude.
- The user chooses which accounts the connector can see.
- The server is reachable only on this PC (a named pipe plus a per-start token readable only by the user), never over the network.
- WinMail shows when a Claude app is connected and keeps a list of what it read or changed.

## Consequences

- ADR 0001's rule "the UI shows a visible marker whenever content is sent" is met by the connected marker and the activity list, since WinMail doesn't see the Claude app's own requests.
- The connector needs no API key, so the Claude settings page shows it even when no key is saved.
- Held mail rules, account scope and size caps are applied by the server itself, not by the renderer.
- The bridge runs WinMail's executable in Node mode. Turning off Electron's RunAsNode fuse would break it unless the `--mcp` fallback is in place.
