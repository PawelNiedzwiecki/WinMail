<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.png">
    <img src="docs/images/banner-light.png" alt="WinMail: Apple Mail-style email for Windows" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/PawelNiedzwiecki/WinMail/releases/latest"><img src="https://img.shields.io/github/v/release/PawelNiedzwiecki/WinMail?label=release&color=0a5bd3" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/platform-Windows-0a5bd3" alt="Platform: Windows">
  <a href="https://github.com/PawelNiedzwiecki/WinMail/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/PawelNiedzwiecki/WinMail/ci.yml?branch=master&label=CI" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/PawelNiedzwiecki/WinMail?color=6e6e73" alt="MIT license"></a>
</p>

<p align="center">
  <strong>An Apple Mail-style email client for Windows.</strong><br>
  Three panes, one accent colour and a calmer inbox. Your mail stays on your PC: nothing goes to Claude unless you switch it on.
</p>

<p align="center">
  <a href="https://github.com/PawelNiedzwiecki/WinMail/releases/latest/download/WinMail-Setup.exe"><img src="docs/images/download.png" alt="Download WinMail for Windows" width="240"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#accounts">Accounts</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#build-from-source">Build from source</a> ·
  <a href="#roadmap">Roadmap</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/screenshot-dark.png">
    <img src="docs/images/screenshot-light.png" alt="WinMail showing All Inboxes with the Morning brief on top and a conversation open in the reading pane" width="100%">
  </picture>
  <br>
  <sub>All Inboxes after a Delivery, with the Morning brief on top. Dark mode follows Windows.</sub>
</p>

## Why WinMail

<table>
  <tr>
    <td width="33%" valign="top">
      <strong>A calmer inbox</strong><br><br>
      Batched delivery holds new mail until set times, 09:00, 13:00 and 17:00 to start with. The Brief then says what needs you and why. VIPs still come through at once.
    </td>
    <td width="33%" valign="top">
      <strong>Private by default</strong><br><br>
      The Tracker shield removes tracking pixels and cleans tracked links. Remote images wait for you. Claude features need your own key and a switch for each one.
    </td>
    <td width="33%" valign="top">
      <strong>Mac look, Windows manners</strong><br><br>
      macOS Mail's three panes on a Windows 11 Mica sidebar, with Ctrl shortcuts, native window buttons, notifications and a place in the notification area.
    </td>
  </tr>
</table>

## Install

