# The bench

The bench is where a workflow is written, and it is a real run: each step runs for real before I write the next one, and the panel of a step shows the very values it got and gave. A workflow I kept and a new one open the same bench, always on a draft of their own: what I change is not the workflow until I save it.

## Then

On any finished run (its page's header, or its tile), **Then** (`t`) offers what may come next, filled with what the run gave:

- **Ready with what it gave**: the actions whose inputs the run's outputs fill, by name, else by their very type when only one output has it. An input the action's binding takes from the target (the merge request, its branch) is the target's.
- **Needs one more thing**: the actions that need an input the run did not give.
- **Or**: a question, an **If**, a **For each** over a list the run gave, a **Repeat**, a **Wait until**.

`≈` is what the action cost on average over its last runs; with fewer than three runs, there is none. Choosing opens the bench: its first card is the finished run, **adopted** (nothing runs again, its folder becomes the try's), the second the action I chose, filled. When the run was a step of a workflow, **Then** opens that workflow and adds at its end.

## Trying it

- **Run to here** (`⌘↵`) runs up to the step I picked; **Run all** (`⇧⌘↵`) runs every step; **Try it without writing** (`⌥⌘↵`) runs it as a dry run, where a write is held back.
- A step whose inputs and action did not change since the last try is **kept**: its card says `kept`, and it does not run again. A step I changed, or whose agent changed, says `will run`, with why. A step that failed is never kept. A kept read, question or wait gives what it gave the last time (my answer is not asked again), and a kept write is not sent again: `already sent, kept`.
- In a try, **For each** runs one item only: a prompt is tuned on one case, not on 200. **Run the other 199** runs the rest, and says beforehand what it should cost.
- A second try of the same draft offers to stop the first.

**Save** (`⌘S`) keeps the workflow as `workflows/<name>.json`. The first time, it asks its name, what it starts from, its budget, and which values I typed should be asked at each launch instead.

## Claude beside the bench

**Create with Claude**, or `⌘I` on the bench, docks Claude beside it: Claude writes the draft's `workflow.json` with me, and the cards it changed flash. It can find my actions, the references a step may read, check the workflow and read what my last try gave, values written by others fenced as such. It cannot launch anything: I try each step from the bench.

## The keyboard

| Key | What it does |
|---|---|
| `n` | **New**, on the list |
| `t` | **Then**: after the step picked, or after the run shown |
| `← → ↑ ↓` | From one card to the next; `↵` enters its panel, `Esc` leaves it |
| `⌥↑` / `⌥↓` | Moves the step earlier or later, into a block or out of it |
| `⌘↵` / `⇧⌘↵` / `⌥⌘↵` | **Run to here** / **Run all** / the dry run |
| `⌫`, `⌘Z`, `⇧⌘Z` | Remove the step, undo, redo |
| `⌘S` | Save |
| `⌘I` | Claude's panel |
