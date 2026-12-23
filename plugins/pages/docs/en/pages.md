# Pages

A page is a screen of mine in Daive. It joins two things I already have, or that Claude writes with me:

- a **[template](../../../templates/docs/en/templates.md)**: what the page shows, a form or a view;
- a **[script](../../../scripts/docs/en/index.md)**: what it does with my answers, or what it reads.

This plugin needs the plugins Templates and Scripts.

## Open a page {#open}

The menu has a section **Pages**: one row per page, then **All pages**. `+`, beside its title, creates one.

A page made for a kind of target (a merge request, an issue) is not in the menu, since it needs one to open on. It is in the **actions menu of each target** of this kind, under **Pages**, and opens with its fields filled in from the target. **All pages** lists both sorts.

Opening a page launches nothing, unless it is a view whose script reads its data ([below](#views)).

## Send a form {#form}

When I send the form:

1. Daive checks my answers against what the form declares, then against the inputs of the script. One that does not fit is named, and nothing starts.
2. The script is launched as I would launch it myself. When something is missing, the launch dialog asks me for it: a workspace, for a script that [needs one](../../../scripts/docs/en/editor.md).
3. What happens shows under the form: its progress, what waits for my yes, then its result or its error. **See the run** opens the whole run.

The form stays as I filled it in, so I can correct an answer and send it again once the run is over.

## A page that only shows {#views}

A page whose template has no form shows what a script gives it: the script named by the template, or the one the page names. It runs as the page opens, and again when I click **Refresh**.

It runs by itself only when I have [approved the script](../../../scripts/docs/en/index.md) as it is on this machine, and when the launch needs nothing from me: a script that needs a workspace waits. Otherwise the page waits for me to click **Read the data**. A script that declares writes cannot give a page its data, since it would write each time the page opens.

## Create a page with Claude {#create}

**Create a page** asks what the page should do. Claude then writes the template, the script and the page in a draft, beside a conversation:

- **Preview** shows the page as it comes, on sample data. Sending the form there launches nothing: it shows what the script would be given;
- **Settings** has its title, its icon, where it opens, and what is given to the view and to the script;
- **Script** shows the code of the script, which runs with my rights: I read it before I launch it.

**Save the page** puts the three in their places at once, under one name: the template among my templates, the script among my scripts, the page in the menu. It launches nothing and approves nothing.

**Use a template and a script I have** fills in the same settings by hand, without Claude.

## Modify a page {#modify}

**Modify with Claude**, on the page, opens a working copy of the page, its template and its script, in the same conversation. The page does not move until I save. A save is refused when one of the three changed meanwhile, by a `git pull` for instance: nothing of theirs is lost. What I did not change is not written, so a script left alone stays approved.

A template or a script that several pages use changes for all of them.

**Settings of the page**, in its menu, changes its title, where it opens and what it is given. **Delete the page** deletes the page alone: its template and its script stay.

## What is given to what {#mapping}

By default, things of the same name go together: a field of the target fills the input of the template that has its name, and an answer goes to the input of the script that has its name. **Settings** changes it one by one:

| What | Where it comes from |
| --- | --- |
| An input of the template | A field of the target (its title, its URL, its branch, and those of its kind), or a value I write |
| An input of the script, with a form | One of my answers |
| An input of the script, without a form | An input of the template |

Types are checked: a number is never given where a text is expected. When the script can work on this kind of target, it is also launched on the target the page is open on.

## What protects me {#safety}

- **What a page shows is treated as someone else's code**, even when Claude wrote it with me. It runs in a [closed frame](../../../templates/docs/en/templates.md), with no network and no access to Daive.
- **Only my gesture sends a form.** An answer the page gives by itself is refused and said.
- **A page gives no right to its script.** The script's approval, its declared writes and the card of every other write are those of Scripts, as from anywhere else. A page that comes with a `git pull` cannot launch anything before I send its form myself.

The script itself runs with my rights, on my machine, as any script of mine.

## The file {#file}

Each page is `pages/<name>.json` in the project, in git, read again as soon as it changes:

```json
{
  "version": 1,
  "title": "Tell my team about it",
  "description": "A short message about this merge request, its title filled in.",
  "target": "gitlab.merge_request",
  "view": "tell-my-team",
  "inputs": { "what": { "field": "title" } },
  "script": "tell-my-team"
}
```

One that does not read, or that names a template, a script or a kind the project lacks, is listed with why, and never written over.

## In the sandbox {#sandbox}

The sandbox of the project `examples/team` has three pages: **Tell my team**, a form (a message above 200 characters shows an error); **Tell my team about it**, the same one opened from a merge request; and **What I can work on**, a view. Creating a page plays a conversation written in advance, which writes **Write a release note**; a second message adds a field to it.
