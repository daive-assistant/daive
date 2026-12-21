# My settings

Settings › Plugins › VS Code holds one setting, **Open VS Code** (see [the index](index.md#where-vs-code-opens)), then what the plugin found on this machine:

- **My VS Code**: the program found and its version, whether the Daive extension is added, out of date or missing, and **Check again**. When none is found: `No VS Code found on this machine.` and the names looked for.
- **Beside**: code-server, as it is now (not installed, too old, starting, running since when and in how many windows, stopped and why, failed), with **Stop**.
- **My settings**: when my VS Code's settings were copied into the editor beside the conversation, with **Use my VS Code settings again**.
- **Rendezvous**, outside the real app only: where this Daive's folder of rendezvous is, for the author's own trials.

## Copying my settings

The copy goes one way, from my VS Code to Daive's profile for code-server (`user-data/User/` in the plugin's data folder). It is made:

- once, at the first start of code-server beside the conversation;
- then only when I click **Use my VS Code settings again**.

What is copied: `settings.json`, `keybindings.json` and the files of `snippets/`, from my editor's own folder (`~/Library/Application Support/Code/User` on macOS, `~/.config/Code/User` on Linux; Cursor, Code - Insiders and VSCodium have theirs). The files may hold comments and trailing commas, as VS Code allows; they are copied as they are. A second click replaces them, and a snippet I deleted goes. **Extensions are not copied**: those of code-server come from Open VSX, and I choose them.

Daive owns one more file, `user-data/Machine/settings.json`, written at each start with the defaults of the editor beside the conversation: no AI features, no start page, the activity bar on top, and the colors that follow the page's. **The keys my settings fix are left out**: mine wins, whatever the order of VS Code's scopes. Whether code-server reads that file in this order is not verified.
