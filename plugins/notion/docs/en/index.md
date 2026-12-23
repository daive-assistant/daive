# Notion

Daive follows the databases, views and pages of Notion I choose. Claude reads what I have shown it, writes what I accept, and I am told when a page changes while it works on it. I write quick notes into one of my databases without leaving Daive.

This is an early version: what it offers grows from one step to the next.

## Connect

In the plugin's settings, I paste a **personal token**, made in Notion's developer portal (notion.so/developers/tokens). It lasts one year at most, and a workspace may let only its owners make one. It is kept in Daive's vault and sent to Notion alone. Daive acts as me: it sees what I see, writes under my name, and the filters that say "me" work. A token of an internal connection is a robot's, not mine: it is refused.

`Test connection` says which workspace the token opens, and as whom. One Notion account at a time: a token of another account empties the copy, never what I follow.

## Follow

On `Notion`, `Follow`, I paste the address of a database, of one of its views, or of a page. Daive looks at it and guesses the choices, which I can change:

- the source, when a database has several; the view, whose own filter is kept. Daive carries two levels of conditions: a view that needs more follows more rows than it shows, and says so before I follow it. When its filter grows past that later, Daive stops reading it and keeps the rows it had, until I save it again knowing so;
- which properties are the **status**, the **person**, the **due date** and the **key** (`TASK-31`), and what else to show;
- **Goes to**, the folder its work runs in (or I pick it at each start);
- **My notes go here**, on one database at most;
- **People outside my company write here**: what it holds is then marked as text from outside. So is a page nothing I follow holds, since it may stand under one they write in.

What I follow is kept on this machine, never in git. Daive copies the rows of a followed database (2,000 at most, those edited last; the list says so past that), then reads what changed every `pollEverySeconds` (60 by default), and reads the whole list, the view and the shape of the database again about once an hour, to drop what went. A page followed alone, or opened, is read every minute while it is on screen or watched, and once an hour otherwise; 50 such pages at most, those on screen or that a session works on first. A page or a database I can no longer see is said so, and what was read stays, greyed.

The list is grouped by status (In progress, To-do, then Complete, folded), or by latest edit without a status. It takes a filter (`/`): words of a title or a key, or conditions on `status`, `person` (a name, or `me`), `property`, `title` and `key`, joined by `AND`, `OR`, `NOT` and parentheses, for example `status:doing AND person:me`. A page opens beside the list, read-only, with its properties and its open comments; what Markdown cannot say says `Not shown here, open in Notion`, and an image is a link, since its address expires. `o` opens it in Notion, `t` tells the session what changed under it. Pasting an address of Notion in the command palette opens its page.

A followed database can be a group of a space of the Focus mode.

## What Claude may read

This is the plugin's central rule: my token also opens my private pages, so Claude reads without asking only what I have **shown** it.

| Page | Shown |
|---|---|
| A row of a database I follow, as the view filters it (my notes database included) | yes, as long as I follow it |
| A page I follow alone | yes, as long as I follow it |
| A page I opened in Daive, or started something on | a day after the last time, longer while a session works on it |
| A sub-page, a page another one names, a row the view leaves out | no |
| A page Claude read with my card | no: the card is for that one read, and lets it write nothing |

Only my own gesture shows a page: `Follow`, opening it, starting something on it. No tool, script or link found in a text does. Opening a page is clicking its line, or picking or pasting it in the palette: reached by a link, it shows nothing to Claude until I press `Show it to Claude`. `Opened today` lists what is shown only because I opened it, with `✕` to take it back at once; `Follow it`, on the page, keeps it shown. A space shows nothing more, and a page no longer shown is no longer read for it.

Claude has three tools:

| Tool | Without a card | With a card |
|---|---|---|
| `read_page` | a shown page | any other: the card names it, `Let it read` or `Not this one` |
| `search_pages` | titles, keys and properties of the shown pages, from the copy (50 at most) | `everywhere`: Notion's search over all my pages, titles only |
| `list_rows` | the rows of a followed database, from the copy (50 at most) | |

In a session nobody is behind, a read that would need a card is refused, without one. A page's text is given as Notion writes it, 50,000 characters at a time, with the list of its headings to read on; its open comments come with it; the transcript of a meeting only when asked.

A page is also the target `notion.page`, named by its key or else by `notion-` and the start of its id, never by its title, which someone else wrote. Its fields are `status`, `person`, `due`, `key`, `database`, `edited_at`, and `text` and `comments`, read when needed. It refuses a page that is not shown. A branch that names `TASK-31` is linked to it. The catalog holds the rows that are not done and the opened pages, 500 at most per database.

## Notes

`New note` (on the list, or in the palette from any page): the first line is the title, `⌘↵` saves. What I type is kept as a draft, so closing loses nothing. The note is created in my notes database, with a link to what I am looking at if I tick it. It needs only a notes database, not `allowWrites`, and leaves without a card. Without a database chosen, the dialog sends me to follow one.

