// @vitest-environment happy-dom
import { RegistryProvider } from "@effect/atom-react"
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import {
  type CatalogSchema,
  coreCatalogs,
  type FieldType,
  type InputSpec,
  literal,
  type RecordType,
} from "../contracts/index.ts"
import { CatalogRegistry } from "../i18n/index.ts"
import { I18nProvider } from "../i18n/react.tsx"
import { componentsCatalogs } from "../ui/index.ts"
import { namedSchemasAtom } from "./catalog.ts"
import { sdkWebCatalogs } from "./messages.ts"
import { SpecsEditor, type SpecsEditorProps } from "./SpecsEditor.tsx"
import { useUnreadProblem } from "./unread.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs]) {
  catalogs.register(catalog)
}

const roots = new Set<Root>()

const unmount = async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
}

afterEach(async () => {
  await unmount()
  sessionStorage.clear()
})

const PERSON: InputSpec = {
  name: "person",
  type: { record: { name: "string" }, required: ["name"] },
  label: literal("Person"),
}

/** The editor in a page that holds its specs, and says whether it may save. */
const mount = async (
  specs: ReadonlyArray<InputSpec>,
  owner: string,
  more: Partial<SpecsEditorProps<"inputs">> = {},
  /** The schemas of the catalog; what is kept across pages is then this page's own. */
  schemas?: ReadonlyArray<CatalogSchema>,
) => {
  const seen = {
    specs,
    blocked: false,
    /** The specs changed from elsewhere: Claude wrote the draft. */
    write: (_specs: ReadonlyArray<InputSpec>): Promise<void> => Promise.resolve(),
  }
  const Page = () => {
    const [held, setHeld] = useState(specs)
    seen.write = (next) =>
      act(async () => {
        seen.specs = next
        setHeld(next)
      })
    seen.blocked = useUnreadProblem([`${owner}:inputs`]) !== null
    return (
      <SpecsEditor
        kind="inputs"
        place={`${owner}:inputs`}
        specs={held}
        {...more}
        onChange={(next) => {
          seen.specs = next
          setHeld(next)
        }}
      />
    )
  }
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  roots.add(root)
  const page = (
    <I18nProvider registry={catalogs} language="en">
      <Page />
    </I18nProvider>
  )
  await act(async () =>
    root.render(
      schemas === undefined ? (
        page
      ) : (
        <RegistryProvider initialValues={[[namedSchemasAtom, schemas]]}>{page}</RegistryProvider>
      ),
    ),
  )
  return seen
}

const button = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>("button")].find(
    (one) => (one.getAttribute("aria-label") ?? one.textContent)?.trim() === name,
  )
  if (found === undefined) throw new Error(`no button ${name}`)
  return found
}

const press = (name: string) => act(async () => button(name).click())

const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  act(async () => {
    const proto = Object.getPrototypeOf(field) as object
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, text)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })

const json = (): HTMLTextAreaElement => {
  const found = document.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="JSON Schema of the inputs"]',
  )
  if (found === null) throw new Error("no JSON")
  return found
}

const said = () => document.body.textContent ?? ""

/** A schema of mine: a person with an email. */
const SCHEMA: CatalogSchema = {
  name: "schemas.person",
  plugin: "core",
  label: literal("Someone"),
  description: "",
  type: { record: { name: "string", email: "string" }, required: ["name"] },
  mine: true,
  href: "/schemas/mine/person",
  source: "registered",
  of: null,
}

