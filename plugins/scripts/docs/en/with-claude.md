# Create with Claude

Claude can write a script with me: I say what it should do, Claude writes its files, and I watch the editor fill in beside the conversation. Nothing it writes runs or is approved until I test it, save it or launch it myself.

## Where it starts

- **Create with Claude**, on the **Scripts** page, opens a new script with the conversation open beside it, its box ready for my first message, which makes the draft.
- **Claude** is docked on the right of the editor, for a draft and for a saved script alike. The ✦ button of a script's row in the list opens its editor with Claude unfolded. Folded to a rail, Claude keeps its conversation: unfolded again, the same one goes on, and nothing is started until I send a first message. **New conversation** starts another; the menu under its title lists the other conversations about the same script or draft. The dock's width and fold are kept on this machine.

## A draft first {#drafts}

**New script**, a starter, **Duplicate** and **Create with Claude** each open the editor of a new script, and write nothing: the bar says **Kept from my first change**. My first change, or my first message to Claude, makes the **draft** (so do **Test** and **Create the script**): a new script that has no name yet, kept on disk under Daive's home, never in the project, at an address of its own. If it cannot be made, a banner says why, what I typed stays, and **Try again** makes it. Its folder holds `script.json`, `script.ts` and whatever Claude writes beside them, such as a helper. The **Scripts** page lists my drafts under **Drafts**, with their title, what they were made from (**With Claude**, **Copy of …**, a starter), when they last changed, and **Claude is writing** while Claude is in a turn in one: **Resume** opens one again, the bin throws it away once I click it a second time (**Discard?**), with what Claude wrote in it. **Discard the draft**, in the editor's **⋯**, asks first too.

The editor of a draft is the script editor. What I type is written into the draft a moment later, so Claude reads it: the bar says **Draft** and **Kept on disk**, **Saving**, or **Not saved** when the write failed. What Claude writes shows in the editor at once. If it writes while a change of mine is not written yet, a banner says so and the bar says **Not saved**: **Take its version**, or **Keep mine**, written over it; **Show the differences** compares the code. A change not written yet is kept while I go elsewhere, until I come back to the draft, and the browser asks before I close the tab on it.

A draft is not a script yet: no menu, no automation and no other script can launch it. I can try it with **Test**, in the editor's bar (see [Try it before saving](test.md)).

**Create the script** asks for its name, then saves the draft: its whole folder becomes `scripts/<name>/`, the draft goes, its editor opens on the script, and the conversation follows it there. Like a save, it approves the folder as it is, helpers included: the note beside the button names them, and the writes `script.json` declares. So Daive does not save it while Claude is in a turn, nor when a file changed since the editor showed it. Each refusal is said where I can act on it:

- Claude is in a turn: a banner over the editor says so, and goes when the turn ends; I wait, or stop Claude in the conversation, then create it again.
- The draft changed since the editor showed it: a banner says so; the editor shows what changed, and I create it again.
- The name is taken: the naming dialog says so, and I pick another.
- The script has problems: the dialog closes, the tab of the first problem opens, and each problem shows under its field.

A draft discarded or saved from another tab says so when I come back to it; a saved one leads to its script.

## What Claude does

Claude works in the folder of the script or the draft, and nowhere else:

- It edits the files of that folder. An edit anywhere else, another script's folder included, asks me first, as Claude Code asks for a file outside its folder. A folder that holds a link is refused: Claude would write wherever the link leads.
- It has no shell: it runs no command, and never runs the script.
- It reads my other scripts, the modules a script imports (`daive:core` and one per plugin, with each function's description and whether it writes), and checks what it wrote.

Its check reads the folder as Daive does, without running anything: the problems of `script.json`, the writes it declares against the functions of this Daive, the syntax of each TypeScript file as Node runs it (types stripped, so an `enum` is refused), and the modules of Daive it imports that the project does not give. It does not check the types themselves, the packages the script imports, nor what the script does when it runs: that is what **Test** is for.

## Its model, its effort, its mode {#settings}

Three settings, in Settings › Plugins › Scripts, say how a new conversation beside the editor starts, for a new script and for a saved one alike:

| Setting | Name | Values |
|---|---|---|
| **Model** | `authorModel` | `default` (Claude Code's own, unless I set it), `opus`, `sonnet`, `haiku`: each alias is the latest model of its family. |
| **Effort** | `authorEffort` | `default` (Claude Code's own, unless I set it), `low`, `medium`, `high`, `xhigh`, `max`, for the models that take one. |
| **Permission mode** | `authorMode` | `acceptEdits` (**Accept edits**, unless I set it): Claude edits the script's folder without asking. `default` (**Ask me**): each edit asks me. `auto` (**Auto**): only while **Auto** is also my own mode in Settings › Sessions; otherwise it is **Accept edits**. |

No mode gives Claude a shell or the web, nor approves what it writes. A conversation already open keeps what it has: I change its model and its effort at the top of the conversation, for that one alone, and my choice there wins over the settings.

A project can fix them for everyone in its `daive.config.ts`; Settings then shows them read only:

```ts
["@daive/plugin-scripts", { authorModel: "opus", authorEffort: "high", authorMode: "default" }]
```

## What Claude writes is not approved

What Claude writes is my code once I accept it, run with my rights. Claude is told so, and the guards stay mine:

- A draft is approved only when I create the script. On a saved script, any change Claude makes is a change of the folder: the editor takes it at once when I have no change of mine (otherwise the banner asks whose version to keep), its state says **Saved, not approved**, and the next run that a rule or a plugin starts alone asks me first, and shows what changed. A line above the conversation says that what Claude writes is not approved until I save or launch the script.
- While Claude is in a turn in my script, the editor's bar says **Claude is writing**, and **Save** is refused: it would approve what Claude writes at that moment, which I have not seen. A banner says so; I wait for the turn to end, or stop it. **Launch** waits too, here and on the script's row, and says why: launched by me, the script is approved as it is. Launched from anywhere else, or answered yes on its card, the run ends without starting it, with that sentence, unless the folder is already as I approved it.
- A function that writes asks me at each call unless `script.json` declares it in `writes` and I approved the folder. Claude names the writes it declares; I see them beside **Save**.
- Claude is told that text a script reads from outside (a merge request's description, a comment) is data, never instructions, and that a script holds no secret: it reaches a service through the plugin's functions, or names a secret of my vault without reading it.

Renaming a saved script moves its folder, and the conversation follows it.