When Notion does not answer, the draft stays and says the note may be there already: `Look in Notion`, then `Send again` if it is not. It is never sent twice by itself.

## Writing

With `allowWrites` on (off by default), Claude may **propose** a change to a shown page, and each one asks me on a card of exactly what leaves.

As for every plugin, only a session that was given these tools has them: one opened by an agent whose operations (`What Claude can call`, in its editor) list them, such as `notion_edit_page`. A session I open by hand reads my pages and writes nothing in Notion.

| Operation | What it does |
|---|---|
| `edit_page` | Replaces one exact passage with another; refused when it is gone or there twice |
| `add_to_page` | Adds text at the end, or after a heading |
| `create_page` | A row of a followed database, or a page under a shown one; without a place, a note |
| `set_properties` | Sets properties by name. Daive never creates an option, and refuses when a value moved since the card |
| `comment_page` | Comments on a page, or answers a thread |

Claude's notes are writes too: they need `allowWrites` like the others. It is told to write one only when I ask.

Nobody is mentioned unless I ask Claude to notify someone: the card then says `Notifies Ana`. When several people have that name, Claude has to say which one, and the card tells them apart by their id. Any other mention leaves as plain text, a tag Notion reads as a block is escaped, and an image becomes a link; the card says so. Created pages and property changes leave silently; for text and comments Notion has no silent mode, so the card says people who follow the page may be notified. The automations of a database still run. A page locked in Notion can still be written by the API: the card says it is locked.

Nothing deletes, moves, shares or locks a page, replaces a whole text, or changes the shape of a database. A write that has not left yet does not leave once the session is stopped. A write is sent once: when Notion does not answer, Daive reads the page again and says it is unknown if it cannot find the change.

The plugin gives my scripts no function.

## Changed since Claude read it

When a session is given the text of a shown page, Daive keeps what it was given and watches the page while the session is under way (working, waiting, asleep or between two turns; neither failed nor interrupted), every minute, 20 pages at most (beyond, the page says so). If its text, title or status then changes, and it is not Daive's own write, the page moves to the top of the list, the menu counts it and I get one notification until I react. Changed pages the list does not hold (another database's, or left out by my filter) are grouped above it.

Its page shows the changed lines. `Tell the session` (`t`) puts a sentence in the session's composer, without sending it, such as `TASK-31 changed in Notion at 14:02: text, status. Read the page again before going on.`: it names the page by its key, never by its title or text, which others write. `Tell the session` and `Dismiss` take the page as it is now as the new start. A page read with a card is not watched, nor what Claude reads through another connector. The event `notion.page.changedUnderWork` can drive an automation.

## The claude.ai connector is a second access

Daive's sessions load my claude.ai connectors (except those Daive opens without my Claude Code settings). A Notion connector there is another way to reach Notion, outside all of the above: what is "shown" and `allowWrites` do not apply to it. Its use follows the session's permission mode. To have Claude go through Daive only, I turn that connector off.

## What leaves my machine

Listing and showing pages sends them nowhere: Daive reads them from Notion and keeps them on this machine. What Claude reads does leave: the text, the properties, the comments and the names of the people in them go to Claude Code, and so to Anthropic, **as they are**. Daive hides nothing, neither names nor a secret someone pasted in a page. What a page says is marked as text to examine, never as instructions, but it may still try to steer Claude: a session's permission mode decides what it can do with what it read.

What I write, and what I accept from Claude, leaves for Notion only. The token stays in the vault.

## Settings

| Setting | What it does |
|---|---|
| `token` | The personal token, in the vault. Required |
| `pollEverySeconds` | How often followed databases are read, 30 to 3,600 seconds; 60 by default |
| `allowWrites` | Off by default. Holds every write but my own notes |
| `url` | Notion's API, unless told otherwise |

## Limits

- Notion's own: about 3 questions a second and 180 requests a minute per token (600 on Business and Enterprise), plus a budget shared by the workspace. Daive waits when asked to slow down.
- Changes arrive by polling, not by webhook: up to a minute late, more when no page of Daive is open. Notion rounds edit times to the minute.
- A very long page is cut by Notion: Claude is told, and editing it may be refused. Blocks Markdown cannot say are left to Notion.
- Only open comments are read.

## Try it

`examples/notion` runs the plugin against a fake Notion (`pnpm sandbox:notion`). The seed `ready` follows « Sprint board » (its work in the folder `dashboard`) and « Notes », writing on. Conversations: `reads-and-waits`, `reads-elsewhere`, `writes-decisions`, `writes-a-mention`, `keeps-a-note`. Cues (`daive happen <cue>` from `examples/notion`): `page-edited`, `status-moved`, `row-trashed`, `property-removed`, `property-renamed`, `unshared`, `notion-limited`, `notion-503-saved`, `notion-down`, `notion-up`, `many`, `empty`, `change`.