describe("the editor of inputs", () => {
  it("follows a schema that changed, tells what changed until I check it, and detaches it", async () => {
    const before: InputSpec = {
      ...PERSON,
      type: { record: { name: "string" }, required: ["name"], named: "schemas.person" },
    }
    const page = await mount([before], "reference", {}, [SCHEMA])
    // Told on its row, still folded.
    const changed = () => document.querySelector('[role="img"][aria-label="The schema changed"]')
    expect(changed()).not.toBeNull()
    await act(async () =>
      document.querySelector<HTMLElement>('[data-field="inputs.0"] button')?.click(),
    )
    expect(said()).toContain("Follows Someone")
    expect(said()).toContain("email: new, optional (Line)")
    await press("Mark as checked")
    expect(page.specs[0]?.type).toEqual({ ...(SCHEMA.type as object), named: "schemas.person" })
    expect(changed()).toBeNull()
    expect(said()).toContain("Up to date")
    await press("Detach")
    expect(page.specs[0]?.type).toEqual(SCHEMA.type)
  })

  it("follows a schema that holds another one that changed", async () => {
    const old: FieldType = { record: { name: "string" }, required: ["name"], named: SCHEMA.name }
    const team: CatalogSchema = {
      ...SCHEMA,
      name: "schemas.team",
      label: literal("Team"),
      type: { record: { lead: old } },
    }
    const held: InputSpec = { ...PERSON, type: { ...(team.type as RecordType), named: team.name } }
    await mount([held], "inside", {}, [SCHEMA, team])
    await act(async () =>
      document.querySelector<HTMLElement>('[data-field="inputs.0"] button')?.click(),
    )
    expect(said()).toContain("lead.email: new, optional (Line)")
  })

  it("adds a field in an object, and renames it", async () => {
    const page = await mount([PERSON], "a")
    await act(async () =>
      document.querySelector<HTMLElement>('[data-field="inputs.0"] button')?.click(),
    )
    await press("Add a field to person")
    expect(page.specs[0]?.type).toEqual({
      record: { name: "string", field: "string" },
      required: ["name", "field"],
    })
    const name = document.activeElement
    if (!(name instanceof HTMLInputElement)) throw new Error("the new field's name is not focused")
    expect(name.value).toBe("field")
    await type(name, "first name")
    await act(async () => name.blur())
    expect(page.specs[0]?.type).toEqual({
      record: { name: "string", firstname: "string" },
      required: ["name", "firstname"],
    })
  })

  it("shows the same inputs as JSON, and takes what I write there", async () => {
    const page = await mount([PERSON], "b")
    await press("JSON Schema")
    expect(JSON.parse(json().value)).toEqual({
      type: "object",
      properties: {
        person: {
          type: "object",
          properties: { name: { type: "string" } },
          required: ["name"],
          title: "Person",
        },
      },
      required: ["person"],
    })
    expect(said()).toContain("It reads.")
    await type(json(), json().value.replace('"type": "string"', '"type": "integer"'))
    // Taken once left.
    expect(page.specs).toEqual([PERSON])
    await press("Fields")
    expect(page.specs[0]?.type).toEqual({ record: { name: "integer" }, required: ["name"] })
    expect(said()).toContain("person")
  })

  it("keeps a JSON that does not read, across pages, and changes nothing until it does", async () => {
    const page = await mount([PERSON], "c")
    await press("JSON Schema")
    await type(json(), '{\n  "type": "object",\n  "properties": {,}\n}')
    expect(page.specs).toEqual([PERSON])
    expect(page.blocked).toBe(true)
    expect(said()).toContain("Line 3")
    expect(json().getAttribute("aria-invalid")).toBe("true")

    // Going back to the fields is refused, with what to do.
    await press("Fields")
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("does not read yet")

    // The page left and opened again.
    await unmount()
    const again = await mount([PERSON], "c")
    expect(again.blocked).toBe(true)
    expect(json().value).toContain("{,}")

    await press("Drop my text")
    expect(again.blocked).toBe(false)
    expect(again.specs).toEqual([PERSON])
    expect(said()).toContain("Add an input")
  })

  it("lays out the JSON without a change of what it says", async () => {
    const page = await mount([PERSON], "d")
    await press("JSON Schema")
    const before = json().value
    await type(json(), JSON.stringify(JSON.parse(before)))
    await press("Beautify")
    expect(json().value).toBe(before)
    expect(page.specs).toEqual([PERSON])
  })

  const spec = (name: string, type: InputSpec["type"]): InputSpec => ({
    name,
    type,
    label: literal(name),
  })
  const many = (count: number): InputSpec["type"] => ({
    record: Object.fromEntries(Array.from({ length: count }, (_, i) => [`f${i}`, "string"])),
  })

  it.each<[string, ReadonlyArray<InputSpec>, ReadonlyArray<string>]>([
    ["a choice twice", [spec("size", { choice: ["x", "x"] })], []],
    ["a required field it lacks", [spec("p", { record: { f: "string" }, required: ["g"] })], []],
    ["a name of Daive", [spec("daive_x", "string")], []],
    ["a target of no kind", [spec("on", { target: "" })], []],
    ["a field with no name", [spec("p", { record: { "": "string" } })], []],
    ["too many fields", [spec("p", many(201))], []],
    ["a reserved name", [spec("choice", "string")], ["choice"]],
  ])("shows specs that do not read back, with why: %s", async (owner, specs, reserved) => {
    const page = await mount(specs, owner, { reserved })
    await press("JSON Schema")
    expect(json().getAttribute("aria-invalid")).toBe("true")
    expect(said()).not.toContain("It reads.")
    // Nothing of it is mine: the draft is as it was, and leaving takes nothing.
    expect(page.blocked).toBe(false)
    await press("Fields")
    expect(page.specs).toBe(specs)
    expect(said()).toContain("Add an input")
  })

  it("has room for 200 fields in each input, as the fields do", async () => {
    await mount([spec("one", many(120)), spec("two", many(120))], "room")
    await press("JSON Schema")
    expect(said()).toContain("It reads.")
  })

  it("lets me choose when the draft changed while my text did not read", async () => {
    const claudes = [PERSON, spec("note", "text")]
    const page = await mount([PERSON], "f")
    await press("JSON Schema")
    const mine = json().value.replace('"type": "string"', '"type": "integer"')
    await type(json(), mine.slice(0, -1))
    await page.write(claudes)
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("(note)")

    // Fixed, then left: nothing is taken before I say so.
    await type(json(), mine)
    await act(async () => json().dispatchEvent(new FocusEvent("focusout", { bubbles: true })))
    expect(page.specs).toBe(claudes)
    expect(page.blocked).toBe(true)
    await unmount()
    const again = await mount(claudes, "f")
    expect(again.specs).toBe(claudes)
    expect(json().value).toBe(mine)

    await press("Use mine")
    expect(again.specs.map((one) => one.type)).toEqual([
      { record: { name: "integer" }, required: ["name"] },
    ])
    expect(again.blocked).toBe(false)
  })

  it("goes back to the draft as it is now", async () => {
    const page = await mount([PERSON], "g")
    await press("JSON Schema")
    await type(json(), "{")
    await page.write([spec("note", "text")])
    await press("Use the draft’s")
    expect(page.specs).toEqual([spec("note", "text")])
    expect(Object.keys(JSON.parse(json().value).properties)).toEqual(["note"])
    expect(page.blocked).toBe(false)
  })

  it("says what goes with a name before my text takes it away", async () => {
    const page = await mount([spec("branch", "branch"), spec("note", "text")], "h", {
      stillRead: (name) => (name === "branch" ? "It is filled from the target." : null),
    })
    await press("JSON Schema")
    const before = json().value
    // Renamed alone: it is the same input.
    await type(
      json(),
      before.replaceAll('"branch"', '"source"').replace('"format": "source"', '"format": "branch"'),
    )
    await press("Fields")
    expect(page.specs.map((one) => one.name)).toEqual(["source", "note"])
    await page.write([spec("branch", "branch"), spec("note", "text")])

    await press("JSON Schema")
    const without = JSON.stringify({
      type: "object",
      properties: { note: { type: "string", format: "multiline" } },
      required: ["note"],
    })
    await type(json(), without)
    await press("Fields")
    expect(said()).toContain("It is filled from the target.")
    expect(page.specs.map((one) => one.name)).toEqual(["branch", "note"])
    await press("Take it anyway")
    expect(page.specs.map((one) => one.name)).toEqual(["note"])
  })

  it("does not write as JSON two inputs of one name, which would lose one", async () => {
    await mount([PERSON, { ...PERSON, type: "string" }], "e")
    expect(button("JSON Schema").hasAttribute("disabled")).toBe(true)
  })
})
