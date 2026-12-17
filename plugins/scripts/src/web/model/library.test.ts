// biome-ignore-all lint/suspicious/noTemplateCurlyInString: snippets are written in VS Code's syntax, `${1:name}`
import { describe, expect, it } from "vitest"
import {
  countOf,
  outlineOf,
  readDoc,
  searchOutline,
  snippetOf,
  summaryOf,
  takesDaive,
} from "./library.ts"

const SOURCE = `/**
 * \`daive:demo\`: a module to read.
 *
 * @example
 * import { things } from "daive:demo"
 */

import { request } from "./request.ts"

const call = (name: string, args: object) => request(\`demo.\${name}\`, args)

/** A thing. */
export interface Thing {
  readonly id: string
}

/** How it ends. */
export type Status = "open" | "closed"

/** Runs a command, \`{ } \${"x"}\` in a string never confuses it. */
export const exec = async (command: string, args: ReadonlyArray<string> = []): Promise<string> => {
  const re = /[{(]/g
  return \`\${command} \${args.join(" ")}\`.replace(re, "")
}

/** A command as a tagged template. */
export interface Dollar {
  (strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): Promise<string>
}

/** Runs a shell line. */
export const $: Dollar = (() => Promise.resolve("")) as unknown as Dollar

/** Says it. */
export async function notify(notice: { readonly title: string; readonly body?: string }): Promise<void> {
  await call("notify", notice)
}

/**
 * The things.
 *
 * @example
 * const all = await things.list()
 */
export const things = {
  /**
   * One thing by its id.
   *
   * @param id - Its id.
   * @example
   * const one = await things.get("a")
   */
  async get(id: string): Promise<Thing> {
    return (await call("get", { id })) as Thing
  },

  /** Every thing, the latest first. */
  async list<T = Thing>(options: { readonly limit?: number } = {}): Promise<Array<T>> {
    return (await call("list", options)) as Array<T>
  },

  /** Sub-things. */
  parts: {
    /** Counts them. */
    count: async (of: string): Promise<number> => Number(of),
  },
}

/** An object of a thing. */
export class Handle {
  readonly #data: Thing
  constructor(data: Thing) {
    this.#data = data
  }

  /** Its id. */
  get id(): string {
    return this.#data.id
  }

  /** Renames it. */
  async rename(name: string): Promise<this> {
    await this.#call(name)
    return this
  }

  async #call(name: string) {
    return call("rename", { name })
  }
}

/** The module itself as one object. */
export interface Demo {
  readonly things: typeof things
}
export const demo: Demo = Object.freeze({ things })

export default demo
`

describe("outlineOf", () => {
  const outline = outlineOf("daive:demo", SOURCE)
  const group = (name: string) => outline.groups.find((one) => one.name === name)

  it("reads the module's doc, its functions, objects, classes and types", () => {
    expect(outline.doc.text).toBe("`daive:demo`: a module to read.")
    expect(outline.groups.map((one) => [one.kind, one.name])).toEqual([
      ["functions", ""],
      ["namespace", "things.parts"],
      ["namespace", "things"],
      ["class", "Handle"],
      ["types", ""],
    ])
    expect(group("")?.entries.map((one) => one.name)).toEqual(["exec", "$", "notify"])
    expect(countOf(outline)).toBe(8)
  })

  it("keeps each signature as written, and its doc", () => {
    const [exec, dollar, notify] = group("")?.entries ?? []
    expect(exec?.signature).toBe(
      "exec(command: string, args: ReadonlyArray<string> = []): Promise<string>",
    )
    expect(exec?.parameters).toEqual([
      { name: "command", optional: false },
      { name: "args", optional: true },
    ])
    expect(dollar?.tagged).toBe(true)
    expect(notify?.signature).toBe(
      "notify(notice: { readonly title: string; readonly body?: string }): Promise<void>",
    )
    const get = group("things")?.entries.find((one) => one.name === "get")
    expect(get?.signature).toBe("get(id: string): Promise<Thing>")
    expect(get?.doc.text).toBe("One thing by its id.")
    expect(get?.doc.params).toEqual({ id: "Its id." })
    expect(get?.doc.examples).toEqual(['const one = await things.get("a")'])
    expect(group("things")?.entries.find((one) => one.name === "list")?.signature).toBe(
      "list<T = Thing>(options: { readonly limit?: number } = {}): Promise<Array<T>>",
    )
    expect(group("things.parts")?.entries[0]?.signature).toBe("count(of: string): Promise<number>")
  })

  it("keeps the doc of an export that follows an arrow written without braces", () => {
    const generated = outlineOf(
      "daive:forge",
      `/** Read one. */
export const read = (target: string): Promise<{
  readonly title: string
}> =>
  __call("forge.read", target) as Promise<{ readonly title: string }>

/** Label one. */
export const label = (target: string): Promise<{}> =>
  __call("forge.label", target) as Promise<{}>

/** A row. */
export interface Row {
  readonly id: string
}
`,
    )
    expect(
      generated.groups.flatMap((one) => one.entries.map((entry) => [entry.name, entry.doc.text])),
    ).toEqual([
      ["read", "Read one."],
      ["label", "Label one."],
      ["Row", "A row."],
    ])
  })

  it("lists a class's public members, as members of an object of it", () => {
    expect(group("Handle")?.entries.map((one) => [one.kind, one.signature])).toEqual([
      ["property", "id: string"],
      ["method", "rename(name: string): Promise<this>"],
    ])
  })

  it("leaves out the module as one object and its default export", () => {
    expect(group("")?.entries.some((one) => one.name === "demo")).toBe(false)
  })
})

