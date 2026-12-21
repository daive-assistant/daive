# VS Code

The VS Code plugin opens the files Claude touches in my own VS Code, at the line it wrote, and can put the same editor beside the conversation. With a small extension, each line Claude wrote can also say why it is there.

## What it does

- **Opening a file.** The icon on an edit in a conversation, the button of the session's side panel and `⌘E` all do the same thing: open VS Code, where I chose to. In my window, `code <folder> -g <file>:<line>:<column>` brings the window forward on the line. The line is the one the edit gives, else the place on disk where the text Claude wrote is found exactly once, else the first line.
- **The editor beside the conversation.** With code-server installed, the same VS Code opens to the right of the conversation. I close it, reopen it, or go full screen, and my tabs, my terminal and my unsaved text are still there. See [Beside the conversation](beside.md).
- **The Daive extension.** Added to my own VS Code (or served beside), it marks the lines Claude wrote, says why at the end of the cursor's line, and adds a selection to my message with `⌥D`. See [The extension](extension.md).
- **The palette.** `VS Code: api` (from two letters) opens a workspace or a worktree, where my setting says.

## Where VS Code opens

The setting **Open VS Code** (Settings › Plugins › VS Code) has three values:

- **Beside the conversation when code-server is installed** (the default): beside when it can, in my own window otherwise.
- **Beside the conversation**: always beside. Without code-server, the side panel says what is missing.
- **In its own window**: always my window. The page stays as it is.

The program looked for is the first of `code`, `cursor`, `code-insiders` and `codium` on the `PATH` Daive gives its programs (absolute folders only), then, in the real app only, the places the applications install themselves (`/Applications/Visual Studio Code.app/…`). **My VS Code** in the settings says which one it found and what it looked for, with **Check again**.

## The keyboard

| Where | Key | Effect |
|---|---|---|
| Conversation | `⌘E` | Opens VS Code and puts the focus in it. If it is open already, puts the focus in it |
| Conversation | `⌘⇧E` | Closes the side panel; the editor stays warm |
| Editor beside | `⌘E` (`Ctrl+E`) | Back to the message field; the side panel stays open |
| Full screen | `⌘E` in the editor | Back to the session I came from |
| Both VS Code | `⌥D` (`Alt+D`) | Adds the selection, or the line, to my message |
| Both VS Code | `⌥⇧D` | Opens the "why" of the line |
| Palette | `VS Code: api` | Opens that folder |

`⌘E` always goes to the other side. Inside the editor beside, VS Code wins: `⌘K`, `⌘P`, `⌘F` and `Esc` are its own, and only `⌘E` brings me back. In my own VS Code, `⌘E` is not bound. A browser may take some keys before the frame (`⌘E` in Chrome on a Mac, `Ctrl+E` and `Alt+D` on Linux): not verified.

My `keybindings.json` comes before all of this.

## What leaves my machine

Nothing leaves it: every program the plugin runs, and the extension's connection to Daive, are local.

- The extension talks to Daive over a Unix socket in a folder only my account can open (`0700`, files `0600`), under the temporary folder (`daive-<uid>` in the real app). Daive's access token is in neither the folder, nor the socket, nor the address of the frame, nor the environment of what it starts.
- To mark the lines Claude wrote, the plugin reads each session's edits (its manifest declares `"reads": ["sessionEdits"]`, and the settings say so): the code Claude wrote and 400 characters of its words about each edit, passed through the redactor. It reads nothing else of what was said. It keeps none of it: the core replays it to each window that asks.
- code-server's terminals run with my rights and the environment Daive gives its programs, never a secret. It is VS Code, not a sandbox.

## More

- [Beside the conversation](beside.md)
- [The extension](extension.md)
- [My settings](settings.md)
- [The sandbox](sandbox.md): the fake programs, and the author's trials on the real ones.
