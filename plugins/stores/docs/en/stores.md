# Stores

A store keeps items of one shape in Daive: my contacts, the books I read, the servers I look after. The shape is one of my **schemas** (**Tooling › Schemas**): an object, whose fields become the columns of the list, the fields of the form and the lines of the page.

## Create a store {#create}

The menu has a section **Stores**: one row per store, then **All stores**. `+`, beside its title, creates one.

1. I pick the schema. **New schema** opens the page where I write one, when I have none yet.
2. I say what the store and one of its items are called, and pick an icon and a color.
3. I tick the fields I want to [filter](#filters) by.

**File name** is the name of the store in my files and my scripts. It does not change afterwards.

## Items {#items}

The list shows 50 items at a time. I search their words, filter them, and click the title of a column to sort by it. The address of the page keeps all of it, so I can bookmark a filtered list.

- **New** adds an item. A value that does not fit the schema is named at its field, and nothing is saved.
- A click on an item opens its page. **Edit** opens the same form, filled in.
- **Delete** is in the menu of each item, and above the list when I tick several. It is for good.

When two of us change an item at once (Claude, a script or another tab), the second save is refused and nothing is lost: the first one stays, and what I typed stays in the form.

A file has no control in the form.

## Relations {#relations}

A field of the schema whose type is a **Relation** points to something kept elsewhere: an item of another store, a merge request, an issue. The form then has a list I search as I type, to pick one, or several when the relation holds several. I can also paste an address. What I picked leads to its page.

In the schema, a relation goes to another **schema**: every item of the stores made of it can be picked. **Its items**, in the editor of that schema, says which field is their **key** and which one they are **shown as**. A key is its own for each item of a store: a second one with the same is refused. An item that had one before I said so is left as it is.

The list and the page of an item show what a field holds or points to as well: the sector of a contact's company, the label of each line of an invoice. I add them in [Customize](#customize), under names such as **Company › Sector**, up to three deep. Through a list, each value shows, side by side. They follow the item they come from, so they are never out of date; the list does not sort nor filter by them.

## Filters {#filters}

The indexes of a store are the fields I filter by, picked in **Customize › List**. A choice, a yes or no, a text or a target is filtered by its values, each with how many items have it; a number or a date, between two values. A long text or an object cannot be an index.

My scripts and Claude filter by the same fields.

## Customize a store {#customize}

**Customize**, on the list, has four tabs. What I change shows at once in the preview, on my own items, and nothing is written until I save.

| Tab | What I choose |
| --- | --- |
| **General** | The names, the description, the icon, the color and the schema |
| **List** | A table or cards, the field an item is called by, the fields shown and their order, those of an object or a relation included, the order at first, the filters |
| **Form** | The sections, with a title and a description, the fields of each, their order, and those that share a line |
| **Page** | The same, the fields of an object or a relation, and which sections are in the column on the right |

I move a field by its handle, or from its menu, which also sends it to another section or hides it. A field that every item must have cannot leave the form.

Until I change one, the list, the form and the page **follow the schema**: a field I add to it shows by itself. Once I arranged one, a new field waits under **Hidden fields**. **Follow the schema again** goes back.

## When the schema changes {#schema}

The items keep their values. Those that no longer fit are counted by **To mend**, above the list, and each says what is wrong on its page and in its form.

A store whose schema is gone, or whose file does not read, does not open. It says why, and its items stay.

## With my actions {#actions}

Each item is a **target**, of the kind `stores.<name>`: an agent, a script or a workflow I made for this kind is in the actions menu of the item, and above the list for several at once. **What ran here** is on its page.

Three events start an automation: an item was added, changed or deleted. They name the store and the item, and who did it, never what it holds.

## In my scripts {#scripts}

A script calls five functions per store, typed by the schema:

```ts
import { contacts_list, contacts_add } from "daive:stores"

const { items, total } = await contacts_list({ where: { status: "lead" } })
await contacts_add({ values: { name: "Ada Moreau", status: "active" } })
```

| Function | What it does |
| --- | --- |
| `<store>_list` | Finds items: `search`, `where` for the value of an index, `from` and `to` for a number or a date, `offset`, `limit` (200 at most) |
| `<store>_get` | Reads one by its `id`, or by its key |
| `<store>_add` | Adds one, and gives its `id` |
| `<store>_update` | Changes the fields given; `null` empties one |
| `<store>_remove` | Deletes one, for good |

A relation is written as the key of the item, its label when one item alone has it, or the whole `{ kind, id, label }`.

The last three ask me, unless the script declares them and I approved it.

## With Claude {#claude}

In a session, Claude lists my stores and finds items freely. It asks me before it adds, changes or deletes one, with exactly what it would write.

To let it go without asking, I open **Settings › Permissions**, section **Stores**: each store has its own **Ask** or **Auto**, for all it does or for adding, changing and deleting apart. It holds on this machine alone, and a store I create asks. A dry run still writes nothing, and a session nobody is behind is still refused.

An item written by a script, or by a session that read text from outside, is marked **May hold text from outside**: a session that reads it is then treated as one that read such text itself.

Dave creates and arranges a store for me: I tell it what I want to keep.

## Where it is kept {#files}

- `stores/<name>.json`, in the project, in git: how the store is set. A `git pull` brings the stores of my team.
- The items, in Daive's own folder on this machine, one file each. They are **not in git**, and no one else sees them.

Deleting a store in Daive deletes its file and all its items. When the file alone goes away, by a `git checkout` for instance, the items stay and come back with it.
