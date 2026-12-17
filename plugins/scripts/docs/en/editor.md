# The script editor

The editor shows a script on one page: its code, and in numbered sections what `script.json` says. Beside them, an outline counts the problems of each section, and a state says whether the script is **Saved** or **Modified**. A script with problems does not save, but for a write it declares that no plugin of this project offers: that one only keeps it from launching.

## Save

**Save** (<kbd>⌘ S</kbd>, <kbd>Ctrl S</kbd>) writes the script's folder: `script.json` and `script.ts`. My changes are kept while I go elsewhere, until I save them or **Discard my changes**.

A save is also my gesture of approval: Daive records the folder as I saved it on this machine, which is what lets an automation or a plugin start the script alone, and lets the script make the writes `script.json` declares without asking me. See [Automations and what runs alone](automations.md).

The approval covers the whole folder, not only the two files the editor shows. When the folder holds other files (a helper, a data file), **Also approves N files** beside **Save** lists them by path and marks each one that is new or changed since I last approved the folder (**N changed**), or says **Never approved** when I never ran or saved the script on this machine. What a system or an editor leaves in the folder (`.DS_Store`, `.vscode`, swap files) does not count, and is not listed. See [What a script may and may not do](limits.md).

**Test** runs what the editor shows without saving it, every write asking me (see [Try it before saving](test.md)). **Launch** needs a script saved without problems. If the folder changed on disk while I edit (by a colleague's `git pull`, by another editor), a banner says so: **Take the version on disk**, or **Keep mine** and save anyway. **Show the differences** compares them.

## Code

The code editor completes and checks the script as TypeScript, with the types of everything Daive gives it. Its errors are listed under it, with the line each one is on.

The **Functions** panel (**Show the functions**) lists everything a script can call: the functions of `daive:core` and one group per plugin that offers functions or a store. It searches by name, shows each function's documentation and an example, marks the ones that write (**asks me first**), and a click inserts the call at the caret, with its import. See [The functions](functions.md).

## The sections

| Section | What it sets |
|---|---|
| Identity | The name (its folder's), the title, the description. |
| Inputs and outputs | What the launch asks for and what the script gives back, each with a type. |
| Launch | The kinds of target it plugs onto, the value each target gives its inputs, the stages, views or filters at which its button is offered first, and where it runs. |
| Running | Its effects, its time limit, and **Run it apart** (`isolated`). |

**How it runs** sums up the rules beside the editor: where it runs, what it receives, what ends it, and that it is my code with my rights.

## In VS Code

The same script opens in any editor. The `tsconfig.json` of its folder extends `scripts/.types/<name>.json`, which Daive writes and keeps current: the types of `daive:core`, of the actions and of the plugins, and the global types of the script's inputs. Until Daive has started once in a fresh clone, the editor says the extended file is missing. The web editor does not depend on it.
