# Beside the conversation

VS Code beside the conversation is [code-server](https://github.com/coder/code-server): VS Code served to a browser, free and open source. Daive starts one for every folder, on my machine, and the page frames it to the right of the conversation, or full screen.

## Installing code-server

I install it myself; Daive downloads nothing. The side panel and the settings show the command to copy (`brew install code-server` on macOS; on Linux the one of code-server's own guide, not verified). Daive needs code-server 4.100.0 or later (not verified: see [the sandbox page](sandbox.md)); an older one is named in the settings with the version it found. **Check again** looks once more.

## What starts, what stops

- **Starts** the first time I open a folder beside the conversation. Two openings at once wait for the same start. The first start takes longer; the side panel says so after ten seconds.
- **Stops by itself** when nobody has looked for 10 minutes, or for 3 hours when a terminal is busy. A tab hidden for 10 minutes closes its frames, which lets the stop come. Coming back puts them back. The settings say `Stopped at 15:40, nobody was looking.`
- **Stops when I stop it**: **Stop** in the settings, or the power button of the side panel (it asks when files are not saved). Terminals and extensions go with it.
- **Stops with Daive**, and with the plugin when Daive reloads it. If Daive dies at once, the next start finds what was left and stops it: no code-server is kept without its Daive.

## How the page reaches it

code-server listens on a Unix socket, `--auth none`, with no password. In front of it, Daive opens a door on `127.0.0.1`:

- the `Host` must be `127.0.0.1` or `localhost` with the door's port (against DNS rebinding);
- the path starts with a secret of 32 random bytes, new at each start; without it, the answer is a bare 404;
- a WebSocket, or a request that is not a `GET`, must carry an `Origin` equal to the door's own;
- only code-server's and VS Code's cookies pass.

The door keeps its port from one start to the next, so that what VS Code keeps in the browser survives. The frame never talks to Daive: the token stays in the page's own storage, and Daive refuses a request from the door's port.

## My settings

On the first start, my VS Code's `settings.json`, `keybindings.json` and `snippets/` are copied in. See [My settings](settings.md).

## It is VS Code, not a sandbox

The terminals of the editor beside the conversation run as me, with the environment Daive gives its programs (never a secret). What I type there can do whatever I can do. Extensions are installed from Open VSX, chosen by me; mine are not copied.
