# Limits

What the choices behind workflows leave out, on purpose.

## Files stay as the last try left them

Running again from a step keeps what the steps before it gave, not the state of the folder. When a later step wrote files, the panel says so: **Files stay as the last try left them.** Undo them by hand (or with git) when it matters.

## A tree, not a graph

There is no free graph: no « on failure » or « on timeout » outputs, no going back to an earlier step. A step that fails stops the workflow, or lets it go on when it says **Go on**; **Repeat** covers « until it works », five turns at most.

## A state, not an event

**Wait until** waits for a state it reads again, never for an event: an event that passed while the machine slept, or before the wait began, would be lost. To start a workflow when something happens, an automation launches it, and gives its inputs from the event's fields.

## A reference does not compute

There are no expressions, no merge, no shared memory: a reference passes a value as it is. A computation is a **Code** step, or a script when several workflows need it.

## A write is never sent twice

A write asks me, unless I [allowed it](runs.md#writes), and is never tried again: a comment posted twice cannot be taken back. A write cut by a restart asks whether it was sent.

## One session, one message at a time

A step [goes on in the session](sessions.md) of an agent that is done. It cannot speak to one still at work, to one another run opened, nor to one of the items of a **For each** seen from outside.

## One item while I try

In a try, **For each** runs one item; a run of the saved workflow runs them all, 200 at most, and a few at once.
