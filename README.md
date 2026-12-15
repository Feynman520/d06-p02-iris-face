# IRIS-Face

**한국어: [README.ko.md](README.ko.md)**

A desktop desk for **Claude Code** and **Codex** sessions on Windows. One window, many sessions: pick a folder, pick the agent, model and thinking depth exactly as you would in a terminal, then type. IRIS-Face launches the **unmodified CLI** in a hidden virtual terminal, reads the session's own transcript file, and renders it as a clean conversation — with inline previews, sub-agent chips and completion notices.

## Switching accounts in IRIS Gate

If your installation uses official sign-in, press **Ctrl+D** to open IRIS Gate. Choose an account separately for Claude Code and Codex. Your choice applies to the next request in each new or existing conversation with that service.

Use **Add account** to sign in once for each Claude or Codex account. The official clients keep each sign-in separate on this PC. Adding another account, switching accounts and restarting IRIS preserve valid sign-ins. Use the key icon for an address that has never been connected or whose sign-in has expired.

The header shows the selected account’s **remaining** weekly allowance. Dashboard bars and numbers show the percentage **used** for each account. If you’ve used 30% this week, the header shows 70%. The dashboard checks signed-in accounts when opened and refreshes additional accounts about once a minute while visible. **전체 한도 조회** checks all accounts immediately. A clock marks the last known value. A dash means usage is unknown.

1. Wait for active work on that service to finish, then click the two-way arrow next to the account once.
2. Check which account is active. If it reaches a usage limit, wait for the limit to reset or choose another account yourself.
3. Return to your conversation and send the next instruction. IRIS Gate leaves interrupted requests paused to avoid repeating work.

Continuing an existing conversation can send earlier messages and attachments under the new account. For older Codex conversations created through the relay, IRIS may ask to make a copy. If you agree, the original is preserved and you continue in the same window.

Each official client manages its own credentials. IRIS Gate stores account email addresses, selections, profile identifiers, and the last verified balances and timestamps on this PC. Removing a listing with **×** keeps the client’s sign-in and the conversation history intact. For older installations, update the installer package first and sign in through the official client.

![IRIS-Face home](docs/readme-home.png)

## What it does

```text
① choose   — folder · Claude/Codex · model · thinking depth · (permission mode)   → Enter
      ↓
② launch   — the daemon starts the real CLI in that folder inside a ConPTY (node-pty + xterm headless)
      ↓
③ render   — the CLI's transcript file (.jsonl) is tailed and drawn as turns: request → steps → answer
      ↓
④ continue — reply in the same session, or switch model/depth (resume) or even Claude↔Codex (context handoff)
      ↓
⑤ keep     — minimize and sessions keep running; the window × ends every session and its local MCP servers, verifies, then closes (transcripts stay, ↻ resume)
```

| Piece | What it is |
|---|---|
| `daemon/` | Pure Node HTTP + WebSocket server on `127.0.0.1:3458`. Owns the virtual terminals, tails transcripts, serves the page. |
| `app/` | The page (vanilla JS/CSS, no framework). Star sphere stage, task list, composer, settings, previews. |
| `app/electron/` | Electron window + tray. Optional: `node launch.mjs --browser` opens the page in your browser instead. |
| `state/` | Runtime state (sessions, logs, caches, settings). Git-ignored. |
| `scripts/` | Regression checks (`npm run verify:*`). |

## Features

- **Many sessions, one window** — task list on the left (Ctrl+1…9 to jump), each session keeps its own folder, agent and combination.
- **Terminal-faithful choice** — agent, model, thinking depth and permission mode are passed as CLI flags only; your `settings.json` / `config.toml` are never edited.
- **Switch mid-conversation** — same agent: `--resume` / `codex resume`; different agent: the last turns are handed over as the first request of the new CLI.
- **Inline previews** — images, HTML, PDF, localhost URLs, and (optional) Hangul/Office documents converted to PDF appear inside the conversation; ⧉ opens the original.
- **Sub-agent chips** — background/sub agents show as chips (status, model, tool count, elapsed); click one for a read-only drawer of its transcript.
- **Done notices** — a small toast (and an OS notification when the window is behind you) when a request finishes.
- **Memory gauge** — a two-ring header gauge (outer = physical RAM, inner = commit charge) that fills as memory is taken. Click for a 30-minute graph, the top consumers (grouped per session) and a warning line; one notice when free commit drops below 6 GB. Measured by a single built-in Windows `typeperf` (~10 MB).
- **Raw terminal** — Ctrl+T flips any session to the real terminal view; Esc interrupts.
- **Voice input** (optional) — 🎤 / Ctrl+M records, a local faster-whisper worker transcribes, the text lands at the cursor. Nothing leaves your PC.
- **Looks** — header mark ×21, fonts, 9 themes, star-sphere / other stage animations, all in ⚙ settings.
- **Signature** — Ctrl+Alt+I draws the maker's signature in the stars.

