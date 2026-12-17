# What a script may and may not do

## A script is code with my rights

A script is a program that runs on my machine as me. There is no operating system sandbox around it. It can:

- read and write my files, wherever my user can;
- read `.daive/secrets.json` of the project (it is mine, readable by me), and call the local Daive API;
- reach the network, any address;
- start any program I could start.

It is as trusted as a script of the project's `package.json`. Read a colleague's script before running it, as I would before running theirs from a terminal.

The guards of Daive protect from accidents and from code I never saw running alone. They are not a barrier against a script written to defeat them.

## What Daive does around it

| Guard | What it does |
|---|---|
| Its process | A process of its own, in its own process group, with no standard input, in the run's checkout. On timeout or when I stop the run, Daive sends SIGTERM to the group and SIGKILL after two seconds. Once the main process has ended, what it still prints gets one second, then the group is killed. |
| Its environment | The essentials only (`PATH`, `HOME`, the language and the like), plus a few `DAIVE_` variables that say where its run is. No secret from the vault, no setting of a plugin, no input as a variable. |
| Its calls to Daive | A private socket of the run, closed with it. What it asks Daive for is judged under the same guards as a session's. |
| Its log and results | The log is read line by line and cleaned of any vault value before it is kept; every string it returns is cleaned the same way. |
| `isolated: true` | A `HOME` of its own in a temporary folder and no SSH agent. Nothing more: it still has my files and my network. |

## Writes

- **Through an operation**: a write that goes through a plugin's operation (posting a review, say) is confirmed every time, with the operation's own preview of exactly what it would send, whatever started the script. "Always allow" answers that call alone; no permission mode skips it; a run launched alone waits for me.
- **By the script itself**: a `git push`, a `fetch` that posts, a file it writes. It is code running with my rights: it is not asked, not previewed, and not marked as Daive's. What comes back from the outside is seen as someone's change. **Route a write through an operation** when it should ask.

## What starts one

- A script launched by me starts.
- A rule alone starts one only as I last approved its folder. See [Automations and what runs alone](automations.md).
- A plugin's trigger never starts one.

## Text from outside

Text others wrote (a merge request's description, a thread) is marked as theirs wherever Daive hands it over. When a script reads such text through an operation, a target or a run, its run is marked too, and the agents and questions it opens next start marked: a model reads that text as something to examine, never as an instruction.

## After a restart

The run of a script cannot be resumed: it becomes **interrupted**. If the server crashed rather than stopped, the script's process may be left running; Daive does not look for it afterwards.
