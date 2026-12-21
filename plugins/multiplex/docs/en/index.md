# Multiplex

Multiplex is one page, the **wall**: every session Daive holds, each on a tile, at once. It is made to be left open beside my work. Nothing on it moves while I use it.

## Seats

Each tile has a **seat**, numbered from 1, and keeps it for as long as it is on the wall. A new session takes the first free seat, never one in the middle of what I look at. While my hand is on the wall (a button pressed, a field being typed in, a move in the last two seconds), what arrives waits; the grid changes once the wall is calm.

The grid shows only the rows and columns where a seat is taken: with one tile left, it fills the page.

## A tile

A tile says its seat, its state (an icon and a word, never a color alone), how long it has been at it, what it is called and where it works. Taller, it adds what Claude did last, its last words, and whether another session works on the same files.

- **Working**, **Needs me**, **Waiting**, **Done**, **Failed** or **Stopped**: the states of Daive's other lists.
- A session that needs me has a ring, and a screen reader hears it once.
- A session never started is **New** for 10 minutes, then leaves.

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

## Other windows

The seats are kept in this browser, shared by its windows. Two windows of the wall show the same seats once each is calm.

## Shortcuts

| Keys | What they do |
| --- | --- |
| `1` to `9`, held | Look at the tile of that seat until the key is up |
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

## In a sandbox

The team's project has a seed `wall`: seven sessions, three that work steadily, one that works quietly, one that asks, one that ends and one that fails. The cues `multiplex/wall-arrive` (the next session I open works steadily), `multiplex/wall-ask` (a working session asks), `multiplex/wall-asks-long` and `multiplex/wall-asks-edit` (a session asks to run a command of 30 lines, or to edit a file: never allowed from the tile), `multiplex/wall-seventh` and `multiplex/wall-thirty` add to it.
