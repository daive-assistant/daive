# Multiplex

Multiplex is one page, the **wall**: every session and every run at work, each on a tile, at once. It is made to be left open beside my work. Nothing on it moves while I use it.

## Seats

Each tile has a **seat**, numbered from 1, and keeps it for as long as it is on the wall. A new session takes the first free seat, never one in the middle of what I look at. While my hand is on the wall (a button pressed, a field being typed in, a move in the last two seconds), what arrives waits; the grid changes once the wall is calm.

The grid shows only the rows and columns where a seat is taken: with one tile left, it fills the page.

## A tile

A tile says its seat, its state (an icon and a word, never a color alone), how long it has been at it, what it is called and where it works. Taller, it adds what Claude did last, its last words, and whether another session works on the same files.

- **Working**, **Needs me**, **Waiting**, **Done**, **Failed** or **Stopped**: the states of Daive's other lists.
- A session that needs me has a ring, and a screen reader hears it once.
- A session never started is **New** for 10 minutes, then leaves.

A tile shows more as it grows, never by a setting: from 88 pixels high, what Claude did last; from 120, its last three gestures, why it waits and a clash with another worktree; from 200, up to eight. A tile at work that said nothing new for two minutes says **quiet 3m**. Three tiles or fewer, each large enough to read, show their whole conversation by their size alone.

## A tile that holds others

A tile is one **root** of the work: a session I started, a run of an agent or a script. What it starts lives inside it, never on a tile of its own: its subagents, its child sessions, the runs it launches. Its header shows a mark per child, in the order they started (eight, then `+12`), and how many are done (**2 of 4 done**). The child that speaks for the tile is the oldest that needs me, else the last one that started working, else the last one that ended; it does not change while the tile is open.

Open, the marks are buttons: a child session shows its conversation in the tile, a subagent or a run opens its page, and a run without a session (a script) shows the run itself.

## The shelf

A line under the wall, absent when it is empty, with three buttons:

- **Up next**: the runs the queue holds, why each waits, **Start now**, and **Open the queue**. A held run takes no seat.
- **Asleep**: the sessions asleep, and what has waited on something else than me for more than 10 minutes. They give their seat back; woken (**Wake now**), they take the same seat again if it is free.
- **Off the wall**: what I took off, with **Put back**.

## Opening a tile

A click, or `Enter` on the focused tile, opens it: the tile grows to the session's whole conversation, its field included, and the others shrink. One tile at a time is opened by hand. `Esc`, the close button or a click on its number closes it.

The arrows move between tiles as the grid shows them.

## Holding a digit

The digits `1` to `9` are read by their key, not by what they type: on a French keyboard, the top row works without `Shift`, and so does the keypad.

- **Held** (a quarter of a second or more), a digit shows its tile at once, for a glance. Releasing it gives the wall back exactly as it was, the focus included. Switching to another window while it is held does the same.
- **Typed**, the tile stays open and the cursor goes into its field once the key is up. Typing the digit again closes it.
- `Enter` while the digit is held: when the tile asks something short enough to read whole (a one-line command, a file to read), the focus is already on its real **Allow**, and `Enter` presses it; the tile says **Allowed**. When it asks anything else, the tile stays open with the focus on what it asks. When it asks nothing, the tile stays open, to write in it. The footer says which: **Enter to allow**, **Enter to answer** or **Enter to stay and write**.
- `Space` on the focused tile does what a digit does.

While a digit is held, another digit does nothing, and no field gets the key repeating.

In the field of an open tile, `Esc` leaves the field and does not stop the turn; `Esc` again closes the tile. The **Stop** of its menu stops the turn.

`Shift` with a digit gives that seat to the focused tile: the two tiles swap seats.

## The glance on every page

`⌥` with a digit does the same press from any page of Daive, so that "the 5" is the name of a session everywhere. Held, it shows the tile of that seat in the middle of the page, 640 by 560 pixels; `Enter` allows a short request, as on the wall, and releasing the keys gives the page back with the focus it had. Nothing is marked read: the notifications of that session stay unread on the desk. Typed, it goes to the wall with that tile open. A seat nobody holds says `No tile has seat 5`. `Esc` gives the page back too. On the wall itself, `⌥` with a digit is the digit.

If your browser keeps `⌥` with a digit for itself, the glance does not start there.

## Answering without opening