const must = <A>(value: A | undefined): A => {
  if (value === undefined) throw new Error("missing")
  return value
}

describe("snippetOf", () => {
  const outline = outlineOf("daive:demo", SOURCE)
  const entry = (owner: string, name: string) =>
    outline.groups.find((one) => one.name === owner)?.entries.find((one) => one.name === name)

  it("awaits a function, asks its required parameters, and names what to import", () => {
    expect(snippetOf(must(entry("things", "get")), "import")).toEqual({
      snippet: "await things.get(${1:id})$0",
      imports: "things",
    })
    expect(snippetOf(must(entry("things", "list")), "import").snippet).toBe(
      "await things.list($1)$0",
    )
    expect(snippetOf(must(entry("things.parts", "count")), "import")).toEqual({
      snippet: "await things.parts.count(${1:of})$0",
      imports: "things",
    })
  })

  it("goes through daive, calls an object's member on it, and writes a tagged template", () => {
    expect(snippetOf(must(entry("", "exec")), "daive")).toEqual({
      snippet: "await daive.exec(${1:command})$0",
      imports: null,
    })
    expect(snippetOf(must(entry("Handle", "rename")), "import")).toEqual({
      snippet: "await ${1:handle}.rename(${2:name})$0",
      imports: null,
    })
    expect(snippetOf(must(entry("", "$")), "import").snippet).toBe("await $`${1:command}`$0")
  })
})

describe("the rest", () => {
  it("reads a doc comment's tags", () => {
    const doc = readDoc(
      "/**\n * Does it.\n *\n * @deprecated Use the other.\n * @example\n * a()\n *   b()\n */",
    )
    expect(doc).toEqual({
      text: "Does it.",
      examples: ["a()\n  b()"],
      params: {},
      deprecated: true,
    })
  })

  it("takes a fenced block of the text, or of an example, as an example", () => {
    const doc = readDoc(
      '/**\n * Sends it.\n *\n * ```ts\n * await notify({ title: "x" })\n * ```\n *\n * @example\n * ```ts\n * b()\n * ```\n */',
    )
    expect(doc.text).toBe("Sends it.")
    expect(doc.examples).toEqual(['await notify({ title: "x" })', "b()"])
  })

  it("says the first sentence", () => {
    expect(summaryOf("Finds merge requests. Then more.")).toBe("Finds merge requests.")
    expect(summaryOf("The runs:\n- a")).toBe("The runs.")
    expect(summaryOf("The rows found, by id; 100 at most.")).toBe("The rows found, by id.")
    expect(
      summaryOf(
        "Comment, or reply (`discussion`, its id from list_discussions; not another). More.",
      ),
    ).toBe("Comment, or reply (`discussion`, its id from list_discussions; not another).")
    expect(summaryOf("Resolve it, or reopen it with `resolved: false`. More.")).toBe(
      "Resolve it, or reopen it with `resolved: false`.",
    )
    expect(summaryOf("No end")).toBe("No end")
  })

  it("searches by name, owner and doc, accents aside", () => {
    const outline = outlineOf("daive:demo", SOURCE)
    const found = searchOutline(outline, "things lat")
    expect(found.groups.flatMap((one) => one.entries.map((entry) => entry.name))).toEqual(["list"])
    expect(searchOutline(outline, "  ").groups.length).toBe(outline.groups.length)
  })

  it("tells when the default export takes daive", () => {
    expect(takesDaive("export default async function (input: Input, daive: Daive) {}")).toBe(true)
    expect(takesDaive("export default async (input, daive) => 1")).toBe(true)
    expect(takesDaive("export default async function (input: Input) {}")).toBe(false)
  })
})
