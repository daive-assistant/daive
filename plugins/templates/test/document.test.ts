import { createHash } from "node:crypto"
import { assert, describe, it } from "@effect/vitest"
import { documentOf, exportFileOf, inlineCode, inlineStyle, policyOf } from "../src/shared/frame.ts"

const digest = (text: string) => `sha256-${createHash("sha256").update(text).digest("base64")}`
const codeOf = (js: string, css = "") => {
  const held = { js: inlineCode(js), css: inlineStyle(css) }
  return { ...held, jsHash: digest(held.js), cssHash: digest(held.css) }
}

/** The document the outer frame of `html` holds, its attribute read back. */
const innerOf = (html: string): string =>
  (/srcdoc="([^"]*)"/.exec(html)?.[1] ?? "")
    .replaceAll("&lt;", "<")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")

describe("the policy", () => {
  const code = codeOf("run()", "p{}")
  const policy = policyOf(code)
  const directives = Object.fromEntries(
    policy.split("; ").map((one) => {
      const [name = "", ...rest] = one.split(" ")
      return [name, rest.join(" ")]
    }),
  )

  it("lets nothing in by default, nor to the network, a frame, a worker or a form", () => {
    for (const name of [
      "default-src",
      "connect-src",
      "frame-src",
      "worker-src",
      "base-uri",
      "form-action",
    ]) {
      assert.strictEqual(directives[name], "'none'", name)
    }
  })

  it("runs the one script there is, by its digest, and no other", () => {
    assert.strictEqual(directives["script-src"], `'${code.jsHash}'`)
    assert.notMatch(policy, /unsafe-eval|\*|https?:|'self'/)
  })

  it("lets a library write its styles, which reach no address", () => {
    assert.strictEqual(directives["style-src"], "'unsafe-inline'")
    assert.strictEqual(policy.split("unsafe").length, 2)
    assert.strictEqual(directives["img-src"], "data: blob:")
    assert.strictEqual(directives["font-src"], "data:")
  })
})

describe("documentOf", () => {
  const code = codeOf(
    `say("</script><script>alert(1)</script>", "<!--")`,
    `p::after{content:"</style>"}`,
  )

  it("puts the code in a frame with scripts and nothing else, in a document that runs nothing", () => {
    const html = documentOf({ code, title: "A view" })
    assert.deepStrictEqual(html.match(/sandbox="[^"]*"/g), [`sandbox="allow-scripts"`])
    assert.notInclude(html.replace(/srcdoc="[^"]*"/, ""), "<script")
    // Both documents hold the policy, before anything else they load.
    assert.strictEqual(html.split("Content-Security-Policy").length, 3)
  })

  it("holds the script as it was digested, and nothing in it ends its element", () => {
    const inner = innerOf(documentOf({ code, title: "A view" }))
    const scripts = [...inner.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((one) => one[1] ?? "")
    assert.deepStrictEqual(scripts.map(digest), [code.jsHash])
    const sheets = [...inner.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((one) => one[1] ?? "")
    assert.deepStrictEqual(sheets.map(digest), [code.cssHash])
  })

  it("holds a title and data as texts, whatever they say", () => {
    const evil = `"></iframe><script>alert(1)</script>`
    const html = documentOf({
      code: codeOf("run()"),
      title: evil,
      boot: { inputs: { evil }, data: {} },
    })
    assert.notInclude(html.replace(/srcdoc="[^"]*"/, ""), "<script")
    const inner = innerOf(html)
    assert.strictEqual(inner.match(/<script/g)?.length, 2)
    const held = /<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/.exec(inner)?.[1]
    assert.deepStrictEqual(JSON.parse(held ?? ""), { inputs: { evil }, data: {} })
  })
})

describe("exportFileOf", () => {
  it("is the template's name and the day", () => {
    assert.strictEqual(exportFileOf("report", new Date(2026, 0, 5)), "report-2026-01-05.html")
  })
})
