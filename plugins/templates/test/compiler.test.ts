import { rmSync } from "node:fs"
import { join } from "node:path"
import { pluginClient, TestApp } from "@daive/sandbox/testing"
import { afterAll, assert, layer } from "@effect/vitest"
import { Effect } from "effect"
import { EXAMPLES, exampleFiles, markdownOf, TemplatesPlugin } from "../src/shared/index.ts"
import { PLUGINS, templateText, testHome, viewText, writeTree } from "./fixtures.ts"

/** The code of a template is written as by someone else: what the compiler never does for it. */
const world = testHome()
afterAll(() => rmSync(world.home, { recursive: true, force: true }))

const SECRET = "SECRET-OUTSIDE"
writeTree(world.outside, {
  "secret.ts": `export const secret = "${SECRET}"\n`,
  "secret.css": `.x{content:"${SECRET}"}\n`,
  "plugin.js": `throw new Error("${SECRET}")\n`,
})
const outside = join(world.outside, "secret.ts")
const own = (name: string, files: Readonly<Record<string, string>>) =>
  writeTree(join(world.templates, name), { "template.json": templateText(), ...files })

const importing = (specifier: string) =>
  viewText("x", `import { secret } from ${JSON.stringify(specifier)}\nconsole.log(secret)`)

/** One template for each thing a template's code could ask the compiler. */
const REFUSED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "goes-up": { "src/index.tsx": importing("../../../../outside/secret") },
  "its-own-json": { "src/index.tsx": importing("../template.json") },
  absolute: { "src/index.tsx": importing(outside) },
  "file-url": { "src/index.tsx": importing(`file://${outside}`) },
  "data-url": { "src/index.tsx": importing("data:text/javascript,export const secret = 1") },
  "from-the-network": { "src/index.tsx": importing("https://example.com/secret.js") },
  "a-package": { "src/index.tsx": importing("effect") },
  "a-node-module": { "src/index.tsx": importing("node:fs") },
  required: { "src/index.tsx": viewText("x", `console.log(require(${JSON.stringify(outside)}))`) },
  "imported-later": {
    "src/index.tsx": viewText("x", `import(${JSON.stringify(outside)}).then(console.log)`),
  },
  "another-jsx": {
    "src/index.tsx": `/** @jsxImportSource effect */\n${viewText("x")}`,
  },
  // No configuration of the folder is read: its paths mean nothing.
  "its-own-paths": {
    "src/index.tsx": importing("far/secret"),
    "src/tsconfig.json": JSON.stringify({
      compilerOptions: { baseUrl: ".", paths: { "far/*": [`${world.outside}/*`] } },
    }),
    "tsconfig.json": JSON.stringify({
      compilerOptions: { baseUrl: ".", paths: { "far/*": [`${world.outside}/*`] } },
    }),
  },
  "css-import": {
    "src/index.tsx": viewText("x", `import "./look.css"`),
    "src/look.css": `@import "${join(world.outside, "secret.css")}";\n`,
  },
  "css-plugin": {
    "src/index.tsx": viewText("x", `import "./look.css"`),
    "src/look.css": `@plugin "${join(world.outside, "plugin.js")}";\n`,
  },
  "css-config": {
    "src/index.tsx": viewText("x", `import "./look.css"`),
    "src/look.css": `@config "${join(world.outside, "plugin.js")}";\n`,
  },
}
for (const [name, files] of Object.entries(REFUSED)) own(name, files)
for (const { id } of EXAMPLES) {
  own(`example-${id}`, Object.fromEntries(exampleFiles(id).map((one) => [one.path, one.content])))
}
// Configurations that would run code, beside a view that compiles.
own("its-own-configs", {
  "src/index.tsx": viewText("Compiled"),
  "rolldown.config.js": `throw new Error("ran")\n`,
  "tailwind.config.js": `throw new Error("ran")\n`,
  "package.json": `{ "imports": { "react": "./src/fake.ts" } }`,
  "src/tsconfig.json": `{ "extends": "/nowhere.json", "compilerOptions": { "jsx": "preserve" } }`,
})
own("one-component", {
  "src/index.tsx": `import { Card } from "@daive/templates"\nexport default () => <Card>One</Card>\n`,
})
own("every-component", {
  "src/index.tsx": `import * as library from "@daive/templates"\nexport default () => <p>{Object.keys(library).join(" ")}</p>\n`,
})

layer(TestApp({ plugins: PLUGINS, home: world.home }), { excludeTestServices: true })(
  "the compiler of the templates",
  (it) => {
    for (const name of Object.keys(REFUSED)) {
      it.effect(`refuses a template that asks for more than its folder: ${name}`, () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          const made = yield* templates.CompileTemplate({ name })
          assert.strictEqual(made._tag, "Failed")
          assert.notInclude(JSON.stringify(made), SECRET)
        }),
      )
    }

    it.effect("reads no configuration of the folder", () =>
      Effect.gen(function* () {
        const templates = yield* pluginClient(TemplatesPlugin)
        const made = yield* templates.CompileTemplate({ name: "its-own-configs" })
        assert.strictEqual(made._tag, "Compiled")
        if (made._tag === "Compiled") assert.include(made.code.js, "Compiled")
      }),
    )

    it.effect("puts in a template what it uses of the SDK's components, and no more", () =>
      Effect.gen(function* () {
        const templates = yield* pluginClient(TemplatesPlugin)
        const one = yield* templates.CompileTemplate({ name: "one-component" })
        const every = yield* templates.CompileTemplate({ name: "every-component" })
        if (one._tag !== "Compiled" || every._tag !== "Compiled") {
          return assert.fail(JSON.stringify([one, every]).slice(0, 300))
        }
        // The dialog's, script and style: in the one that has it alone.
        assert.include(every.code.js, "76vh")
        assert.include(every.code.css, "76vh")
        assert.notInclude(one.code.js, "76vh")
        assert.notInclude(one.code.css, "76vh")
        assert.include(one.code.css, ".rounded-xl")
        assert.isBelow(one.code.js.length, 300_000)
        // Every language's grammar, which the SDK loads on demand, stays out.
        assert.isBelow(every.code.js.length, 1_500_000)
      }),
    )

    it.effect("compiles every example of a view", () =>
      Effect.gen(function* () {
        const templates = yield* pluginClient(TemplatesPlugin)
        const views = EXAMPLES.filter((one) => markdownOf(null, one.files) === null)
        assert.lengthOf(views, 4)
        for (const { id } of views) {
          const made = yield* templates.CompileTemplate({ name: `example-${id}` })
          assert.strictEqual(made._tag, "Compiled", JSON.stringify(made).slice(0, 300))
        }
      }),
    )
  },
)
