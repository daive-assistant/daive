# Write a schedule, read the week

## Write a schedule

**New schedule** (`n`) opens its form, in four steps:

1. **Name and time**: its name, and when it rings: once, at intervals, every day, some days, every month, or a cron expression. Under it, its next five times, and the last week it would have had (see [Last week in Daive](late.md)).
2. **What it runs**: a new session with its message, an agent, a script, or another action of the project that needs no target, with the values it starts with. What I leave empty is said: its default, or that the run asks me. Then its workspace, among those its action works in; nothing is asked for a script that needs none.
3. **How it runs**: what it does with a time missed, and how it starts.
4. **Review**: what each step holds, in a line, with **Edit** to go back to it.

The line of steps at the top says which are to fill in; I can open any of them at once, in any order. What is still to fill in shows at the foot of the form too. **Create the schedule** is on the last step, and `⌘S` creates from any: it writes the file, turns the schedule on here, and opens its page. A schedule of mine opens in the same steps, with **Save** at each.

Until then it is a **draft**: kept on this machine from my first change, never in git, listed above my schedules. A draft runs nothing, whatever it says.

### From a sentence

At the head of the first step of a new schedule, I can say it in a sentence, and `↵` fills every step with it:

- `every weekday at 8, summarize what merged yesterday in api`
- `every monday at 9, weekly digest in api`
- `every 15 minutes from 8 to 19 on weekdays, fix the pipeline`

Daive reads it on the spot, in my browser: nothing is sent anywhere, and nothing is created. It shows what it understood:

- **the moment**. With no time said (“every monday”), it takes 09:00 and says so;
- **the action**, named by its label or its name (“weekly digest”, “fix-the-pipeline”), after a verb if I like (“run”, “start”, “launch”). When the sentence names no action exactly, the rest of it, word for word, is the message of a **new session**. A close name is offered, never taken in my place;
- **the workspace**, said at the end (“in api”). With one workspace only, it is that one.

What the sentence does not say stays as it was in the form.

### With Claude

**Create with Claude** opens the same form with Claude beside it. I say what I want; it looks at the actions and the workspaces of the project, writes the draft and checks it, and the form follows. It cannot create the schedule, turn it on nor let it start alone: I read the form, and I create it.

Claude writes drafts only. A schedule I created is changed from its form: its file runs as it is written, so it changes by my hand.

### How it starts

| What it runs | What the form says |
|---|---|
| An agent | It starts as a dry run: what it would send through Daive is kept, not sent. |
| A script | It starts as a dry run, but its own code runs for real: only what it sends through Daive is held. |
| A new session | It asks me first each time: a new session cannot run as a dry run. |
| A new session more than 4 times a day | It is refused: that would fill my sessions. **Make it an agent** opens a new agent. |
| An action that opens Claude more than every 15 minutes | It is refused. |
| One time only (“tomorrow at 14:00”) | The button says **Launch at** and opens the launch dialog, its start “Not before 14:00”. It is a launch, not a schedule. |

When nothing is scheduled yet, the page offers the sentence, and a few to start from once there is a workspace.

## Read the week

**Next 7 days**, beside **List**, goes down from this morning to the days ahead, then **Show the next week**. What already happened today is above the line of now: when it ran, how it went, how late when Daive was not running at its time, what waits for me. What comes is below, with how long until then. A line opens its run when there is one, else its schedule.

- A schedule that runs more than 6 times a day holds on one line a day: how many times, how many failed, and for what comes, when the next one is and how many follow.
- What did not happen is counted, never a line each: “Skipped 2 times: its last run had not ended”, “Missed 3 times: Daive was not running until 09:10”.
- A day shows 20 lines at most, then “and 34 more”.
- Midnight is this machine's.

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
| **Asks me** | Each time waits for my go-ahead. |
| **Starts alone** | It starts on its own. |

The menu's **Schedules** shows how many schedules ask first again or need my approval.

If the automations are paused (Settings › Automations), the page says so at its head: nothing starts.

## Without the mouse

| Key | Where | What it does |
|---|---|---|
| `n` | the schedules | a new schedule |
| `/` | the list, from six schedules | search by name, action or folder |
| `j` `k`, `↵` | the list | next, previous, open |
| `e`, `r`, `p` | a row, or a schedule's page | edit, run now, pause |
| `a` | a row | its menu |
| `l` | a schedule's page, as a dry run | go live |
| `↵` | the sentence | fill the form |
| `⌘S` | any step of the form | create, or save |

The palette (`⌘K`) offers **New schedule**, and **Open** and **Pause** for each schedule.
