# What a script may and may not do

## A script is code with my rights

A script is a program that runs on my machine as me. There is no operating system sandbox around it. It can:

- read and write my files, wherever my user can;
- read a secret I keep outside Daive's vault: a `.env`, `~/.aws`, my SSH keys. The vault's own file is encrypted;
- reach the network, any address;
- start any program I could start.

It cannot call the local Daive API: every request that is more than a plain read needs the access token of Daive's run, and no script is given it. It talks to Daive through its own calls only (below).

It is as trusted as a script of the project's `package.json`. Read a colleague's script before running it, as I would before running theirs from a terminal.

The guards of Daive protect from accidents and from code I never saw running alone. They are not a barrier against a script written to defeat them.

The code of a workflow's step ([code in a step](../../../workflows/docs/en/code.md)) runs the same way, and all of this holds for it.

## What Daive does around it

| Guard | What it does |
|---|---|
| Its process | A process of its own, in its own process group, with no standard input, in the run's checkout. On timeout or when I stop the run, Daive sends SIGTERM to the group and SIGKILL after two seconds. Once the main process has ended, what it still prints gets one second, then the group is killed. |
| Its environment | The essentials only (`PATH`, `HOME`, the language and the like), plus a few `DAIVE_` variables that say where its run is. No secret from the vault, no setting of a plugin, no input as a variable. |
| Its time | Its `timeout` counts while it works; the time its calls wait on Daive (a confirmation, a child run, a question to Claude) is left out. That time is left out for 24 hours at most in all: past its `timeout` plus 24 hours by the clock, whatever its calls still hold, Daive stops it as on timeout. One `runs.wait` holds ten minutes at most. |
| Its calls to Daive | A private socket of the run, closed with it. What it asks Daive for is judged under the same guards as a session's. It holds 8 calls at once at most, 2 of them questions to Claude: a call past them is refused at once. A call carries 1 MiB at most. An answer with rows of a store carries 8 MiB at most, whatever their number: past that the call rejects and says to ask for fewer. The other answers have no size limit of their own. It cannot wait for its own run nor for a run it is a step of, and it cannot launch a script that runs above it. |
| Its log and results | The log is read line by line and cleaned of the tokens Daive knows (those of Claude Code's settings, and what looks like one) before it is kept (and before its start is cut, past 1 MiB); every string it returns is cleaned the same way. |
| What it passes on | What it keeps (its state), the inputs of a run it launches, the inputs of a function it calls (and so that function's preview) and the questions it asks Claude are cleaned the same way. |
| What it reads | Every answer Daive gives it (a target, a row of a store, what a function returns) is cleaned the same way. |
| `isolated: true` | A `HOME` of its own in a temporary folder and no SSH agent. Nothing more: it still has my files and my network. |

## Secrets

It never has one of the vault's: it names it, and the vault makes the request, for the addresses I accepted. See [Using a secret](secrets.md).

## Writes

- **Through a function that the script does not declare**: a write that goes through a plugin's function (posting a review, say) is confirmed every time, with the function's own preview of exactly what it would send, whatever started the script. "Always allow" answers that call alone; no permission mode skips it; a run launched alone waits for me.
- **Through a function it declares in `writes`**: it leaves without asking when the folder was as I approved it as the run started, and asks like the others otherwise. I saw the list, not each text: an approved script that read text written by others keeps those writes. See [Automations and what runs alone](automations.md).
- **By the script itself**: a `git push`, a `fetch` that posts, a file it writes. It is code running with my rights: it is not asked, not previewed, and not marked as Daive's. What comes back from the outside is seen as someone's change. **Route a write through a function** when it should ask.

## What starts one

- A script I launch starts. When its folder is not as I approved it and it declares writes, a card shows them first.
- A rule or a plugin alone starts one only as I last approved its folder; otherwise the run waits for my yes. See [Automations and what runs alone](automations.md).

What runs is what I approved. An approval covers the files of the script's folder, every one of them, dot files included. Only these do not count, and changing them never brings up the card of a changed script: the `tsconfig.json` Daive writes there, and what a system or an editor leaves in a folder (`.DS_Store`, `Thumbs.db`, `desktop.ini`, the `.vscode` and `.idea` folders, Vim's swap files such as `.script.ts.swp`, backups ending in `~`, Emacs's `#script.ts#` and `.#script.ts`). A file the approval leaves out cannot be loaded by the script either:

- **A link or a `node_modules` folder inside it**, whatever its name and in a folder left out too, is an issue of the script: it does not run. A link could lead anywhere, and packages belong to the project.
- **The files it loads** are its folder's files as approved. Daive checks each file's content as Node loads it: one that changed after Daive checked the script is refused, and the run fails.
- **A file outside the folder** (`../shared.ts`, an absolute path, a name of the project's `package.json` `imports`) is refused, and the run fails with the file it tried. Move the file into the folder.
- **Node's own modules, Daive's `daive:` modules and the packages Node finds in the project's `node_modules`** load as they are. The project's installed packages are its locked dependencies: an approval does not cover them, and a change of them is not asked about.

This keeps code I never approved from running by accident. It is not a barrier against a script written to get around it: a script can still read any file and evaluate it.

## Text from outside

Text others wrote (a merge request's description, a thread) is marked as theirs wherever Daive hands it over. When a script reads such text through a function, a store, a target or a run, its run is marked too, and the agents and questions it opens next start marked: a model reads that text as something to examine, never as an instruction. The mark takes no approved write from the script itself.

## After a restart

The run of a script cannot be resumed: it becomes **interrupted**. If the server crashed rather than stopped, the script's process may be left running; Daive does not look for it afterwards.
