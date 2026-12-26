# Writing an agent

The editor goes step by step: **Identity**, **Launch** (its inputs, its targets, where it is recommended, its folder), **Instructions**, **Result** (its output, its checks), **Session** (what it hears about, its model), **What it may do** and **Review**. The line of steps at the top ticks each one that holds something, says which are to fill in and counts their problems. A click on a step opens it: I can fill them in any order, and nothing I typed is lost between two. A title and instructions are enough: everything else is optional.

**Previous** and **Next**, at the foot, go from one to the other. **Review** says in a line what each step holds, with **Edit** to go back to it, and is where **Create the agent** is. A saved agent opens in the same steps, with **Save** at every one of them. A reload of a draft comes back to the step I was at; a saved agent opens at its first.

Beside the form when there is room, and under the review otherwise, **At launch** sums up what a launch will ask and where it will run, and the agent's file shows whether it is created, changed or unchanged.

## A draft first {#draft}

**New agent**, a template's **Use this template** and **Duplicate** each open the editor of a new agent, and write nothing: the header says **Kept from my first change**. My first change, or my first message to Claude, makes the **draft**: from then on it has an address of its own and is kept on disk as I type. If it cannot be made, a banner says why, what I typed stays, and **Try again** makes it. Until I create it, the **Agents** page lists it under **Drafts**, where **Resume** takes it up again and the bin throws it away. Leaving it costs nothing.

**Create the agent** saves the draft into the project's agents, as `agents/<key>.json`, and the editor goes on with the saved agent, its conversation with Claude still beside it. In a saved agent, **Save** (<kbd>⌘ S</kbd>, <kbd>Ctrl S</kbd>) writes its file; my changes are kept while I go elsewhere, until I save them or **Discard my changes**.

## Claude beside it {#claude}

Claude is docked on the right of the editor, folded or open. In a draft, it writes the draft's file and the form fills in as it writes; in a saved agent, it writes `agents/<key>.json`, and the form follows. It reads my agents, the kinds of target and the operations of Daive, and checks the agent as Daive sees it. Nothing is created or saved without my click.

- **Create with Claude**, on the **Agents** page, opens a new agent with the conversation open; my first message makes its draft.
- **Change with Claude**, the Claude button of a row, opens that agent's editor with the conversation open.

