# The ontology

The ontology says which types of things matter in my project and how they relate. Claude reads it to know what to look for, where to put it, and what it may ask. It is one file of the project, `knowledge/ontology.json`, in git: my team shares it. The things themselves are never in it, they are in Neo4j.

I rarely write the file by hand. The page **Ontology** draws it, and changes it on a draft: a type or a relation picked in the drawing opens beside, Claude can write the same draft with me, and **Review and save** shows what changes before anything does.

## The file

```json
{
  "version": 1,
  "base": "shop-4f7a2c",
  "types": [
    {
      "name": "Service",
      "description": "A program we run in production, with an owner and a repository.",
      "fields": [
        {
          "name": "repository",
          "label": { "literal": "Repository" },
          "type": "url",
          "description": "Where its code is",
          "required": false
        }
      ]
    },
    {
      "name": "Gotcha",
      "description": "Something surprising that cost time, and what to do about it."
    },
    { "name": "Issue", "description": "An issue of Linear.", "from": ["linear.issue"] }
  ],
  "relations": [
    {
      "name": "AFFECTS",
      "description": "The gotcha or the issue shows in this service.",
      "from": ["Gotcha", "Issue"],
      "to": ["Service"]
    },
    {
      "name": "FOUND_IN",
      "description": "Where the gotcha was learned.",
      "from": ["Gotcha"],
      "to": ["Issue"]
    }
  ]
}
```

### `base`

The key of the base: it tells, in the database, which things are this project's. Lower case letters, digits and `-`, 3 to 64 characters. The editor makes one for a new ontology, and it never changes afterwards: under another key, the things already written would no longer be found. Daive refuses to save one.

### `types`

60 at most.

| Key | What it is |
|---|---|
| `name` | A capital, then letters and digits, 40 at most: `Service`, `MergeRequest`. `DaiveThing` is taken. |
| `description` | What one is, in a sentence. Required: Claude reads it to put a thing in the right type, so it says what sets it apart from the others. |
| `fields` | What is worth asking of every one of them, 30 at most. |
| `from` | In place of `fields`: the kinds of my tools its things come from, by their whole names (`linear.issue`, `gitlab.merge_request`). A kind is in one type only. |

Every thing already has a title, a text and a summary, so a type needs no field to be useful.

### `fields`

| Key | What it is |
|---|---|
| `name` | A letter, then letters, digits and `_`. `title`, `text`, `summary`, `label`, `url`, `state`, `tags`, `ref`, and what starts with `daive_`, are taken. |
| `label` | Its title on the page: `{ "literal": "Repository" }`. |
| `type` | `"string"`, `"text"`, `"markdown"`, `"number"`, `"boolean"`, `"date"`, `"url"`, `"branch"`, `"path"`, a choice (`{ "choice": ["low", "high"] }`), or a list of one of them (`{ "list": "string" }`). Nothing nested, no file. |
| `description` | What it holds, for Claude. |
| `required` | `true` unless it says `false`. What is required and unknown keeps a thing from being written: few fields deserve it. |

### `relations`

120 at most.

| Key | What it is |
|---|---|
| `name` | A verb in capitals, digits and `_`, 40 characters at most: `AFFECTS`, `OWNED_BY`. |
| `description` | When to write one, in a sentence. |
| `from`, `to` | The types it goes from, and those it goes to. |

`CONTRADICTS` is always there, from any type to any: it is how Claude says that it learned otherwise. It is not written in the file.

## A good one is small

- Three to six types are plenty to begin with, those I name when I talk of my project. A type nobody would ask a question about is one too many.
- A relation reads as a sentence, from left to right: *Gotcha AFFECTS Service*. One name for one meaning, and no `RELATED_TO`.
- The kinds of my tools are worth a type each: what is learned then hangs on the issue or the change it came from.

## Changing it later

Saving deletes nothing in the base. The review says how many things would no longer fit, type by type: they stay as they are, listed as **no longer fits**, until I take care of them.

- **A renamed type or relation**: its things take the new name in Neo4j first, then the file is saved, even when something else took the old name or when two swap theirs. The review asks what became of each name that goes or was renamed. When the base does not answer, nothing is saved.
- **A name that went, then was given to another**: what was written under it keeps it, beside the things that take it. The review says so.
- **A removed type or field**: its things stay, with what the field held marked **No longer a field**. A thing I save again loses it.
- **A new required field**: the things without it no longer fit.
- **A type that comes from my tools from now on**: what I or Claude wrote of it no longer fits. I edit each one to put it in another type.

The file is read again as soon as it changes, by my hand or a `git pull`. A rename that comes that way renames nothing in the base: I rename on the page. A file that does not read is said with why, and never written over; nothing is written in the base meanwhile. One that reads but has problems, after a merge for instance, is said too, and the page **Ontology** can put it right. When the file changed since my draft was opened, the page says so, and the review compares with the file of now.

There is one draft at a time, kept in the plugin's data until I save it or discard it.

## What Claude does with it

- **In the editor**, it writes the draft with me. It cannot save it.
- **The agent that writes the base** may suggest a type or a relation, when it found no place for what it learned. **Suggested** lists them with why: **Take** puts one in the draft, **Leave** drops it.
- **Dave** can read, check and change the file, as every file I write in Daive.
