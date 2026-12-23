# Automations and what runs alone

A script is launched by me, by an automation (a rule of the **Automations** page), by a plugin, or as a step of another run. Who is behind the run, and whether the script's folder is as I approved it, decide two things: whether its program starts, and which of its writes leave without asking me.

| Who launched the run | The folder is as I approved it | It is not |
|---|---|---|
| Me, from the launch dialog, or a firing I released | It starts. The writes it declares do not ask. | When it declares writes, a card shows them and the files that changed: my yes approves the folder and starts it. When it declares none, it starts, and my launch approves the folder. |
| Claude, from a card in a session, that I launched (`core_launch`) | It starts. The writes it declares do not ask. | It starts and approves nothing: every write asks. My yes on the card is a yes to this launch, not to the folder: Claude may have just rewritten it. |
| A step of a run of mine (`scripts.run`, `actions.launch`) | It starts. The writes it declares do not ask. | It starts and approves nothing: every write asks. |
| Claude, by calling a tool that runs it (an MCP Tool, a template it shows), or a step of that run | It starts. The writes it declares do not ask. | The run waits on a card until I say yes: Claude may have just written it. |
| An automation or a plugin alone, or a step of its run | It starts. The writes it declares do not ask. | The run waits on a card until I say yes. The card names who started it. |

A script Claude launches never starts alone: a card in the conversation shows what will run, and I may correct it before I launch. Claude cannot launch a test of a script, an action kept out of the lists, or one of my agents (an agent works in the conversation, as a subagent). It can stop only the runs it launched, never one I launched myself.

The writes are those `script.json` declares in `writes`. Those made with a secret wait for the vault's approval too, which this table does not give: see [Using a secret](secrets.md). Every other write asks, whoever launched the run. A test (**Test** in the editor) starts as I launch it and approves nothing: every write of it asks, declared or not (see [Try it before saving](test.md)).

## What I approve

Scripts live in git: a colleague's change arrives by `git pull`, and an automation could then run code I never saw. So I approve a **folder**: every file of it, as it is at that moment on this machine, with the writes its `script.json` declares. I do it in three ways:

- by **saving** the script in Daive's editor;
- by **launching** it myself, when it declares no write;
- by saying yes on the card below.

None of them approves the folder while Claude is in a turn in it ([Create with Claude](with-claude.md)): what it writes at that moment, I have not seen. A save is then refused, and a run I launch, or my yes on its card, ends without starting the script, saying why. A script whose folder is already as I approved it starts as usual, and a step approves nothing anyway.

The approvals are a file of Daive's folder of the project, on this machine, never in git. Nothing a script or a session calls can write it.

Before any run, the catalog says it: a script whose folder was never approved here, or changed since, carries "The script's folder was never approved here, or changed: its runs will wait for me." Whatever lists the script (a schedule, the launch dialog) can show it, and it goes away as soon as I save, launch or say yes.

## The card

When a folder has to be asked about, the run waits and tells me. The card reads "The script `x` changed since I last ran or saved it", or "I never ran or saved the script", and shows:

- who started it, when I did not: the name of my automation, or of the plugin's trigger or rule;
- the files that changed;
- each write the script would make without asking me, by what the function does, with its name;
- a link to the script's editor.

**Run it** approves the folder as the card showed it, and starts the script. **Do not run** ends the run with that sentence. A folder that changed again while the card waited is asked again: what I approve is what runs.

## A variable someone else changed {#variables}

A script may read [the variables of the project](functions.md#the-variables-of-the-project). They live in git too, and a value decides what a script does: whom it asks for a review, where it posts. So a script is as I approved it only when its folder is, **and** every variable it uses has the value I saved or approved on this machine.

When one has not, the table above treats the script as a changed one. The card shows the value of each such variable, and my yes is worth this run only: it approves no variable. **Approve** on the variable's page, in **Tooling › Variables**, brings the script back to normal, and so does the value I had approved coming back.

## The writes a run may make

A run gets the writes its folder declared when the run was admitted, read with the very files that were judged. What `script.json` says later gives the run nothing, and neither does anything the script says. A run I start again is judged again.

The log of the run keeps each write, with whether I confirmed it or approved it beforehand, and one line more when it then failed.

**An approved script that read text written by others keeps its approved writes.** Reading a merge request's description does not make them ask again. My code decides what to write, within a list I saw, and the plugin makes the text it posts inert: it mentions nobody and runs no command of the service. The agents and the questions the script opens after that reading stay marked, as everywhere. So I declare a write only where I would let my code make it whatever it just read. A function whose text comes straight from Claude or from a thread is better left asking.

## Writes and agents when nobody is watching

A write the script does not declare asks me, as everywhere: the run waits, a notification tells me, and the card shows exactly what will leave. An agent the script launches gets what the script's run may do, never more (who answers for it, the widest mode, how deep and how many more runs its tree may start), and its session runs in my default permission mode at most.

The caps of automations hold: starts per day and per rule, depth, the same target, the places of the queue for what starts alone, and the global pause (Settings › Automations). A plugin's trigger holds to them too: during the pause or with every place taken, its run waits in the queue; past its own starts of the day, it waits there for my go-ahead. It is never refused for them.

## A loop through a script

What a script does itself toward a service is not a function of a plugin, so Daive does not mark it as its own: when its effect comes back, it comes back as someone's change, and an automation may fire on it. The caps above are what stops a loop. To keep a write from echoing into automations, route it through a function.
