# A run of a workflow

A workflow's run launches each of its steps' actions as a run of its own, a child of the workflow's: each child is listed under it, gets no wider rights than the workflow (`narrow`), and works in the workflow's folder. The run's page draws the same canvas as the editor, each card in its state, with what it spent of its budget (`$8.40 of $10`) and **Edit**. A card picked shows what its step was given and what it gave; under a **For each**, it opens on the item that needs me first. A **For each** lists its items with what needs me, what failed and what works first; the items done fold under **Show the 96 done**. **Try again** on a failed step runs that step and what follows.

## What it asks me

A run asks me through Daive's own questions, at the head of its page and in **Needs me**, never a card of its own:

- a question of an **Ask me** step, its children's questions included;
- every write, every time, with exactly what leaves, unless I [allowed it](#writes) in the workflow;
- its budget reached;
- after a restart, what was cut;
- the code of a step that is not as I approved it, when nobody watched the launch: its card shows the code whole;
- a target named by text written by others, when I did not launch the run myself.

## Writes that do not ask {#writes}

In the panel of **Launch**, **What it writes** lists each write the **Function** steps make (a label, a description), with **Ask me** or **Allow**. What I allow is kept in the workflow's file:

```json
{ "writes": ["gitlab.add_labels", "gitlab.update_description"] }
```

- My save approves it, for the workflow as it is, on this machine. An allowed write then leaves without a card, an automation's run included, and leaves its line in the run's log (`approved beforehand`).
- Once the file changes otherwise (a `git pull`, an edit by hand), every write asks again until I press **Approve** there, or save it.
- A try always asks, and a dry run sends nothing. The setting of GitLab or Linear that refuses writes still does.
- The code of a **Code** step always asks. An action (a script, another workflow) follows its own settings.
- A save is refused while Claude is changing a workflow that allows writes: it would approve what I have not seen.
- **Settings › Permissions** shows the writes of all my workflows, each on **Ask** or **Auto**: a change there is a save of the workflow, which approves it.

## Its budget

A workflow has a budget, `$10` without one. The money spent is what its children cost, the ones still at work included (an estimate by Claude Code). Once it is reached, the run asks me: **Go on** adds as much again, **Stop here** ends it.

## When Daive restarts

The run picks up from its journal: the steps done are read back, never run again.

- A question or a wait comes back as it was: the same question, the time it waits for kept from the first time. A question I already answered is not asked again.
- A run whose steps waited (on agents at work, on a time, on a pipeline) still waits after the restart and picks up on its own: a wait goes on where it was, and work that was cut asks once, **Resume them** or **Leave them stopped**, for all the steps that were working.
- A write that may have left before Daive stopped is never sent again in silence: the run asks whether it was sent.
- The code of a step that was cut while it ran asks **Run it again** or **Skip it**: Daive cannot know what it had done.

A run keeps a copy of its workflow: changing or deleting the file while it runs changes nothing for it. The agents it calls are read when each of them starts.

## Waiting for a state

**Wait until** reads the target again before it judges, every two minutes and whenever the plugin that follows it hears of a change. With **Ignore what was already there when “fix” began**, a pipeline that finished on the old commit during « Fix » is not taken for the new one. A wait whose limit passed while the machine slept reads once more before it gives up. A target that its plugin does not follow cannot be waited on: the step fails at once, and the editor says so beforehand.
