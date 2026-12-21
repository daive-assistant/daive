# Loops

A loop makes Claude start over until a check I chose says it is done. I give it a goal (what to do each round), a **check** (a command Daive runs after each round, like `pnpm test`) and, with it, **Until**: the number in what the check says that must be reached (`# failed = 0`). Claude never says that it is finished. The check does.

A loop is one run of the action **Loop**. It shows in **Runs** like any other, and I follow it on its page: the pulse at the top shows each round and the number it measured.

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

**The check runs code, as me, in the folder of the loop.** Claude has just written part of what it runs. It is a command on my machine with my rights, not a sandbox, and Daive cannot tell what a program does by itself. Before the first round, **Try it** in the launch dialog runs the check once so that I can see what it prints and click the number that is the goal.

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
