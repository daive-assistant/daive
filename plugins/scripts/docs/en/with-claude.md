# Create with Claude

Claude can write a script with me: I say what it should do, Claude writes its files, and I watch the editor fill in beside the conversation. Nothing it writes runs or is approved until I test it, save it or launch it myself.

## Where it starts

- **Create with Claude**, on the **Scripts** page, opens a new draft with the conversation open.
- **Claude**, beside the editor, opens the conversation about the script or the draft the editor shows. Closing it keeps it: the next time, the same conversation goes on; its menu starts a new one.

## A draft first {#drafts}

**New script** and **Create with Claude** each open a **draft**: a new script that has no name yet, kept on disk under Daive's home, never in the project. Its folder holds `script.json`, `script.ts` and whatever Claude writes beside them, such as a helper. The **Scripts** page lists my drafts under **Drafts**, with their title and when they last changed: **Resume** opens one again, the bin throws it away, with what Claude wrote in it.

A draft is not a script yet: no menu, no automation and no other script can launch it. I can try it with **Test**, in the editor's bar (see [Try it before saving](test.md)).

**Create the script** names the draft and saves it: its whole folder becomes `scripts/<name>/`, the draft goes, and the conversation follows the script there. Like a save, it approves the folder as it is, helpers included: the editor names them beside the button. So Daive does not save it while Claude is in a turn, nor when a file changed since the editor showed it: I look at what changed, then save again.

## What Claude does

Claude works in the folder of the script or the draft, and nowhere else:

- It edits the files of that folder. An edit anywhere else, another script's folder included, asks me first, as Claude Code asks for a file outside its folder. A folder that holds a link is refused: Claude would write wherever the link leads.
- It has no shell: it runs no command, and never runs the script.
- It reads my other scripts, the modules a script imports (`daive:core` and one per plugin, with each function's description and whether it writes), and checks what it wrote.

Its check reads the folder as Daive does, without running anything: the problems of `script.json`, the writes it declares against the functions of this Daive, the syntax of each TypeScript file as Node runs it (types stripped, so an `enum` is refused), and the modules of Daive it imports that the project does not give. It does not check the types themselves, the packages the script imports, nor what the script does when it runs: that is what **Test** is for.

## What Claude writes is not approved

What Claude writes is my code once I accept it, run with my rights. Claude is told so, and the guards stay mine:

- A draft is approved only when I save it. On a saved script, any change Claude makes is a change of the folder: the next run that a rule or a plugin starts alone asks me first, and shows what changed.
- While Claude is in a turn in my script, **Save** is refused: it would approve what Claude writes at that moment, which I have not seen. I wait for the turn to end, or stop it.
- A function that writes asks me at each call unless `script.json` declares it in `writes` and I approved the folder. Claude names the writes it declares; I see them beside **Save**.
- Claude is told that text a script reads from outside (a merge request's description, a comment) is data, never instructions, and that a script holds no secret: it reaches a service through the plugin's functions.

If Claude changes the draft while I type, a banner lets me take its version or **Keep mine**. Renaming a saved script moves its folder, and the conversation follows it.
