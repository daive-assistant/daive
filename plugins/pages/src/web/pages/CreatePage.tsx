import { newDraftId, pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Field, Page, PageHeader, Textarea } from "@daive/sdk/ui"
import { failureTextOf, hrefOf, navigate, usePageContext, useQuery } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { Link2, Sparkles } from "lucide-react"
import { type ReactNode, useState } from "react"
import { PagesMessages } from "../../messages.ts"
import { PagesPlugin } from "../../shared/plugin.ts"
import { createWithClaudeAtom } from "../data/atoms.ts"
import { createRoute, draftRoute, listRoute } from "../routes.ts"
import { NewSettings } from "./SettingsPage.tsx"

const IDEAS = ["create.ideaForm", "create.ideaTarget", "create.ideaBoard"] as const

/** `/p/pages/new`: I say what the page is for, Claude writes it; or I join what I have (`?by=hand`). */
export const CreatePage = () => {
  const byHand = useQuery().get("by") === "hand"
  return byHand ? <NewSettings /> : <Describe />
}

const Describe = () => {
  const t = useT(PagesMessages)
  const create = useAtomSet(createWithClaudeAtom, { mode: "promiseExit" })
  // One draft, however often I ask again after a failure.
  const [id] = useState(() => newDraftId(Date.now(), Math.random()))
  const [words, setWords] = useState("")
  const [asked, setAsked] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  const missing = words.trim() === ""
  usePageContext({
    owner: PagesPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("new") },
  })
  const submit = async () => {
    setAsked(true)
    if (missing || pending) return
    setPending(true)
    setFailure(null)
    const exit = await create({ payload: { id, words: words.trim() } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      navigate(draftRoute(exit.value.id, true), { replace: true })
      return
    }
    const text = failureTextOf(exit)
    setFailure(text === null ? t("create.failed") : <TextView text={text} />)
  }
  return (
    <Page
      header={
        <PageHeader
          title={t("create.title")}
          documentTitle={t("create.title")}
          description={t("create.about")}
          breadcrumb={[{ label: t("list.title"), href: hrefOf(listRoute()) }]}
        />
      }
    >
      <form
        className="flex max-w-2xl flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field
          label={t("create.words")}
          help={t("create.wordsHelp")}
          error={asked && missing ? t("create.wordsMissing") : (failure ?? undefined)}
        >
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={words}
              autoFocus
              autosize={{ minRows: 5, maxRows: 14 }}
              placeholder={t("create.placeholder")}
              onChange={(event) => setWords(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit()
              }}
            />
          )}
        </Field>
        <ul aria-label={t("create.ideas")} className="flex flex-wrap gap-2">
          {IDEAS.map((key) => (
            <li key={key}>
              <Button size="sm" onClick={() => setWords(t(key))}>
                {t(`${key}Label`)}
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" icon={Sparkles} pending={pending}>
            {t("create.send")}
          </Button>
          <Button variant="ghost" icon={Link2} href={hrefOf(createRoute(true))}>
            {t("create.byHand")}
          </Button>
        </div>
      </form>
    </Page>
  )
}