1. Download [**WinMail-Setup.exe**](https://github.com/PawelNiedzwiecki/WinMail/releases/latest/download/WinMail-Setup.exe). The link always points at the newest release; older versions are on the [Releases page](https://github.com/PawelNiedzwiecki/WinMail/releases).
2. Run it.

> [!NOTE]
> **"Windows protected your PC".** The installer isn't code-signed yet, so Microsoft Defender SmartScreen warns about it. This is expected for unsigned apps. Click **More info**, then **Run anyway**.
>
> Every installer is built by GitHub Actions from this repository.

Builds of the latest `master` that aren't released yet are under **Actions > Build installer > Artifacts**.

## Accounts

Add accounts from the welcome screen, the `+` in the sidebar, or Settings (<kbd>Ctrl</kbd> <kbd>,</kbd>) > Accounts.

| Provider | How to sign in |
| --- | --- |
| iCloud | App-specific password from account.apple.com |
| Google | **Sign in with Google** in your browser, or an app password from myaccount.google.com/apppasswords |
| Yahoo! | App password from Yahoo Account Security |
| Fastmail | App password from Settings > Privacy & Security |
| Other (IMAP) | Your mail password; enter IMAP and SMTP servers |
| Outlook | Not supported yet. Microsoft requires OAuth sign-in |

Credentials are verified against IMAP and SMTP before saving. Passwords and Google refresh tokens are encrypted with Electron `safeStorage` (Windows DPAPI) and stored in `%APPDATA%\winmail\winmail.json`.

<details>
<summary><strong>Adding Google accounts</strong></summary>
<br>

Click **Sign in with Google** on the welcome screen (or `+` in the sidebar, then Google). WinMail opens Google in your browser, you pick the account and allow access, and it's added. Google always shows its account picker, so you can add several accounts one after another: the confirmation offers **Add Another Google Account**. Signing in to an address that is already added signs that account in again instead of failing.

WinMail receives the answer on `http://127.0.0.1:<random port>` (PKCE), and IMAP and SMTP then log in with XOAUTH2.

Existing app-password Google accounts can switch with **Sign in with Google…** in Settings > Accounts > Server Settings. Removing a Google account revokes its token.

**"Google hasn't verified this app".** WinMail asks for full Gmail access (`https://mail.google.com/`), which Google treats as a restricted scope. Until the app passes Google's verification and security assessment, the installer's Google client shows this warning (click **Advanced**, then **Go to WinMail**) and at most 100 people can sign in through it. For more than that, or to avoid the warning, use your own client (below).

</details>

<details>
<summary><strong>Using your own Google client</strong></summary>
<br>

Releases carry a Google client, but you can use your own with no rebuild: **Settings > Accounts > Google sign-in** > **Import client_secret.json…** (or enter the client ID and secret). Accounts keep using the client they signed in through; accounts that used a client you remove need to sign in again.

To make a client:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Gmail API** and the **People API** (for contacts).
2. **Google Auth Platform > Branding**: fill in the app name and your email.
3. **Audience**: choose External. While the app is in Testing, add your Gmail addresses as test users, and Google expires refresh tokens after 7 days (Settings > Accounts > Server Settings > Sign In Again). **In production** avoids that; without verification, 100 users can sign in.
4. **Data Access**: add the scopes `https://mail.google.com/`, `.../auth/contacts.readonly` and `.../auth/contacts.other.readonly`.
5. **Clients > Create client**: type **Desktop app**. Download the JSON.

</details>

<details>
<summary><strong>Building a release with a Google client</strong></summary>
<br>

For a dev build, copy `.env.example` to `.env.local`, fill in the client ID and secret, then `yarn dev` or rebuild. For GitHub releases, add the repository secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; `.github/workflows/release.yml` builds them into the installer. A desktop app's client secret isn't confidential (Google's own guidance for installed apps), and PKCE protects the sign-in. Without these, the build has no Google client and people add their own in Settings.

</details>

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Read</strong>
      <ul>
        <li>Several accounts, one All Inboxes</li>
        <li>Conversation view and Gmail inbox tabs</li>
        <li>Push over IMAP IDLE, mail cached for offline</li>
        <li>Server search, with Gmail operators on Google</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <strong>Write</strong>
      <ul>
        <li>Docked Compose cards, several at once</li>
        <li>Inline replies, signatures and templates</li>
        <li>Undo send and Schedule send</li>
        <li>Autocomplete from Google Contacts, CardDAV and your mail</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <strong>Triage</strong>
      <ul>
        <li>Archive, delete, junk, move and snooze, all undoable</li>
        <li>Waiting for: a nudge when nobody replies</li>
        <li>Select several and act at once</li>
        <li>Optional Gmail-style shortcuts</li>
      </ul>
    </td>
    <td valign="top">
      <strong>Calm</strong>
      <ul>
        <li>Batched delivery and the Brief</li>
        <li>Newsletter magazine: one issue a day or a week</li>
        <li>Unsubscribe audit: "opened 0 of 48"</li>
        <li>A Morning brief with the replies you still wait for</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <strong>Private</strong>
      <ul>
        <li>Tracker shield for pixels and links</li>
        <li>HTML sanitised in a sandboxed frame</li>
        <li>Hover a link to see where it really goes</li>
        <li>Remote images blocked until you allow them</li>
      </ul>
    </td>
    <td valign="top">
      <strong>Claude, if you want it</strong>
      <ul>
        <li>Summarise a message, Suggest a reply</li>
        <li>AI search in plain language</li>
        <li>Your own API key; each feature has its own switch</li>
        <li>Results marked "Sent to Claude"</li>
      </ul>
    </td>
  </tr>
</table>

<details>
<summary><strong>Every feature, in detail</strong></summary>
<br>

- Multiple accounts, each with its own mailbox tree in the sidebar
- Unified "All Inboxes" plus per-account inboxes under Favourites
- Real IMAP: folders with unread counts, message list with previews, read/unread, flag, archive, delete, junk
- New mail push via IMAP IDLE, plus periodic check (Settings > General)
- Gmail-style compose in the main window: docked cards at the bottom right (minimize, full screen, several at once), recipient chips with To, Cc and Bcc, rich text with a formatting bar (or plain text mode), attachments by button, drag and drop or paste, per-account signatures, templates, emoji picker and spell check suggestions on right-click
- Drafts save to the account's Drafts folder as you type (and are kept locally in case of a crash), so they show up on your other devices; open one from Drafts to continue it
- Reply, reply all and forward open inline under the message, with the quote folded behind `···` and a button to pop the reply out into a docked card
- Undo send (Settings > General), Schedule send from the Send arrow, and an optional "Suggest a reply" with your Claude API key (switched on separately in Settings > Claude)
- SMTP sending with the From account picker; copy saved to Sent where the server doesn't do it
- Recipient autocomplete in To and Cc from the From account's address book (Google Contacts with Google sign-in, iCloud and Fastmail over CardDAV with the app password) plus people in its Sent mail and Inbox; cached in `%APPDATA%\winmail\contacts.json`, status in Settings > Accounts
- Mail is saved on this PC (`%APPDATA%\winmail\mail-cache.db`, not encrypted, size and Clear in Settings > General > Storage): folders you have opened and messages you have read show at once at startup and work offline, and a refresh downloads only what is new, removed or flagged instead of the whole list
- Undo for archive, delete, junk and moves; Move to any folder, with recent ones on top, or drag messages onto a folder in the sidebar
- Snooze (the message comes back to the Inbox, unread); the Snoozed folder shows when, with Unsnooze and Change time
- Empty Bin and Empty Junk from the folder's right-click menu, and Mark All as Read across every Inbox
- Select several messages (Ctrl-click, Shift-click, Ctrl+A) and act on them at once
- Conversation view (Settings > General): replies grouped with a count, earlier messages shown above the newest (unread ones open, Expand all, reply and save attachments from any of them); Gmail includes your Sent replies
- Server search: the search box also searches the server, with Gmail search operators on Google accounts; Search all mail widens it (All Mail on Gmail; Inbox, Archive and Sent elsewhere); older mail loads as you scroll
- Gmail inbox tabs (Primary, Social, Promotions, Updates, Forums) on Google accounts
- One-click unsubscribe banner for mailing lists; Print and Show Original from the message's ··· menu; Mark All as Read on a folder's right-click menu
- Windows notifications for new mail while WinMail is in the background; click one to open the message
- Closing the window keeps WinMail running in the notification area (Open, Check for New Mail, Quit), with an optional start at Windows sign-in; both in Settings > General
- `mailto:` links in messages open a new message in WinMail, from the account the message came to
- Hovering a link shows where it really goes, domain in bold, with a warning when the link text names a different domain
- Scheduled list in the sidebar to send now, edit or cancel scheduled mail
- Waiting for: the hourglass in Compose's footer marks a message you expect an answer to. It turns on by itself when you ask people a question (not lists or no-reply addresses), and you can turn it off or pick 1 day to 2 weeks. If nobody replies in time (3 days by default), the message comes back as a nudge: a notification, and a count on **Waiting for** in the sidebar, whose list offers Follow Up, Wait Longer and Done. Out-of-office answers and bounces don't count as replies. All local: nothing moves on the server and nothing goes to Claude
- Batched delivery (Settings > Delivery, off by default): new Inbox mail waits and arrives together at set times (09:00, 13:00 and 17:00 to start with), with one notification. Mail from VIPs comes through at once; add them in Settings or from a message's menu. Above the Inbox, "Next delivery at 13:00" and **Deliver Now**. Held mail is hidden in WinMail only, so nothing changes on the server and search still finds it
- Newsletter magazine (Settings > Magazine, off by default): new newsletters leave the Inbox on the server for a Newsletters folder (a label on Gmail), so every device gets a calmer Inbox, and you read them under **Magazine** as one issue a day or a week. Receipts, codes, discussion lists and mail from people stay. **Not a Newsletter** and **Always a Newsletter** in a message's menu move it and remember the sender; Settings offers to move the newsletters already in your Inbox once. Nothing goes to Claude
- Unsubscribe audit (Settings > Magazine, or the envelope in the Magazine's header): every mailing list of the last 90 days, ranked by how much of it you actually open ("opened 0 of 48"). Tick several and leave them in one go: one-click lists are left directly, email-only lists get their unsubscribe email sent for you, and you can move their mail to the Bin too. Lists you left are remembered, and flagged if they keep sending
- The Brief: after each Delivery, a card at the top of the Inbox lists what needs you and why ("asks you a question", "invitation", "replied to you", "VIP"), everyone else by name, and the newsletters and notifications counted. The day's first is the Morning brief, which adds the replies you're still waiting for and a notification ("Morning brief · 12 messages, 3 need you"). Worked out on your PC; a Claude-written paragraph is optional and has its own switch in Settings > Claude
- Optional Claude features with your own API key (Settings > Claude): Summarise a message, Suggest a reply, AI search (ask for mail in plain language with the sparkle in the search box, or start with `?`). The key alone sends no mail to Claude: Summarise and Suggest a reply each send the message's sender, subject and text, so each has its own switch under "Send message content to Claude" (off until you turn it on), and their results are marked "Sent to Claude". AI search sends only your question
- HTML mail sanitised with DOMPurify in a sandboxed iframe; remote images blocked until you allow them
- Tracker shield: a banner such as "Tracked by Mailchimp · 3 tracked links" on mail that tracks you. Tracking pixels are removed even after you allow remote images; tracked links lose their tracking parameters, redirects that carry their destination are opened directly, and other click links are marked with the host they go through. All local: links are never fetched to see where they go
- Attachments in received mail: click to save
- Windows 11 Mica sidebar, native window buttons, light and dark mode

</details>

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>N</kbd> | New message |
| <kbd>Ctrl</kbd> <kbd>R</kbd> / <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>R</kbd> | Reply / Reply all |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>F</kbd> | Forward (in a message: choose the From account) |
| <kbd>Ctrl</kbd> <kbd>F</kbd> | Search |
| <kbd>Ctrl</kbd> <kbd>,</kbd> | Settings |
| <kbd>Ctrl</kbd> <kbd>.</kbd> | Next open message card |
| <kbd>Del</kbd> | Delete |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Previous / next message (with <kbd>Shift</kbd>: extend the selection) |
| <kbd>Ctrl</kbd> <kbd>A</kbd> / <kbd>Esc</kbd> | Select all messages / clear the selection |
| <kbd>Enter</kbd> / double-click | Open a draft in Drafts |

<details>
<summary><strong>Gmail-style shortcuts</strong> (Settings > General, outside text fields)</summary>
<br>

| Keys | Action |
| --- | --- |
| <kbd>j</kbd> / <kbd>k</kbd> | Next / previous message |
| <kbd>e</kbd> / <kbd>#</kbd> / <kbd>!</kbd> | Archive / delete / junk |
| <kbd>r</kbd> / <kbd>a</kbd> / <kbd>f</kbd> | Reply / reply all / forward |
| <kbd>s</kbd> | Flag |
| <kbd>Shift</kbd> <kbd>I</kbd> / <kbd>Shift</kbd> <kbd>U</kbd> | Mark read / unread |
| <kbd>x</kbd> | Add to or remove from the selection |
| <kbd>v</kbd> / <kbd>b</kbd> | Move to… / Snooze |
| <kbd>z</kbd> | Undo the last move |
| <kbd>c</kbd> / <kbd>/</kbd> | Compose / search |

</details>

<details>
<summary><strong>In a message card or inline reply</strong></summary>
<br>

| Keys | Action |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>Enter</kbd> | Send |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Enter</kbd> | Send & archive (replies and forwards: archives the conversation answered) |
| <kbd>Ctrl</kbd> <kbd>S</kbd> | Save draft now |
| <kbd>Esc</kbd> / <kbd>Ctrl</kbd> <kbd>W</kbd> | Save and close (Esc leaves full screen first; in an inline reply it returns to the list) |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>D</kbd> | Discard draft |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>C</kbd> / <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>B</kbd> | Add Cc / Bcc |
| <kbd>Ctrl</kbd> <kbd>K</kbd> | Insert link |
| <kbd>Ctrl</kbd> <kbd>B</kbd> / <kbd>I</kbd> / <kbd>U</kbd> | Bold / italic / underline |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>7</kbd> / <kbd>8</kbd> / <kbd>9</kbd> | Numbered list / bulleted list / quote |
| <kbd>Ctrl</kbd> <kbd>[</kbd> / <kbd>Ctrl</kbd> <kbd>]</kbd> | Indent less / more |
| <kbd>Ctrl</kbd> <kbd>\</kbd> | Remove formatting |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>V</kbd> | Paste as plain text |
| <kbd>Shift</kbd> <kbd>Esc</kbd> | Back to the message list |

</details>

## Build from source

Requires Node 18+ (Node 22 LTS recommended). Electron + React + TypeScript.

```bash
yarn install
yarn dev        # dev mode with hot reload
yarn build      # production build into out/
yarn test       # unit tests (Vitest) for the pure modules in src/shared
yarn dist:win   # Windows installer into dist/ (run on Windows)
```

Open `out/renderer/index.html` through a local server in a plain browser to get a mock mode with fake accounts.

<details>
<summary><strong>Mock mode flags</strong></summary>
<br>

| Flag | What it does |
| --- | --- |
| `?empty` | Starts with no accounts |
| `?ai` | Acts as if a Claude key were saved. Summarise and Suggest a reply still start off until switched on in Settings > Claude |
| `?batch` | Turns Batched delivery on, with three messages held and a Brief for the last Delivery |
| `?delivery` | Also makes a Delivery happen four seconds after launch |
| `?morning` | Makes the Brief a Morning brief |
| `?magazine` | Turns Newsletter magazine on, with a week of issues |

</details>

<details>
<summary><strong>Website</strong></summary>
<br>

The landing page lives in `website/`: a small Vite + React page that shares the app's colour tokens, Inter, lucide icons and `motion` curves. It has no build step in common with the Electron app.

```bash
yarn site:dev       # landing page with hot reload
yarn site:build     # static files into website/dist/ (relative paths, so any static host works)
```

Scrolling plays the page's animations: the app window tilts flat as it rises, sections and cards rise in, and the nav frosts over. Messages in the window can be clicked, and a Morning brief arrives a moment after the window comes into view. With reduced motion on in Windows or the browser, movement stops and only fades remain.

</details>

<details>
<summary><strong>Project structure</strong></summary>
<br>

```
src/
  shared/     Types and provider presets used by both processes; trackers.ts is the Tracker shield's rules, waiting.ts the
              Waiting for rules, delivery.ts and brief.ts Batched delivery and the Brief, newsletters.ts
              Newsletter magazine (all with tests)
  main/       Electron main process
    store.ts  Accounts, settings, encrypted passwords
    mail.ts   IMAP (imapflow) and SMTP (nodemailer), drafts on a second IMAP connection, incremental folder sync
    cache.ts  SQLite copy of folder lists and opened messages (node:sqlite), see CACHE.md
    outbox.ts Undo-send queue and scheduled mail
    waiting.ts  Waiting for: sent messages expecting a reply, reply detection and nudges (with tests)
    newsletters.ts  Newsletter magazine: moves new Newsletters out of the Inbox, sender rules (with tests)
    unsubscribe.ts  Unsubscribe audit: scanning list mail and leaving lists (with tests)
    attachments.ts  Which files the page may attach; temporary files for pasted images
    google.ts Google OAuth sign-in and access tokens
    contacts.ts / addressbook.ts  Autocomplete contacts: Google People API, CardDAV, mail history
    ipc.ts    IPC handlers
  preload/    Typed bridge (window.winmail)
  renderer/   React UI
    src/api.ts       Bridge, or mock when run in a browser
    src/components/  Sidebar, Toolbar, MessageList, MessageView, SettingsWindow,
                     AddAccount, Welcome, HtmlBody, ToastStack, Dialog, FolderPicker,
                     WhenPicker (snooze), SourceDialog, ScheduledDialog, WaitingDialog
    src/threads.ts   Conversation grouping
    src/print.ts     Printable copy of a message
    src/trackerShield.ts  Removes tracking pixels and cleans links in a message's HTML
    src/components/compose/  ComposeDock, ComposeWindow, ComposeForm, InlineReply,
                     RecipientField, RichEditor, FormatBar, ComposeFooter, ...
    src/compose/     Compose state and logic: sessions, actions, autosave, quote,
                     sanitize, outgoing (HTML and plain text), checks (see COMPOSE.md)
```

</details>

Design notes: [SPEC](SPEC.md) · [COMPOSE](COMPOSE.md) · [CACHE](CACHE.md) · [DELIVERY](DELIVERY.md) · [NEWSLETTERS](NEWSLETTERS.md) · [UNSUBSCRIBE](UNSUBSCRIBE.md) · [NOTIFICATIONS](NOTIFICATIONS.md) · [ANIMATIONS](ANIMATIONS.md) · [SECURITY](SECURITY.md) · [Decision records](docs/adr)

## Roadmap

- [ ] OAuth2 for Microsoft, so Outlook accounts can be added
- [ ] Check the Gmail features against real accounts (see the [SPEC.md](SPEC.md) changelog)

## License

[MIT](LICENSE)
