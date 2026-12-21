# The extension

The Daive extension is optional. Without it, opening a file works, at the line the edit gives or the text is found. With it, VS Code knows which lines Claude wrote and can say why.

## Adding it

**Add it** in Settings › Plugins › VS Code, or the first time I click an edit, when Daive asks. Only my click runs `code --install-extension <file>.vsix --force`: it never starts by itself. The package is built by Daive from its own files, without a build step; its version is the fingerprint of its content, so "out of date" means "not this Daive's". **Update it** adds the new one. Beside the conversation, code-server gets the same package.

## What it does

- **Marks.** A thin bar marks the lines Claude wrote. It stays silent whenever it is not sure: a block written twice, a file rewritten wholesale, lines changed since. It follows lines that moved.
- **Why.** At the end of the cursor's line, `Claude · turn 4 · …` with what Claude said. The hover links to **Show in the conversation** (the page goes to that sentence), **Show the change** (the file against itself before the edit) and **Ask about these lines** (`@src/webhooks.ts#41-43 (turn 4) ` in my message).
- **Add to my message.** `⌥D` puts the selection, or the line, in my message as `@src/webhooks.ts#41-46`. Nothing is sent: I send.
- **Follow Claude** (beside the conversation only). At each edit, the file is shown on its lines, without taking the focus. As soon as I touch the editor, it stops; **Follow Claude** in the status bar resumes. A document with unsaved text is never touched: the status bar says `Claude changed webhooks.ts while you were editing it`, and **Compare** opens VS Code's comparison with the disk.
- **Problems.** Errors VS Code reports on lines Claude wrote show above the message field, with **Ask Claude to fix them**, which writes the request in the field without sending it.

## How it talks to Daive

JSON lines on a Unix socket, 1 MiB at most a line; a message it does not know is ignored, a version it does not know ends the conversation. A window finds Daive in a folder of the temporary folder named by the user and the mode (`daive-<uid>` in the real app, `daive-<uid>-sandbox-<6 hex>` and the like elsewhere, so a sandbox never meets my real Daive). The folder is `0700` and the files `0600`; the extension refuses a folder that is not mine or is open to others. There is no token anywhere: reaching the folder is the right to speak.

The page that last had the focus receives what the editor asks (`Focused` is sent on focus and when the tab becomes visible). With no Daive page open in three seconds, the extension says `Open Daive in a browser first`.

## Not verified

The extension has not been installed in a real VS Code or Cursor by the builder of this version. Whether `--install-extension` accepts the hand-made package, whether `--force` replaces one of the same version, and the oldest VS Code it supports (`^1.90.0`) are to be tried: see [the sandbox page](sandbox.md).
