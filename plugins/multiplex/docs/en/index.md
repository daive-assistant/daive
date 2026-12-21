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

A click, `Enter` on the focused tile, or its digit (`1` to `9`) opens it: the tile grows to the session's whole conversation, its field included, and the others shrink. One tile at a time is opened by hand. `Esc`, the close button or its digit again closes it.

The arrows move between tiles as the grid shows them.

## What leaves the wall

A session that ended stays 10 minutes after I saw it, 4 hours if I never did, then leaves. `x`, or **Take it off the wall** in its menu, takes a tile off at once: the session goes on, and the line under the wall lists it with **Put back**. A session that needs me cannot be taken off; one taken off comes back when it does.

**Close the session** in a tile's menu closes the session itself, as its page does.

## Other windows

The seats are kept in this browser, shared by its windows. Two windows of the wall show the same seats once each is calm.

## Shortcuts

| Keys | What they do |
| --- | --- |
| `1` to `9` | Open or close the tile of that seat |
| `Enter` | Open the focused tile |
| Arrows | Move between tiles |
| `Esc` | Close the tile I opened |
| `x` | Take the opened or focused tile off the wall |
| `c` | Start a new session |

## In a sandbox

The team's project has a seed `wall`: seven sessions, three that work steadily, one that works quietly, one that asks, one that ends and one that fails. The cues `multiplex/wall-arrive` (the next session I open works steadily), `multiplex/wall-ask` (a working session asks), `multiplex/wall-seventh` and `multiplex/wall-thirty` add to it.
