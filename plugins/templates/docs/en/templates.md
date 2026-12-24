# Templates

A template is a view I write in React, most often with Claude: a board of merge requests, the report of a review, a table. It takes inputs, gets data, and shows where I read: in a conversation, when Claude shows it, or in an HTML file I can send. A template can also give a [text in Markdown](#markdown), for what comes next: the description of a merge request, a comment, a message for an agent. **Templates**, in the menu, lists mine and opens their editor.

## The list {#list}

Each card says what the template shows, where its data comes from, how many inputs it has, and where it stands on this machine:

- **Compiled**: ready to show;
- **Changed since**: its code changed after its last compilation, and that last version is the one shown;
- **Never compiled**: a colleague's I just pulled, for example. Claude showing it for the first time compiles it;
- **Ready**: a Markdown template, which has nothing to compile: its text is read as it is now;
- **Has problems**: its folder has some, or its code does not compile. The editor says which, and where.

A card's menu duplicates or deletes the template. **New template** starts from a blank view, a blank Markdown text, an example (a board of merge requests, a report, numbers at a glance, a form, the description of a merge request), or with Claude.

A new template is a **draft**, which only I see, until I save it under a name.

## The folder {#folder}

A template is a folder of my project, in git:

```text
templates/open-requests/
  template.json        its title, its description, its inputs, its script
  src/index.tsx        the view
  src/…                what the view imports: .tsx, .ts, .css, .json
  fixtures/sprint.json a sample
```

`template.json`:

```json
{
  "version": 1,
  "label": "Open merge requests",
  "description": "The open merge requests, in columns by state.",
  "inputs": [
    { "name": "team", "type": "string", "label": { "literal": "Team" } }
  ],
  "data": { "script": "list-requests", "inputs": { "group": "team" } }
}
```

The name is the folder's: lower case, digits and `-`. It does not change afterwards. An input is a text, a number, a boolean, a date, a choice, a list or an object of these, at any depth, its type written as a short word or a JSON Schema. Links in the folder are not followed. A template has 64 files at most, of 512 KB each.

## The view {#view}

`src/index.tsx` exports by default a component that gets `inputs` and `data`:

```tsx
import { Badge, List, Page, Row, type TemplateProps } from "@daive/templates"

interface Request {
  title: string
  state: string
}

export default function OpenRequests({
  inputs,
  data,
}: TemplateProps<{ team: string }, { requests?: Request[] }>) {
  return (
    <Page title={inputs.team}>
      <List>
        {(data.requests ?? []).map((one) => (
          <Row key={one.title} title={one.title} aside={<Badge>{one.state}</Badge>} />
        ))}
      </List>
    </Page>
  )
}
```

A template imports its own files, `react`, `@daive/templates` and [the packages of my project](#packages), nothing else. `@daive/templates` holds ready parts that look like Daive, in light and in dark:

| For | Parts |
| --- | --- |
| The page | `Page`, `Section`, `Card`, `Grid`, `Note`, `Empty`, `Tabs`, `Disclosure`, `Dialog` |
| Numbers | `Stat`, `Progress`, `Bars`, `LineChart`, `BarChart`, `DonutChart`, `formatNumber`, `formatDate` |
| Many things | `List` and `Row`, `Table`, `Board` and `Column` |
| Text and code | `Markdown`, `CodeBlock`, `Diff` |
| Forms | `TextField`, `SelectField`, `ComboboxField`, `MultiComboboxField`, `DateField`, `CheckField`, `SwitchField`, `Button` |
| The rest | `Badge`, `Icon`, `Tooltip` |

They are Daive's own components, and a compiled view holds only the ones it uses. An icon goes by its name: `<Icon name="rocket" />`, or `icon={<Icon name="rocket" />}` on a `Button`, a `Badge` or an `Empty`. `CodeBlock` colors shell, TypeScript, Python and JSON; other languages show plain.

Tailwind's classes work too, with Daive's colors by name: `text-secondary`, `bg-raised`, `border-default`. The editor completes all of these.

### The packages of my project {#packages}

A view may import a package I installed in the project, for what `@daive/templates` does not draw: a diagram, say. It must be in the `dependencies` of the project's `package.json`:

```bash
pnpm add @xyflow/react
```

```tsx
import { ReactFlow } from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { Page } from "@daive/templates"

const nodes = [
  { id: "app", position: { x: 0, y: 0 }, data: { label: "Application" } },
  { id: "db", position: { x: 0, y: 120 }, data: { label: "Database" } },
]
const edges = [{ id: "reads", source: "app", target: "db", label: "reads" }]

export default function Containers() {
  return (
    <Page title="Containers">
      <div style={{ height: 320 }}>
        <ReactFlow nodes={nodes} edges={edges} fitView />
      </div>
    </Page>
  )
}
```

- The package goes in the compiled view, and in an exported file, which are larger for it. It uses the view's own React.
- It runs in the view's frame, under [the same limits](#limits). One that needs Node, the network, a worker, `eval` or WebAssembly does not work there. In its stylesheets, an `@import`, a picture or a font that is not a `data:` is left out.
- `devDependencies`, Daive's own packages and a package that only another one needs cannot be imported.
- Once I install a package or change its version, the view compiles anew the next time I open or compile it. What conversations show stays as it was until I compile.
- The editor completes and checks with the types of the package (its own, or those of `@types/…`), read when I open the editor or add the import. One without types, or with more than 1,500 files or 4 MB of them, is of any type. An import the editor underlines is not installed, or not in the `dependencies`.
- A sandbox (`daive sandbox`) keeps its templates in its own home, where the project's packages are not: a view that imports one does not compile there.

## The data {#data}

- **From one of my scripts.** `data.script` names it, and its declared outputs are the `data` of the view, by name. It runs each time Claude shows the template, as any run: it is in **Runs**, and a script that is not as I approved it asks me before it starts. Claude shows a view without asking me, so the script must only read: one that declares writes is refused. Each input of the script takes the template's of the same name, or the one that `data.inputs` says.
- **From Claude**, when the template names no script: Claude passes the data as it shows the view.
- **From a sample**, in the editor: `fixtures/<name>.json` holds `inputs` and `data`, and shows the view without running anything.

## The editor {#editor}

The files and the **Settings** are on the left, the preview on the right. What I type is written a moment after, in the template's folder, and the preview follows. While the code has a problem, the preview keeps the last version that compiled, and the problems are listed under the code: a click goes to the line.

The preview shows a sample, or the inputs I type. **Run the script** runs it with these inputs and shows what it gives. **Keep as a sample** writes what the preview shows in `fixtures/`.

**Compile** (`⌘S`) makes the current code the version that conversations show. For a draft, **Save the template** asks for its name, writes it in the project and compiles it.

**Export as HTML** downloads what the preview shows, data included, as one file. It opens in any browser, without Daive nor a network. It holds the data in clear: I read it before I send it.

When a file changes on disk while I type in it, my text stays and the editor asks which one to keep.

### With Claude {#author}

**Create with Claude** asks whether I want a view or a Markdown text, and what it should show, then opens a draft with Claude beside it. The panel is there in every editor, folded on the right. Claude writes the files of that folder, checks that they compile, and I see the preview follow.

## Markdown templates {#markdown}

A template with `"format": "markdown"` in its `template.json` gives a text instead of a view. Its folder holds `src/index.md` in place of `src/index.tsx`; its inputs, its script and its samples are those of any template.

```json
{
  "version": 1,
  "format": "markdown",
  "label": "Review app",
  "description": "What the merge request says of its review app.",
  "inputs": [
    { "name": "url", "type": "string", "label": { "literal": "Address" }, "required": false },
    {
      "name": "features",
      "type": { "list": { "record": { "name": "string", "on": "boolean" } } },
      "label": { "literal": "Features" }
    }
  ]
}
```

```markdown
## Review app

{{#if inputs.url}}
It runs at {{ inputs.url }}.
{{else}}
There is none for this branch.
{{/if}}

{{#each inputs.features as feature}}
- [{{#if feature.on}}x{{else}} {{/if}}] {{ feature.name }}
{{/each}}
```

The text holds Markdown and these, nothing else:

| Written | Gives |
| --- | --- |
| `{{ inputs.url }}` | The value of an input. |
| `{{ data.total }}` | What the template's script gives, when it has one. |
| `{{ inputs.mr.title }}`, `{{ inputs.features.count }}` | A field, and how many items a list has. A field of a list is that field of each item. |
| `{{#if inputs.url}} … {{else}} … {{/if}}` | One part or the other. `{{else}}` can be left out. |
| `{{#each inputs.features as feature}} … {{/each}}` | Its part once per item, named as I like. |

It computes nothing: no comparison, no filter. What has to be computed is, before, in a script or in a [step of code](../../../workflows/docs/en/code.md).

How it is written out:

- a line that holds only `{{#if}}`, `{{else}}`, `{{/if}}`, `{{#each}}` or `{{/each}}` goes whole. Every other line, blank ones included, stays as I wrote it;
- `{{#if}}` does not hold for a missing value, `false`, an empty text or an empty list. It does for `0`;
- a missing value is an empty text, a list a bulleted list, an object its JSON;
- a value of several lines stays in the list item, the quote or the indentation its line began with. In a row of a table it stays on one line, its `|` escaped;
- what a value holds is never read as a template, but its Markdown stays Markdown: a value with a code block opens one.

### Launching it

A Markdown template is an action, as a form, but it waits for nobody: its run makes the text and ends, and its page shows the text, to read or copy. It has one output, `markdown`:

- in a workflow, the next steps read `{{ <step>.markdown }}`, where the step is an **Action** on the template;
- in a script:

```ts
import { actions, runs } from "daive:core"

const run = await actions.launch({ kind: "template", name: "review-app" }, {
  inputs: { url: "https://review-42.example.com", features: [] },
})
const { outputs } = await runs.wait(run.id)
```

When an input or what its script read was written by others, the text counts as written by others too: a workflow that gives it to an agent says so.

A run reads the file as it is at that moment. With a problem in the text, the template does not launch, and the editor says where. A text has 100,000 characters at most, and its `{{#each}}` go through 10,000 items at most in all: past that the run fails and says why, the text is never cut.

### Its editor

The text is on the left; typing `{{` offers what can go there. On the right, the text it gives with a sample or with the inputs I type, **Rendered** or as **Markdown**, with a button to copy it. What names nothing, and a block that is not closed, are red and listed under the text. There is nothing to compile, and no HTML to export.

## Forms and pages {#forms}

A template that declares `outputs` is a **form**: I fill it in, and it ends with them. Without, it is a **page**, which I read. Both are actions: I launch one from its card, and a workflow has it as a step (**Action**, then the template). The run waits for me, with the view on its card and in **Needs me**.

```json
{
  "version": 1,
  "label": "Deploy options",
  "description": "Where to deploy, and with what.",
  "inputs": [{ "name": "environment", "type": "string", "label": { "literal": "Environment" } }],
  "outputs": [
    {
      "name": "environment",
      "type": "string",
      "label": { "literal": "Environment" },
      "description": "Where to deploy."
    }
  ]
}
```

```tsx
import { useState } from "react"
import { Button, Page, TextField, type TemplateProps } from "@daive/templates"

type Values = { environment: string }

export default function Deploy({ inputs, onSuccess, onError }: TemplateProps<Values, {}, Values>) {
  const [environment, setEnvironment] = useState(inputs.environment)
  return (
    <Page title="Deploy">
      <TextField label="Environment" value={environment} onChange={setEnvironment} />
      <Button primary onClick={() => onSuccess({ environment })}>Deploy</Button>
      <Button onClick={() => onError({ code: "frozen", message: "Deployments are frozen." })}>
        Deployments are frozen
      </Button>
    </Page>
  )
}
```

- `onSuccess(outputs)` ends the run with the outputs. Daive checks them against `template.json`: a wrong one is said on the card, and the form stays as I filled it.
- `onError(error)` fails the run, with a sentence or `{ message, code?, details? }`. A workflow reads it as `{{ <step>.error }}` when the step lets it go on.
- Both answer only to what I do in the view, a click: code that calls them by itself is not listened to.
- A page ends when I say I read it.

The view is kept as the run began: a restart of Daive shows it again, empty of what I had typed. In the editor, the preview shows what the form gives, and ends nothing. A form is not shown in a conversation: no run waits there for its answer.

## In a conversation {#conversation}

Every session has two tools, which only read:

- `templates_list`: my templates, with their inputs and where their data comes from;
- `templates_render`: shows one, with the inputs Claude gives.

A Markdown template shows its text there, rendered, with a button to copy it. Without a script, it takes its inputs alone.

I ask in my own words ("show me the open merge requests of the payments team"), and the view opens in the conversation. It keeps the data and the code of that moment, for 90 days, and says so when the template has changed since. Claude does not see the view, nor what the script gave for it.

## What a template can do {#limits}

A template's code may come from a colleague or from Claude. It never runs in Daive's page, nor on my machine outside of the browser:

- compiling reads the code as text and never runs it, that of a package neither. No configuration file of the folder is read;
- the view runs in a frame apart: it cannot read Daive's page nor act in it, load anything from the network, open a window or leave its frame. Links in a view do nothing. A picture or a font must be in the code, as `data:`;
- the frame and the page exchange messages only: what to show one way, the height, the errors, the answers of a form and the request to read the data again the other way;
- a Markdown template has no code: Daive reads its few tags itself, and none of its text is ever run.

What it does not do:

- a view only reads. A button of a view can sort, unfold or end its form, not launch an action of its choice or write: what a form gives is for the next steps to use;
- what is shown does not refresh by itself: I ask for it again. On [one of my pages](../../../pages/docs/en/pages.md#refresh), a view that only shows may have its script run again;
- a view that computes without end can freeze its frame, and sometimes the tab. I close it, and correct the code in the project's folder.
