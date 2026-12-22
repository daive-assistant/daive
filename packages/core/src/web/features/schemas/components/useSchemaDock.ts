import { draftLabelOf, Refused, type Session, type Text } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import type { DockedPageProps } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useCallback, useMemo } from "react"
import { openSchemaAuthorAtom } from "../data/schemas.ts"
import { SchemasWebMessages } from "../messages.ts"
import { isAuthor } from "../model/list.ts"

/** What Claude writes beside the editor: a draft, or a schema of mine. */
export type SchemaSubject =
  | { readonly _tag: "Draft"; readonly id: string }
  | { readonly _tag: "Schema"; readonly name: string }

/**
 * Claude docked beside the editor, tied to what is open there: it writes that file itself while
 * the form follows it. `before`: what my first message waits for (the draft made on disk), or why
 * it cannot go.
 */
export const useSchemaDock = (
  subject: SchemaSubject,
  claude: boolean,
  before?: () => Promise<Text | null>,
): NonNullable<DockedPageProps["dock"]> => {
  const t = useT(SchemasWebMessages)
  const open = useAtomSet(openSchemaAuthorAtom, { mode: "promiseExit" })
  const title = t("claude.title")
  const draft = subject._tag === "Draft"
  const key = draft ? subject.id : subject.name
  const label = draft ? draftLabelOf(key) : key
  const start = useCallback(
    async (fresh: boolean) => {
      const refusal = (await before?.()) ?? null
      if (refusal !== null) return Exit.fail(new Refused({ message: refusal }))
      return open({
        payload: {
          about: draft ? { _tag: "Draft", id: key } : { _tag: "Schema", name: key },
          title,
          ...(fresh ? { fresh: true } : {}),
        },
      })
    },
    [open, title, draft, key, before],
  )
  const pickable = useMemo(
    () => (session: Session) => isAuthor(session) && session.origin?.label === label,
    [label],
  )
  return {
    id: "core.schemas",
    scope: label,
    title,
    subtitle: draft ? t("claude.draft") : t("claude.schema", { name: key }),
    start,
    pickable,
    intro: draft ? t("claude.introDraft") : t("claude.introSchema"),
    suggestions: draft
      ? [t("claude.suggestFinding"), t("claude.suggestInvoice"), t("claude.suggestScript")]
      : [t("claude.suggestExplain"), t("claude.suggestDescribe"), t("claude.suggestCheck")],
    placeholder: t("claude.placeholder"),
    failed: SchemasWebMessages.text("claude.failed"),
    testId: "schema-author",
    forceOpen: claude,
    // A schema I have is read more than rewritten: its value and its uses keep the room.
    startFolded: !draft,
  }
}
