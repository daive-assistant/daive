# The sandbox

`pnpm sandbox:vscode` (in this repository) or `daive sandbox --seed ready` (in a project that lists the plugin) runs the plugin with **fake programs** in place of VS Code: a fake `code` and a fake `code-server`, put in the sandbox's own `bin`. Nothing of the machine's VS Code is read or started, and the sandbox's rendezvous (`daive-<uid>-sandbox-<6 hex>`) is never the one my real VS Code reads.

## Seeds

- `ready`: a repository `webhooks` whose `src/webhooks.ts` has 60 lines, a branch `feat/webhook-signature`, and the session « Sign the outgoing webhooks » in a worktree of its own. The scripted conversation `signs-webhooks` edits `src/webhooks.ts` twice (the first edit writes its lines 41 to 43) and the test once, waits for `go-on`, then writes twelve lines above the signed ones. The conversation `follows-claude` edits a file and another, then one edit after each of three cues: VS Code beside the conversation follows, stops at a key of mine, follows again, and leaves a file with unsaved text alone.
- `empty`: the fake programs, and nothing else.

The fake `code` is the editor of the machine for [my settings](settings.md): the sandbox's user home stands for my home, so a `settings.json` put under its `Library/Application Support/Code/User` (or `.config/Code/User`) is what the first start copies.

## The fake programs

- `code` writes each call's arguments to `<user-home>/code-calls.jsonl`. Once the Daive extension is added (`--install-extension`), opening a folder also starts a fake extension host on it, which loads the extension as its package ships it.
- `code-server` answers `--version` (4.151.0), unpacks the real package of the extension on `--install-extension`, and serves on its Unix socket: `/healthz`, and a page per folder that lists the folder, shows the file the window has open and the marks on it, a selection field and a count of the page's loads. Each page that opens its WebSocket starts a fake extension host on the folder, beside the conversation. What it does goes to `<user-home>/code-server.jsonl`.

## Cues

| Cue | What happens |
|---|---|
| `go-on` | Claude goes on with the webhooks: twelve lines written above the signed ones. |
| `edit-while-paused`, `edit-after-resume`, `edit-while-unsaved` | `follows-claude` makes its next edit. |
| `editor-crashes` | code-server beside the conversation ends at once, badly. The side says `VS Code stopped`; opening it again starts a new one. |
| `code-server-gone` | code-server is uninstalled: the one that runs ends, and the next start finds none (`VS Code beside the conversation needs code-server`). |
| `real-code-server` | For the author's own trial alone: the fake code-server runs the real one in its place (the first of `/opt/homebrew/bin/code-server`, `/usr/local/bin/code-server` that exists). |

## The author's trials on the real programs

Not verified: none of this runs in CI, nor on my own Daive.

1. **The real code-server beside the conversation.** In `pnpm sandbox:vscode`, run `daive happen real-code-server` from `examples/vscode`, then open the session's side (`⌘E`): screen 1 of the spec, on the real code-server. Before trusting the arguments Daive gives it, check them: `code-server --help | grep -e reconnection -e idle-timeout -e session-socket -e socket-mode`. A flag it refuses keeps it from starting; the version it prints also fixes the oldest one Daive accepts (4.100.0, not verified).
2. **By hand in the sandbox**, to note in the pull request: the side opens again in less than 100 ms; no load between the side and full screen (the count of the fake page); a menu of the page opens above the frame and closes when I click in the frame; `mod+b` with the side open, the frame follows; the tab hidden 15 minutes, then back (`Reconnecting to VS Code`, then the frame).
3. **A real VS Code, isolated.** With the rendezvous the plugin's settings show outside production: `DAIVE_COMPANION_DIR=<Rendezvous> code --user-data-dir <home>/vscode --extensions-dir <home>/vscode-ext --install-extension <dataDirectory>/daive-companion-<hash>.vsix`, then the same command with the folder `webhooks`.

code-server's terminals run with my rights and the environment Daive gives its programs (never a secret): it is VS Code, not a sandbox.