## Requirements

| Needed | Notes |
|---|---|
| Windows 10/11 | ConPTY via node-pty. |
| Node.js ≥ 22 (24 tested) | `npm install` builds `node-pty` and downloads Electron. |
| Claude Code CLI and/or Codex CLI | Install and sign in to the official client for each service you use. |

Optional (auto-detected; the feature simply stays off when missing):

| Feature | What enables it |
|---|---|
| 🎤 Voice input | Python 3 + `pip install faster-whisper` (CUDA if available). Set `IRIS_FACE_PYTHON` if Python is not on PATH. |
| Hangul / Office → PDF preview | Python with `pywin32` (Office) and a `pyhwpx` venv (Hangul). `IRIS_FACE_PY`, `IRIS_FACE_HWP_PY`. |
| Usage and account management | Use IRIS Gate to review and select the signed-in account. |
| Folder picker tree | An IRIS workspace (`_ontology/graph.json`). Otherwise you type/paste a folder path. |
| "Leftover preview" in the memory gauge | The IRIS orphan sweeper `orphan-sweeper.py` + Python. `IRIS_FACE_SWEEPER`. Preview only — nothing is terminated. Hidden when missing. |

## Install

```
git clone https://github.com/Feynman520/d06-p02-iris-face
cd d06-p02-iris-face
npm install
node launch.mjs            # starts the daemon if needed, opens the Electron window
```

- `node launch.mjs --browser` — open in the default browser instead of Electron.
- `node launch.mjs --no-open` — daemon only (`http://127.0.0.1:3458/`).
- `wscript.exe //nologo launch-hidden.vbs [same flags]` — the same launcher with **no console window** (what a desktop shortcut should point at). Launcher output goes to `state/launch.log`; a fatal failure shows a message box. Set `IRIS_FACE_NODE` if `node` is not on PATH.
- Closing / quitting (since v2.97): the window × and Alt+F4 quit everything — every session Face started plus that session's local MCP servers (only the session's own PID tree, never by process name) are ended and checked, then the window and tray close. It asks once only when a session is still working. ⚙ settings → 전부 종료 and tray → 전부 종료 run the same procedure. To keep sessions running, minimize (or Ctrl+W). Closed sessions stay as "ended" cards you can continue with ↻ resume; they are not revived automatically on the next start. Anything left behind is shown in a message box and written to `state/shutdown-report.json`. (Up to v2.96 closing the window only hid it to the tray.)

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `IRIS_FACE_PORT` | `3458` | Daemon port (a second daemon for testing: `IRIS_FACE_PORT=3459 IRIS_FACE_STATE=<dir>`). |
| `IRIS_FACE_STATE` | `./state` | Runtime state folder. |
| `IRIS_ROOT` | auto (nearest folder with `_agent/` or `_ontology/graph.json`) | Workspace root shown in the header and used by the folder picker. |
| `IRIS_FACE_PYTHON` | auto (`%LOCALAPPDATA%\Programs\Python`, then PATH) | Python for voice input. |
| `IRIS_FACE_PY` / `IRIS_FACE_HWP_PY` | `python` / auto | Python for Office / Hangul document conversion. |
| `CLAUDE_CONFIG_DIR` | `<root>/_agent/claude` | Where Claude Code keeps its config (passed through). |
| `IRIS_FACE_ENTER_QUIET_MS` / `IRIS_FACE_ENTER_MAX_WAIT_MS` | `300` / `3000` | Paste-then-Enter timing for the CLI input line (see `daemon/sessions.mjs`). |

## Keyboard

| Key | Action |
|---|---|
| Enter / Ctrl+Enter | send / newline |
| ↑ ↓ | input history |
| Ctrl+N · Ctrl+O | new session · folder picker |
| Ctrl+1…9 | jump to session |
| Ctrl+T | terminal view |
| Ctrl+M | voice input |
| Ctrl+D | Open IRIS Gate. |
| Ctrl+, | settings |
| Esc | interrupt the running request / close drawer |

## Design notes

- **Untouched principle** — the CLI, its config and your instruction files are read-only to IRIS-Face. Everything session-specific lives in `state/` or is passed as a launch flag.
- **One way into the CLI** — text reaches the CLI only through `sessions.mjs send()`: paste, wait until the screen is quiet, Enter, verify, retry. `state/daemon.log` records `send` / `enter ok` / `enter retry` / `enter FAILED`.
- **No native dialogs** — the page uses its own `Dialog` because a native `alert()` makes an Electron window on Windows lose keyboard focus.
- Design documents: [docs/설계.md](docs/설계.md), [docs/디자인.md](docs/디자인.md) (Korean).

## Uninstall

Quit with ⏻, then delete the folder. Nothing is written elsewhere.

## License

MIT — © 2026 Sejun Ham. "해결은 에이전트가, 정의는 우리가." (Agents solve; we define.)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to contribute and [SECURITY.md](SECURITY.md) for reporting security issues.
