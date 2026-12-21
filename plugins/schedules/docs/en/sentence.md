# Write it as a sentence, read it as a day

**Schedules** is one page. At its head, a line where I write what should happen, and when. Under it, the agenda: today from this morning, a line **now** in the middle, then the days ahead. On its right, every schedule, or the one I open.

## Write a schedule

`n` goes to the line. I write a sentence:

- `every weekday at 8, summarize what merged yesterday in api`
- `every monday at 9, weekly digest in api`
- `every 15 minutes from 8 to 19 on weekdays, fix the pipeline`

Daive reads it on the spot, in my browser: nothing is sent anywhere, and nothing is created before I press `↵`. Under the line, it shows what it understood, in three pieces:

- **When**: the moment, as Daive will say it back (“Every weekday at 08:00”). With no time said (“every monday”), it takes 09:00 and says **09:00, not said**.
- **Runs**: an action named by its label or its name (“weekly digest”, “fix-the-pipeline”), after a verb if I like (“run”, “start”, “launch”). When the sentence names no action exactly, the rest of it, word for word, is the message of a **new session**: what Claude receives, in a session of its own.
- **In**: the workspace, said at the end of the sentence (“in api”). With one workspace only, it is that one.

Each piece is a button (`Tab` goes to them, `↵` opens one): the moment opens its full editor, the action the list of actions with their inputs, the workspace the list of workspaces. Correcting a piece does not rewrite my sentence.

While I type, up to three close actions are offered under the line: `↓` then `↵` takes one. Daive never takes a close action in my place: a name it does not know is a message.

Then come the next three times, how often it runs (“1 run a day”), what it does with a time missed (“up to 12 hours late”), and how it starts:

| When | The line says |
|---|---|
| An agent | It starts as a dry run: what it would send through Daive is kept, not sent. |
| A script | It starts as a dry run, but its own code runs for real: only what it sends through Daive is held. |
| A new session | It asks me first each time: a new session cannot run as a dry run. |
| A new session more than 4 times a day | It is refused: that would fill my sessions. **Make it an agent** opens a new agent. |
| An action that opens Claude more than every 15 minutes | It is refused. |
| One time only (“tomorrow at 14:00”) | **Launch at** opens the launch dialog, its start “Not before 14:00”. It is a launch, not a schedule. |
| No moment | It says what I could write instead. |

`↵` creates it, on this machine, and opens it. `Esc` clears the line.

When nothing is scheduled yet, the page offers three sentences to start from: a click puts one in the line, it creates nothing.

## Read the day

The agenda goes down from this morning to the days ahead, seven at first, then **Show the next week**. What already happened today is above **now**: when it ran, how it went, how long it took, how late when Daive was not running at its time (“Ran 52 min late”), what waits for me. What comes is below, with how long until then.

- A schedule that runs more than 6 times a day holds on one line a day (`↻`): how many times, how many failed, and for what comes, when the next one is and how many follow.
- What did not happen is counted, never a line each: “Skipped 2 times: its last run had not ended”, “Missed 3 times: Daive was not running until 09:10”.
- A day shows 20 lines at most, then “and 34 more”.
- Midnight is this machine's. Below 900 pixels wide, the schedules go under the agenda.

When a schedule is open, the agenda keeps only its lines clear.

## Where a schedule stands

Each schedule says where it stands with an icon and a word. The first of these that holds wins:

| State | What it means |
|---|---|
| **Unreadable** | Its file does not read as a schedule, or a newer Daive wrote it. It does not run until the file is fixed. |
| **File gone** | Its file is gone, maybe on another branch. It does not run. **Forget it** removes what this machine knows. |
| **Action gone** | Its action is not in this project now. It does not run. |
| **Needs a folder** | No workspace here is its repository. I pick one for this machine. |
| **Off here** | It does not run on this machine. |
| **Paused** | Nothing rings before the day it resumes; what it skips meanwhile is not caught up. |
| **Needs my approval** | Its runs started alone would wait for me: a script whose folder was never approved here, for one. |
| **Asks first again** | Its runs failed 3 times in a row while alone: it asks me again, with the last failure. |
| **Asks me again** | Its moment, its action or an input changed since I let it start alone. |
| **Dry run** | It starts on its own as a dry run, until I **Go live**. |
| **Asks first** | Each time waits for my go-ahead. |
| **Alone** | It starts on its own. |

The menu's **Schedules** shows how many schedules ask first again or need my approval.

If the automations are paused (Settings › Automations), the page says so at its head: nothing starts.

## Without the mouse

| Key | Where | What it does |
|---|---|---|
| `n` | the page | go to the line |
| `↵` / `Esc` | the line | create (or launch at, for one time) / clear |
| `Tab`, `↓` | the line | the pieces understood / the close actions |
| `j` `k` | the agenda or the list | next line, previous line |
| `←` `→` | the page | the agenda, the list |
| `↵` | a line | open its run when there is one, else its schedule |
| `e`, `r`, `p` | a line or an open schedule | edit, run now, pause |
| `l` | an open schedule, as a dry run | go live |
| `⌘S` / `Esc` | its form / an open schedule | save / close (it asks when something changed) |
| `/` | the page | filter the schedules by label, action or folder |

The palette (`⌘K`) offers **New schedule**, and **Open** and **Pause** for each schedule.
