# Schedules

A schedule runs an action at a time I choose: an agent, a script, or a new session with its message, every few minutes, every day, every week. **Schedules** in the menu lists mine, each with what it runs, when it runs next and how its last run went, and shows the next seven days as an agenda. A schedule has a page of its own, and a form to write it, which a sentence or Claude can fill (see [Write a schedule, read the week](sentence.md)).

Daive runs a schedule only while it is running. A time it could not keep, because Daive was off or the machine asleep, runs once when Daive is back, if it is not too late (**If missed**, 12 hours by default), or not at all. Nothing is caught up twice. What that gives on my own week, Daive shows before I count on it (see [Last week in Daive](late.md)).

## Where schedules live

Each schedule is a JSON file of the project, `schedules/<name>.json`, kept in git with the code. The file says **what** runs and **when**: its label, its moment, its action and the values of its inputs, and the workspace it runs in, found on another machine by its repository, else by its name. The file is the truth: I can edit it by hand, and Daive reads it again at once. A file that does not read as a schedule (a merge left in conflict, a newer Daive's) is listed as **Unreadable**, with why, and never written over.

Whether a schedule runs on this machine is **not** in the file: it is kept apart, in Daive's own folder, never in git. A schedule I create is on here. One that arrives with a `git pull` is off here until I turn it on (see [Schedules in a team](team.md)).

In a sandbox, the files are kept under the sandbox's home instead: it never writes in a project.

The name of the file comes from the label when it is created and never changes: it is the identity of the schedule, its history and my yes. The label can change.

## One schedule

Its page says where it stands, its moment and its next five times, the last week it would have had, what it runs and where, how often and how long it usually takes, what it does with a time missed, its file (and **in git** when the project is a git repository), whether it waits for my go-ahead, and the runs it started.

- **On here** turns it on or off on this machine. Off is at once, and keeps its rule, disabled: when I turn it on again, how it started (a dry run, alone) is as it was. On shows first what it would run.
- **Run now** (`r`) opens the launch dialog with its action, workspace and inputs. That launch is mine, not the schedule's: it is not in its history.
- **Edit** (`e`) opens its form. **Save the schedule** (`⌘S`) writes the file. When the file changed since I opened it (a pull, an edit by hand), I choose **Load theirs** or **Keep mine**. The file goes in git with the project: no secret in it.
- **Pause until**: tomorrow, Monday, a day I pick, or until I resume. Nothing rings before then, and what it skips meanwhile is not caught up. It resumes by itself, even if Daive was off then.
- **Duplicate** starts a new schedule from this one, as a draft.
- **Delete** deletes its file. When the file is in git, it goes for everyone at their next pull, so Daive offers to turn it off here instead.

A time that comes while its last run has not ended is skipped.

## How it starts

A schedule is kept as a rule of Daive's automations, which ring it. A new one starts as a **dry run** when its kind of action can run as one (an agent): what it would send through Daive is kept, not sent, until I **Go live**. A script's dry run holds what it sends through Daive, but its own code runs for real. A new session cannot run as a dry run: each of its runs **asks first**.

Once live, it asks me before each run, or starts **alone** when I let it. Changing its moment, its action or an input asks me again, even when I made the change. Three failures in a row while alone, and it asks first again.

A script whose folder was never approved on this machine says **Needs my approval**: its runs started alone would wait for me. **Review and approve** opens the script.

A new session at most 4 times a day, and an action that opens Claude at most every 15 minutes: more would fill my sessions. Scripts have no such bound.

## Let Claude propose one

In any session, Claude can propose a schedule, such as "every friday at 17:00, list what I left unfinished". It does not create it: the proposal shows in the conversation as a card with the schedule as the page reads it, its next times and the week it would have had. **Create** makes the schedule, with the same bounds and the same way to start as one I write. **Open** fills the form with it, to change it first; a single time says **Launch at…** and opens the launch dialog instead. Claude is told only that it was shown, never when Daive runs.

To write one together, **Create with Claude** opens the form of a new schedule with Claude beside it (see [With Claude](sentence.md#with-claude)).
