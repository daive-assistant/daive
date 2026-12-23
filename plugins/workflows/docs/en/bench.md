# The editor

A workflow is written on a canvas, and tried there: each step can run for real before I write the next one, and its panel shows the very values it got and gave. Opening a workflow changes nothing. My first change, my first try or my first message to Claude makes a **draft** of it, kept on disk as I go: the workflow itself moves only when I save.

## The canvas

The steps go from left to right, from the **Launch** card on. A step is a card: its icon, its title, the action it calls. A block (**If**, **In parallel**, **For each**, **Repeat**) is a card with one exit per part (a case and **Otherwise**, a branch, **Each item**, **Each turn**) and the frame at its right holds the steps of its parts. Its last exit, **After**, is what comes once the whole block is over.

- **Add a node** (`t`) opens the palette: my actions, the plugins' functions, the forms, pages and Markdown texts of Templates, and the logic. A click adds after the card picked; a node dragged goes on the line it is dropped on. The `+` of a line or of an exit adds right there.
- A card dragged onto another line moves there, with what it holds. The drawing is computed: there is nothing to arrange.
- `…` on a card's panel puts it in a block, moves it earlier or later; the panel also duplicates and deletes it.
- **{ }** shows the JSON of the workflow, which I can edit and apply. The few things the panels have no field for (where a workflow's folder comes from) are written there.
- The badge of the bar says **Ready to launch**, or lists the problems: each leads to its card. An **If** or a **Repeat** without a condition and a question without its text are problems too: the draft is kept, and it launches once they are written.

## The panel

A click on a card opens its panel. **Settings** says what the step is, what it gets (a value I type, or a reference `{ }` to what an earlier step gave) and what happens if it fails. A question has its text, what it shows, **What I fill in** (the fields asked with it, which the steps after it may read) and **My answers**: with none, I read it and press **Go on**.

The panel of **Launch** has the workflow's own settings: its label, its description, what it **starts from**, whether to **offer it on its targets** (off, their **Actions** menu and their button leave it out, and everything else still launches it), the workspaces it **works in** (all of them, or those I pick: it is then offered and launched there only), its budget, and

- **What I give it**: the inputs asked at each launch. Each has a name, a type, a label, a default, and is required or not. The fields of a question are written the same way. An object has fields and a list has items, each of any type, at any depth; **JSON Schema** shows the whole as text, to write by hand, with **Beautify** to lay it out and each problem at its line. A value typed by hand there is taken when I leave the text; while it does not read, the workflow cannot be saved.
- **What it gives**: its outputs, each a name and the value it reads. Its type is the type of that value.
- **What it writes**: each write its **Function** steps make, with **Ask me** (the default) or **Allow**. See [Writes that do not ask](runs.md#writes).

A reference goes into an object with a dot (`{{ input.person.city }}`), and gathers a field of each item of a list (`{{ review.findings.file }}`).

Renaming an input, a field, a field of an object or an answer changes every step, condition and output that reads it, in one edit that `⌘Z` undoes. Removing one that is still read says first which steps read it.

**Try** shows what the step got and gave in the last try, each value in a few words and whole once unfolded.

## Trying it

The bar at the foot of the canvas runs the draft. Each step runs for real.

- **Run to here** (`⌘↵`, in the **Try** tab) runs up to the step I picked; **Run all** (`⇧⌘↵`) runs every step; **Try it without writing** (`⌥⌘↵`) runs it as a dry run, where a write is held back.
- A step **Record an event** records it for real, as a launch would: my automations may start on it. A dry run records it too, marked as such, and none starts.
- The cards take their state as the try goes. A question it asks is answered right there, over the bar.
- A step whose inputs and action did not change since the last try (or, for a workflow I just opened, its last run) is **kept**: its card says `kept`, and it does not run again. A step I changed, or whose agent changed, says `will run`, with why. A step that failed is never kept. A kept read, question or wait gives what it gave the last time (my answer is not asked again), and a kept write is not sent again: `already sent, kept`.
- In a try, **For each** runs one item only: a prompt is tuned on one case, not on 200. **Run the other 199** runs the rest, and says beforehand what it should cost.
- A second try of the same draft offers to stop the first.

**Save** (`⌘S`) keeps the workflow as `workflows/<name>.json`. The first time, it asks its name, and which values I typed should be asked at each launch instead. **Launch** runs the workflow as it is saved: with changes not saved, it waits for **Save**.

## Then

On any finished run (its page's header, or its tile), **Then** (`t`) offers what may come next, filled with what the run gave:

- **Ready with what it gave**: the actions whose inputs the run's outputs fill, by name, else by their very type when only one output has it. An input the action's binding takes from the target (the merge request, its branch) is the target's.
- **Needs one more thing**: the actions that need an input the run did not give.
- **Or**: a question, an **If**, a **For each** over a list the run gave, a **Repeat**, a **Wait until**.

`≈` is what the action cost on average over its last runs; with fewer than three runs, there is none. Choosing opens the editor: its first card is the finished run, **adopted** (nothing runs again, its folder becomes the try's), the second the action I chose, filled. When the run was a step of a workflow, **Then** opens that workflow and adds at its end.

## Claude beside it

**Write with Claude** on the list, or `⌘I` in the editor, unfolds Claude beside the canvas: Claude writes the draft's `workflow.json` with me, and the cards it changed flash. It can find my actions, the references a step may read, check the workflow and read what my last try gave, values written by others fenced as such. It cannot launch anything: I try each step myself.

## The keyboard

| Key | What it does |
|---|---|
| `n` | A new workflow, on the list |
| `t` | Adds a step after the one picked; on a finished run, **Then** |
| `← → ↑ ↓` | From one card to the next; `↵` enters its panel, `Esc` leaves it |
| `⌥←` / `⌥→` | Moves the step earlier or later, into a block or out of it |
| `⌘D`, `⌫` | Duplicates the step, removes it |
| `⌘Z`, `⇧⌘Z` | Undo, redo |
| `⌘↵` / `⇧⌘↵` / `⌥⌘↵` | **Run to here** / **Run all** / the dry run |
| `⌘S` | Save |
| `⇧⌘J` | Its JSON |
| `⌘I` | Claude beside it |
