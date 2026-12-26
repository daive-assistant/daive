# The script editor

The editor shows a script on one page, in tabs: its code, and what `script.json` says. Each tab counts its problems, and a state beside the title says whether the script is **Saved**, **Modified**, or **Saved, not approved** when its folder changed on disk since I last approved it. A script with problems does not save, but for a write it declares that no plugin of this project offers, or one that does not write: that one only keeps it from launching.

## A new script, and Claude beside it

A new script becomes a **draft** with my first change, written to disk as I type, and named by **Create the script** (see [Create with Claude](with-claude.md#drafts)). **Claude** is docked on the right of the editor, for a draft and for a saved script: it writes the folder itself while the editor follows, and what it writes is approved only by my save or my launch. The dock folds to a rail; the editor keeps its room.

## Save

**Save** (<kbd>⌘ S</kbd>, <kbd>Ctrl S</kbd>) writes the script's folder: `script.json` and `script.ts`. My changes are kept while I go elsewhere (a test's run, the list), until I save them or **Discard my changes**.

A save is also my gesture of approval: Daive records the folder as I saved it on this machine, which is what lets an automation or a plugin start the script alone, and lets the script make the writes `script.json` declares without asking me. See [Automations and what runs alone](automations.md).

The approval covers the whole folder, not only the two files the editor shows, and the writes the **Writes** tab ticks. Beside **Save**, a note says what saving approves (**Approves 2 writes and 1 file**): open it to see each write the script would make without asking me, as the editor shows them before I save, marked **New** when I never approved it, and the other files of the folder (a helper, a data file) by path, each one that is new or changed since I last approved the folder marked (**N changed**). It says **Never approved** when I never ran or saved the script on this machine. What a system or an editor leaves in the folder (`.DS_Store`, `.vscode`, swap files) does not count, and is not listed. See [What a script may and may not do](limits.md).

While `script.json` declares a name that no plugin of the project offers as a write today (a function this Daive does not know, or one that only reads), saving approves nothing. The save goes through, but approved as declared, the script would make that write alone the day a plugin offers it, though I never saw it as one. So the **Writes** tab shows the name as a problem, the note says **Saving approves nothing** and marks it **Not a write today**, and the state says **Saved, not approved: a write to fix**. The script does not start while the name is there. Once a plugin offers it, its first start asks me first, naming that write; or saving it again approves it, as the note then says.

When the folder changed on disk since I last approved it (a `git pull`, another editor), the state says **Saved, not approved**, the note **Not approved as it is**, and it names the files that changed. **Save** then works with nothing edited: it approves the folder as it is.

While Claude is in a turn in the script, the bar says **Claude is writing** and **Save** is refused, with a banner that says why: it would approve what Claude writes at that moment. **Launch** waits for the turn to end too, for the same reason.

**Test**, beside **Launch**, runs what the editor shows without saving it, on example data if I like: a real run, where every write asks me, and that approves nothing (see [Try it before saving](test.md)). **Launch** needs a script saved without problems. If the folder changed on disk while I edit (by a colleague's `git pull`, by another editor), a banner says so: **Take the version on disk**, or **Keep mine** and save anyway. **Show the differences** compares them.

## Code

The code editor completes and checks the script as TypeScript, with the types of everything Daive gives it. Its errors are listed under it, with the line each one is on.

The **Functions** panel (**Show the functions**) lists everything a script can call: the functions of `daive:core` and one group per plugin that offers functions or a store. It searches by name, shows each function's documentation and an example, and a click inserts the call at the caret, with its import. Each function that writes says what a call does: **asks me first**, or **declared, does not ask** when the **Writes** tab ticks it (a test still asks).

Each kind of row a plugin keeps (`store.merge_request`) lists its fields with their types, the sources that hold it, and the import and read that narrows it by a field; **Insert a read of merge_request** puts that read at the caret, the field then its value to change. The code editor completes the fields of `where` and underlines one the kind does not have. See [The functions](functions.md).

## The sections

| Tab | What it sets |
|---|---|
| Identity | The name (its folder's), the title, the description; under **Running**, its effects, its time limit, and **Run it apart** (`isolated`). |
| Inputs and outputs | What the launch asks for and what the script gives back, each with a [type](scripts.md#types): field by field, or as a JSON Schema. **Example data** holds the values **Test** starts with. |
| Launch | The kinds of target it plugs onto, the value each target gives its inputs, whether its targets offer it, the stages, views or filters at which its button is offered first, whether it needs a workspace, and when it does, those it works in (all of them, or those I pick) and where it runs. |
| Writes | The functions that write it may call without asking me, once I approved it (`writes` of `script.json`), and the requests with a secret. |
| Secrets | What it may use of my vault, by name, and whether the vault approved it. See [Using a secret](secrets.md). |

**How it runs**, under **Running**, sums up the rules: where it runs, what it receives, what ends it, that it is my code with my rights, and what a test is.

## Writes

The **Writes** tab lists every function that writes, grouped by plugin, each with what it does and its id. Ticking one adds it to `writes` of `script.json`: once I save or launch the script, its calls go without asking me, also when an automation or a plugin starts it. A change of the folder afterwards waits for my yes before the script runs alone, and a test asks for every write all the same. A function left unticked asks me before each call, with what it sends. **Settings › Permissions** shows the writes of all my scripts together, each on **Ask** or **Auto**, and changes the same `writes`: a change there is a save, which approves the script.

A name in `writes` that no plugin of this project offers, or that does not write, is listed apart with why: **Take it out** removes it. When the code imports a function that writes and is not ticked, the tab says so: each of its calls will ask me.

## In VS Code

The same script opens in any editor. The `tsconfig.json` of its folder extends `scripts/.types/<name>.json`, which Daive writes and keeps current: the types of `daive:core`, of the actions and of the plugins, and the global types of the script's inputs. Until Daive has started once in a fresh clone, the editor says the extended file is missing. The web editor does not depend on it.
