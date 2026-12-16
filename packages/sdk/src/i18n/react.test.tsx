import { assert, describe, it } from "@effect/vitest"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { CatalogRegistry } from "./CatalogRegistry.ts"
import type { Language } from "./Language.ts"
import {
  I18nProvider,
  TextView,
  useFormatters,
  useHasCatalogs,
  useHasText,
  useLanguage,
  useT,
  useText,
} from "./react.tsx"
import { literal, t } from "./Text.ts"
import { Platform, Sessions } from "./testCatalogs.ts"

const registry = new CatalogRegistry({ warn: () => {} })
registry.register(Sessions)
registry.register(Platform)

const render = (language: Language, node: ReactNode) =>
  renderToStaticMarkup(
    <I18nProvider language={language} registry={registry}>
      {node}
    </I18nProvider>,
  )

const Typed = () => {
  const tr = useT(Sessions)
  return (
    <p>
      {tr("title")} · {tr("count", { n: 0 })} ·{" "}
      {tr("readFailed", { what: "api", reason: Platform.text("platform.timeout", { seconds: 3 }) })}
    </p>
  )
}

const TypedErrors = () => {
  const tr = useT(Sessions)
  // @ts-expect-error: `n` is a number
  tr("count", { n: "0" })
  // @ts-expect-error: no such key
  tr("nope")
  return null
}

const Wire = () => {
  const text = useText()
  return <p>{text(t("core.sessions.unknown", { id: "s_1" }))}</p>
}

const Meta = () => {
  const f = useFormatters()
  return (
    <p>
      {useLanguage()} {f.locale} {f.list(["a", "b"])}
    </p>
  )
}

describe("i18n/react", () => {
  it("renders a catalog's messages in the reader's language", () => {
    assert.strictEqual(
      render("en", <Typed />),
      "<p>Sessions · 0 open sessions · I could not read api: no answer after 3 s</p>",
    )
  })

  it("renders a Text from the wire", () => {
    assert.strictEqual(render("en", <Wire />), "<p>Daive does not hold the session s_1.</p>")
    assert.strictEqual(render("en", <TextView text={Sessions.text("title")} />), "Sessions")
    assert.strictEqual(render("en", <TextView text={literal("team/api!42")} />), "team/api!42")
  })

  it("gives the language and its formatters", () => {
    assert.strictEqual(render("en", <Meta />), "<p>en en-US a and b</p>")
  })

  it("needs a provider", () => {
    assert.throws(() => renderToStaticMarkup(<Wire />), /no I18nProvider/)
    assert.isFunction(TypedErrors)
  })

  it("says whether a Text can be rendered: a literal always, a key once its catalog is in", () => {
    const fresh = new CatalogRegistry({ warn: () => {} })
    const Probe = () => {
      const has = useHasText()
      return (
        <p>
          {String(has(Sessions.text("title")))} {String(has(t("plugin.nope")))}{" "}
          {String(has(literal("team/api!42")))}
        </p>
      )
    }
    const probe = () =>
      renderToStaticMarkup(
        <I18nProvider language="en" registry={fresh}>
          <Probe />
        </I18nProvider>,
      )
    assert.strictEqual(probe(), "<p>false false true</p>")
    fresh.register(Sessions)
    assert.strictEqual(probe(), "<p>true false true</p>")
  })

  it("says whether the catalogs of a Text are in: a key its catalog lacks counts", () => {
    const fresh = new CatalogRegistry({ warn: () => {} })
    const Probe = () => {
      const has = useHasCatalogs()
      return (
        <p>
          {String(has(Sessions.text("title")))} {String(has(t("core.sessions.nope")))}{" "}
          {String(has(literal("team/api!42")))}
        </p>
      )
    }
    const probe = () =>
      renderToStaticMarkup(
        <I18nProvider language="en" registry={fresh}>
          <Probe />
        </I18nProvider>,
      )
    assert.strictEqual(probe(), "<p>false false true</p>")
    fresh.register(Sessions)
    assert.strictEqual(probe(), "<p>true true true</p>")
  })
})
