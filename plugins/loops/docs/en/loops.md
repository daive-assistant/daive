# Loops

A loop makes Claude start over until a check I chose says it is done. I give it a goal (what to do each round), a **check** (a command Daive runs after each round, like `pnpm test`) and, with it, **Until**: the number in what the check says that must be reached (`# failed = 0`). Claude never says that it is finished. The check does.

## The page

**Loops**, in the menu, lists the loops that wait for me first (the menu counts them), then those at work, the ones I keep, and those that finished. A line says where a loop stands: its folder, its round, the number now and the one to reach, what it cost and how long it worked. From there I open it, stop it, let it go on, or start it again with the same values.

A loop at work is a run: its own page is its run's page, where the pulse shows each round and the number it measured. It shows in **Runs** like any other.

## A new loop

**New loop** opens a form in five steps:

1. **Goal**: what Claude does each round. It sees only this.
2. **Where**: the folder the rounds work in, in place or in a copy of its own (a worktree), and the permission mode.
3. **Check**: a number is reached, a command succeeds, or never (a watch). **Try it** runs the command once, in the folder I chose, so that I can see what it prints and click the number that is the goal. It goes on while I look at another step, and stops when I leave the form; ⌥T, on this step, starts and stops it.
4. **Bounds**: rounds, hours of work, dollars, and the minutes to rest between two rounds.
5. **Review**: what each step holds, in a line, with **Edit** to go back to it.

The line of steps at the top says which are to fill in, and opens any of them at once. **Start the loop** is on the last step, and ⌘↵ starts from any: it opens the loop's page. In the form of a loop I keep, both buttons are at every step. The action **Loop** of the launch menu does the same in a dialog.

## The loops I keep

**Save it** keeps the loop under a name, in the project: one file, `loops/<name>.json`, that goes in git with the rest. It is then an action of its own, that I launch from its line, from the launch menu, from a workflow or from a schedule. Its file is read again as soon as it changes, by hand or by a `git pull`.

```json
{
  "version": 1,
  "label": "Unit tests",
  "goal": "Make the unit tests pass. Fix the code, never the tests.",
  "check": "pnpm test",
  "until": "# failed = 0",
  "every": null,
  "rounds": 20,
  "hours": 8,
  "dollars": 10,
  "mode": "acceptEdits",
  "isolated": false
}
```

- The folder is not in the file, since it is a path of my machine: I choose it when I launch the loop.
- A file that does not read, or that could not run, is listed with why. It is never launched, and never written over.
- **Works in** keeps the loop to one or more of my workspaces (`workspaces` in its file, each by its repository or its name). It is then offered and launched there only. All of them without it.
- If the file changed while I was typing, the form says so: I take the file's version, or keep mine.
- Renaming a loop changes its label. Its file and its action keep their name.
- In the launch dialog, a value I clear goes back to the one of the file. To drop the check, I change the loop itself.
- A loop somebody else wrote runs its check on my machine, as me. When I launch it, I accept its command: I read it first. Launched by a rule or a schedule, a command I never approved in that folder asks me before it runs.

## How a loop goes

1. **Round 0.** Daive runs the check once, without Claude. If it already passes, the loop ends there and no conversation is opened.
2. **A round.** Claude works on the goal in a conversation of its own, in the folder I chose. When its turn ends, Daive runs the check again, reads the number, and marks the round: **better**, **same**, **worse**, or **done**.
3. **It ends** when the check passes (and the number reached its goal, when I gave one). The run then succeeds, with the number of rounds and the last value as its outputs.

Claude can run the check itself while it works, through a tool Daive gives it: it sees the result without a permission card. That is not the measure: Daive measures again once the round ended.

## When it stops going well

- After **3 rounds without a better result**, the next round starts in a new conversation, from a notebook Daive writes, with a sentence that says to try another way.
- After **5**, the loop waits for me. It says why, and **Go on** adds rounds, hours and dollars to what was left.
- At a bound (rounds, hours of work, dollars), it waits for me too. Rounds that found nothing do not count, and time spent waiting for me does not count as hours.
- A round that fails (Claude cut off, the network, a rate limit) is tried again after 1, 5 and 15 minutes, then the loop waits for me.

A message of mine in the loop's conversation is a conversation, not a round: the loop rests two minutes after it, then measures. It does not start again by itself because I spoke.

## Resting, and loops without a check

**Every** is the number of minutes between two rounds. Without a check, the loop is a watch: Claude looks, and the loop rests 15 minutes (or **Every**) when it found nothing. A watch ends at its bounds, and that is a success. Several looks that found nothing show as one line.

Daive runs a loop only while it is running. A round due while it was off or the machine asleep runs once when it is back, never several to catch up. A loop that was cut starts again where it was: a round cut in the middle is measured, then done again under the same number.

## What the check is

**The check runs code, as me, in the folder of the loop.** Claude has just written part of what it runs. It is a command on my machine with my rights, not a sandbox, and Daive cannot tell what a program does by itself. Before the first round, **Try it** runs it once, so that I know what it does.

The check goes through Daive's own way of running my commands: when Claude read text from outside in a round (a web page, a ticket), Daive asks me before it runs the check again, since what it runs may have been written by someone else.

## What Daive keeps

The state of a loop is a file in Daive's own folder, readable by me alone. It holds the rounds (at most 500, rounds that found nothing folded), the last tails of the check's output (8,000 characters each, ten rounds), and a little of the conversation: **my last five sentences** to the loop, 500 characters each, and **Claude's own notes** of each round (what it did, what it learned). Claude's notes are given back to the next conversation as notes, never as words of mine or of Daive. It is not sent anywhere. The file is erased when its run is forgotten.

## From a conversation: `/loop`

Claude Code has a `/loop` of its own. It makes Claude call its own wake-ups (`ScheduleWakeup`, or `CronCreate` with an interval). They live in Claude Code's process, which Daive closes after ten minutes without work, so they die with it, even with `durable`. Daive refuses those two calls in every conversation, and tells Claude why and what to call instead:

- to wait once, `core_sleep_until`, which survives a restart;
- for something that repeats, `core_launch` with the action `loop:new`, with a goal (everything it must know: the loop's Claude does not see the conversation), `every` in minutes, a `check` and `until` (`# failed = 0`).

Claude then drafts the loop, and its **card** shows what it would launch. Nothing starts before my yes. Once started, the run's card says where it stands (`Round 7 · 3 failed`).

`CronList` and `CronDelete` stay free, and so does `/goal`, which lives inside a turn.

Without this plugin, a `/loop 5m` becomes a chain of sleeps, and a chain stops at the 24th wake-up in a row that Daive opened by itself: about two hours.

## What a loop cannot do

- It cannot be tried dry: each round builds on the last.
- It cannot stop Claude from weakening the check, or deleting a test, to make it pass. The instructions forbid it. Its diff is the way to see it: read it before I merge.
- A dollar figure is an estimate by Claude Code, read at the end of a round, which can go over it. It is not a bill.
