# Try it before saving

**Test**, in the editor's bar (beside **Launch** on a saved script, beside **Create the script** on a draft), runs the script as the editor shows it, saved or not, without saving it and without approving anything. It works on a saved script and on a draft alike.

## What it runs

**Test** freezes a copy of the script: `script.json` and `script.ts` as the editor shows them, and the other files of its folder (a helper, a data file) as they are on disk at that moment. Then the launch dialog opens on that copy, as it would on the script: I give its inputs, pick its target or its workspace, and launch.

The copy runs as the script would: the same process, the same limits and time limit, the same run page and log. Its packages are found as from the script's place in the project, `scripts/<name>/`. Its title says it is a test, “Test of Count my open merge requests”, so its run never passes for the script's. On its run page, **Edit the action** (in **⋯**) leads back to the script's editor, where what I did not save is still there.

What I change in the editor afterwards does not touch a test already made: **Test** again makes a new copy. Two tests run side by side without mixing.

## What it may do

A test is a real run, with my rights, on real services. What protects me is the same as for the script, made stricter:

- **Every write asks me**, at each call, with what will leave, even a write that `script.json` declares and that I approved. A test leaves nothing out without my yes.
- **It approves nothing.** Testing a script does not approve its folder, and does not count as my launch: an automation that starts the script still finds it as I last approved it.
- **Only I launch it**, from the editor. No menu, palette, automation, plugin or other script offers it or can launch it.
- **Its state is its own.** A test reads the script's state as it is when the run starts, and keeps what it changes for that run alone: the script's state is never written by a test. A draft's test starts with an empty state.

A script with problems is not tested: **Test** says so, and the editor opens the tab of the first problem and shows each one under its field, as for a save.

## What stays of it

The run stays in the runs, with its log and outputs, like any other. The copy is cleared later: when I make a new test, or when Daive starts again, once no run of it is still going and an hour after it was made. A test whose copy was cleared can no longer be launched: **Test** again.

A test is not a guard against my own code: it is my code, run with my rights. See [What a script may and may not do](limits.md).