If Claude changes the draft while I type, a banner lets me take its version or **Keep mine**. If a saved agent changed since I started changing it (by Claude, by hand, or by a colleague's commit), a banner says so: **Reload** takes the file as it is, **Keep mine** lets my save replace it.

## Identity {#identity}

- **Title**: as the agent shows in menus and at launch.
- **What it does**: one sentence, shown in menus and before launching it.
- **Key**: the name of its file (`agents/<key>.json`) and of its runs, in lower case, digits and dashes. For a new agent, it follows the title until I change it. Renaming a saved agent renames its file, and the conversation with Claude beside the editor follows it (Daive waits for Claude's turn to end first); its past runs keep the old name.
- **Recommended button**: the button that offers the agent when it is recommended on a target. A **Button label** shorter than the title, such as “CI” for “Fix the CI”, an **Icon** with a search, and a **Color**. Left empty, the button shows the title and ▶, in violet. The preview shows the button as it will look. The icon and the color I pick are also the agent's own everywhere it shows: in the list of agents, the **Actions** menu of a target, the launch dialog, its runs and its schedules, with its title. Without a pick, it shows the robot, in violet.

## Inputs {#inputs}

An input is a value given at each launch: name, label, type and whether it is required. Its type decides the field of the launch (a branch, a link, a long text, a list to add to). An object has fields and a list has items, each of any type, at any depth; **JSON Schema** shows the whole as text, to write by hand, with **Beautify** to lay it out and each problem at its line. `{{ name }}` puts it in the instructions; each input says how often the instructions use it, or **unused**. An input the instructions use without declaring it is listed with **Declare**. An input a target fills is no longer typed at launch, and its row says so.

## Targets {#targets}

The kinds of target the agent is launched on: each target of those kinds offers it in its **Actions** menu, and the launch prefills its inputs. For each kind, an input may take a field of the target, or the target itself. Text written by others (a description, threads, a job's log) is quoted as untrusted. With no target, the agent is launched on a workspace, picked at launch.

**Offer it on its targets** is on for a new agent. Off, neither the **Actions** menu of its targets nor their button shows it, even where it is recommended: for an agent that only a workflow, a script or another agent uses. Everything else still finds it: a session, a script, a workflow, an automation, a schedule, and its own page. The file then says `"inMenus": false`.

**Works in** keeps the agent to one or more of my workspaces; it starts on **All my workspaces**. Kept to `api`, it is offered on the merge requests of `api` and on its folder, and nowhere else: not in another workspace's menus, not as a subagent in its sessions, and an automation or a schedule does not launch it there. The file names each workspace by its repository, else by its name, so that a teammate's machine finds its own. One this machine does not have says **not here**; I can take it out.

Under the targets, a line says whether the agent is also **offered as a subagent** in the sessions that work on what it is bound to (see [Agents as subagents](subagents.md)), or why it is not: an input it requires has no source, so nobody would fill it there.

## Recommendation {#recommend}

The stages of a target, the views or the filters where the agent is the next thing to do, such as “Pipeline failed”. There, a button offers it before the menu; it opens the same launch: nothing starts without me. The section shows only when one of its kinds has stages, views or filters.

## When something happens {#subscriptions}

While one of the agent's sessions is active, Claude can hear about events that happen to what the session works on: a merge request that now conflicts, a pipeline that finishes. **Add an event** adds one; eight at most, and the section needs a kind of target under **Targets**, since events happen to targets. For each:

- **When**: the event, among those the plugins of the project tell about the agent's kinds of target. **Only if** filters on its fields, in the grammar of the automations' conditions; an event with no field to filter on says so.
- **Tell Claude**: what Claude reads when it happens, with `{{ target }}`, `{{ at }}` and the event's own fields; **Insert** puts one at the cursor. Text written by others that comes with the event is fenced as data.
- **Offer**: one of my other agents Claude may run as a subagent for it, and whether Claude **asks me** first (the default) or **runs it alone**. Alone is my yes, on this machine: it is kept in Daive's own folder, not in the agent's file, and it holds only for what I saw. If the text, the filter or the offered agent changes, the choice goes back to **asks me** and says so.
- **In the last 30 days**: below each event, the editor replays the journal against the agent's runs and says how many times Claude would have been told, on how many runs, and how many events the filter left out. Unfolded, it shows the exact text Claude would have read. It follows what I type, before I save.

An event that does not hold together (an input the event does not give, an event no plugin tells now, an offered agent that does not exist, that is the agent itself, or that works on another kind of target) is cut alone: its row says why, and the agent starts as it would without it. Changes reach its next runs; a session already open keeps what it started with. The [subagents page](subagents.md) tells what happens in the session.

## Placement {#placement}

The folder its session works in: the workspace's **Main folder**, as it is; an **Isolated copy**, a worktree named after an input (or after the agent); or the **Target's branch**, in a worktree, when one of its targets has a branch. I find the worktrees Daive makes in **Workspaces**. The workspace is picked at launch, or follows the target.

## Instructions {#instructions}

What Claude reads when the session starts, in Markdown, written as I would tell Claude in the terminal: the task, the expected result, where to publish. An input between double braces, such as `{{ mr }}`, is replaced by its value at launch, an object or a list as JSON; **Insert** puts an input at the cursor. **Variable** does the same for a constant of the project (**Tooling › Variables**), written `{{ vars.backendDevs }}` and replaced by its value when the session starts. Text written by others is fenced and given to Claude as data, never as instructions; so is the value of a variable I did not save or approve on this machine. The session has my Claude Code settings, skills and plugins, and I can answer it during the run.

## Output {#output}

At the end of each answer, Claude declares a verdict: OK, Blocked or Failed, with a summary and a link. The **Output** section says what it gives back on top of it:

- **None**: the verdict only.
- **Fields**: named, typed values, shown as a list on the run's page. For each field, I describe in English what Claude puts in it: that is what it reads. They are typed as the [inputs](#inputs) are, objects and lists included. A target, at any depth, is given by its reference or its URL.
- **Text**: a text in Markdown, shown as it is.

If Claude answers OK without the required fields, or with a value that does not fit, Daive asks it again, twice at most; then the run fails, saying which field is missing. A Blocked or Failed verdict needs no output. A preview, under the section, shows the output with sample values.

## Checks {#checks}

Commands Daive runs in the run's folder once Claude says it is done, such as `pnpm test --filter billing` or `pnpm typecheck`: they decide whether the run succeeded, not Claude's verdict (see [checks](runs.md#checks)).

- **Add a check** adds one, named `test`, then `types`, `lint`, `build`; five at most. A name is lower case letters, digits and dashes, each name once; the command is one line, run by my own shell; the seconds before it is stopped are ten minutes when empty, between 1 second and 30 minutes otherwise.
- They run in the order of the list. To move one, I drag its grip; with the keyboard, I focus its grip and press <kbd>Alt ↑</kbd> or <kbd>Alt ↓</kbd>, or <kbd>Space</kbd> to lift it, the arrows to move it and <kbd>Space</kbd> to drop it. **Save** keeps the new order in the file.
- **Give the work back once when a check fails**, on by default: Claude gets what the failed commands printed and one turn to fix the cause, then the commands decide. Off, the file says `"repair": false`.
- Removing the last check removes `checks` from the file.

They run in my own shell, with my rights, on the code Claude just wrote: **it is not a sandbox**. What I approve is the command in that workspace, not the code it runs.

## Model and effort {#model}

- **Model**: **Default** is the one of my Claude Code settings; or **Opus**, **Sonnet**, **Haiku**, or **Other**, a full model id. An alias follows the latest version; a full id pins it.
- **Effort**: how hard the model thinks, from **Low** to **Maximum**; **Default** is my Claude Code settings', or the model's. More effort is slower and costs more.

## Autonomy {#autonomy}

With **Ask me** (the default), Claude asks me before it edits a file or runs a command; with **Auto**, it acts without asking, except for what must be confirmed; with **Plan first**, it proposes a plan and waits for my approval. **Settings › Permissions** shows the autonomy of all my agents, and changes it there.

Whatever the autonomy, every operation that writes outside asks me at each call. An automation that launches the agent alone gives its session my default permission mode at most: with nobody there, it never runs a command without asking, even when the agent says **Auto**. An automation I released myself keeps the agent's autonomy.

## What Claude can call {#tools}

What its sessions can call beyond Claude Code's own tools: the **Operations** of plugins, such as reading a merge request or posting a review. The operations of its kinds are offered first; **Another operation** finds the others. A writing operation is marked **asks me**: each call shows me what will leave and waits for my yes.

An operation no plugin of the project brings is reported without preventing the save.

## Limits {#limits}

- **Turns per answer**: beyond it, Claude stops in the middle of its work and the run fails with the limit badge; a worktree may stay half changed, so I set it well above the need. Cost is shown, never limited.
- **Effects**: **Read only**, **Changes local files** or **Writes outside**: what the agent does to the world, shown before launching it.

## Problems {#problems}

Each problem shows under its field. If I save with a problem, the editor opens its step and takes me to it; the bar at the bottom counts them, and a click goes to the first. A kind of target or an operation that no plugin of the project brings is reported without preventing the save: the agent works once the plugin is listed in the project.

**At launch** sums up a launch: the inputs to type or filled, the folder, the session and its verdict.
