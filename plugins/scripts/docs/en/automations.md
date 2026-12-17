# Automations and what runs alone

A script is launched by me, by an automation (a rule of the **Automations** page), or as a step of another run. Who is behind the run decides whether the script's program starts.

| Who launched the run | Does the script start? |
|---|---|
| Me, from the launch dialog, or a firing I released | Yes. The folder is recorded as I approved it. |
| An automation that fired alone | Only if the folder is as I last approved it on this machine. Otherwise the run waits on a card (below). |
| A plugin's trigger | Never. The run fails before anything starts. |
| A step of another run (`scripts.run`, `actions.launch`) | As the run it is a step of. |

## A rule alone starts only an approved folder

Scripts live in git: a colleague's change arrives by `git pull`, and an automation could then run code I never saw. So an automation that fires alone starts a script only when its whole folder is as I last approved it on this machine. I approve a folder in two ways: by **saving** the script in Daive's editor, or by **launching** it myself.

When the folder is not as I approved it, the run waits and tells me. Its card reads "The script `x` changed since I last ran or saved it", lists the files that changed, and links to the editor:

- **Run it** approves the folder as the card showed it, and starts the script.
- **Do not run** ends the run with that sentence.

A folder that changed again while the card waited is asked again: what I approve is what runs. A script I never ran or saved on this machine says so instead ("I never ran or saved the script"), and lists all its files.

The approvals are a file of Daive's folder of the project, on this machine, never in git. Only my saving in the editor and my own launch write it: nothing a script or a session calls can.

## A plugin's trigger never starts a script

A plugin may launch an action when something happens in it, with nobody behind. A script is never started this way: the run fails with a sentence that says a plugin launched it. To run a script on an event, I make an automation of my own, and my approval above applies.

## Writes and agents under a rule alone

A write asks me, as everywhere: when a script run by an automation calls an operation that writes, the run waits and a notification tells me; the card shows exactly what will leave. An agent the script launches is attended in the same way as the script's run, and its session runs in my default permission mode at most.

The caps of automations hold: starts per day and per rule, depth, the same target, at once, and the global pause (Settings › Automations).

## A loop through a script

What a script does itself toward a service is not an operation of Daive, so Daive does not mark it as its own: when its effect comes back, it comes back as someone's change, and an automation may fire on it. The caps above are what stops a loop. To keep a write from echoing into automations, route it through an operation.