A tile that asks me shows what it asks, under its title. When I can read all a yes allows there (a command of one to three lines, a file or a search to read), it shows **Allow** and **Deny**; `⌘↵` (`Ctrl+Enter`) on the focused tile allows it too. Anything else (a long command, an edit, a write, a plan, a question, a tool of an MCP server, a run's confirmation) says **Read and answer**, which opens the tile where it can be read whole. **Always allow** is never offered from a tile.

An answer goes to the request the tile shows. Answered in another window first, the tile says **Answered elsewhere**. While the connection is lost, nothing can be answered from a tile.

## Following

`f`, or **Follow** in the header, lets the wall open one tile at a time by itself, as a glance. It opens what needs me first, in the order of the desk, and stays there until I answer. Otherwise it opens what moved last in the past minute, for 12 seconds at least. It reads nothing, takes no focus and arms no button: the tile it opens is shown, never read.

The moment I touch the mouse or the keyboard it stops (**Following, paused**), and it comes back after 20 seconds without a touch. `Esc` with no tile of mine open stops it. Each tab follows or not for itself; it is not kept beyond the tab.

`.` opens what needs me most, in the order of the desk, and by my hand: it reads what the tile shows. Again `.`, the next one. A tile that needs me and waits at the wall's door for calm comes in first.

## What leaves the wall

A session that ended stays 10 minutes after I saw it, 4 hours if I never did, then leaves. `x`, or **Take it off the wall** in its menu, takes a tile off at once: the session goes on, and the line under the wall lists it with **Put back**. A session that needs me cannot be taken off; one taken off comes back when it does.

**Close the session** in a tile's menu closes the session itself, as its page does.

## Small and very large

When a tile at rest would be too small to read (a window under 480 pixels wide, or more than 49 tiles), the wall becomes a **list**: one row per tile, in the order of their seats, from 1. A row is a line high; one that asks me something short enough to read whole is taller, with its **Allow** and **Deny**. Opening a row unfolds it in place, as tall as the window allows. The digits, the arrows (up and down), `Enter`, `Space`, `x` and `Esc` do what they do on the grid, so everything is done with the keyboard on a narrow window.

However many tiles there are, only the rows near what I see are drawn, with the one that has the focus and those open: a wall of 200 tiles costs what one screen of rows costs.

## What it reads

The wall reads what runs and what each session did only while I can see it. A tile out of sight does not read what its session did, and a tab hidden for 10 seconds stops reading altogether: back on it, the wall shows what it showed, unchanged, until the first fresh list, then takes it in at once. While the connection is lost, the wall stays as it was, its header says **As of 10:42**, and nothing can be answered from a tile.

## Other windows

The seats are kept in this browser, shared by its windows. Two windows of the wall show the same seats once each is calm.

## Shortcuts

| Keys | What they do |
| --- | --- |
| `1` to `9`, held | Look at the tile of that seat until the key is up |
| `⌥` + `1` to `9` | The same, from any page |
| `1` to `9`, typed | Open the tile of that seat and write in it; again, close it |
| `Enter` | Open the focused tile and write in it; while a digit is held, allow a short request, else keep its tile |
| `⌘↵` | Allow what the focused tile asks, when it is short enough to read whole |
| `Space` | On the focused tile, as its digit |
| `Shift` + `1` to `9` | Give that seat to the focused tile |
| Arrows | Move between tiles |
| `Esc` | Leave the field, then close the tile I opened, then stop following |
| `f` | Follow, or stop following |
| `.` | Open what needs me most; again, the next |
| `x` | Take the opened or focused tile off the wall |
| `c` | Start a new session |

A seated session makes no toast while the window shows and has the focus: its notifications stay unread on the desk. Only a tile I open by hand (a click, a typed digit, `Enter`) reads them; a glance, Follow or a tile open by its size never does.

## In a sandbox

The team's project has a seed `wall`: seven sessions, three that work steadily, one that works quietly, one that asks, one that ends and one that fails; the script « List the kinds of targets », already ended; the agent `review` on a merge request, whose session fans out to four subagents: one tile, four marks; and « Review and tell me » on the same merge request, held in **Up next** for an hour, which says why. The cues `multiplex/wall-arrive` (the next session I open works steadily), `multiplex/wall-ask` (a working session asks), `multiplex/wall-asks-long` and `multiplex/wall-asks-edit` (a session asks to run a command of 30 lines, or to edit a file: never allowed from the tile), `multiplex/wall-seventh` opens a seventh session at work (a turn a run sends never waits for a place: to see a tile wait for its place, with why, send a message to a session that ended while six work), and `multiplex/wall-thirty` opens 23 sessions more, which wait for my first message: thirty sessions, six at work.
