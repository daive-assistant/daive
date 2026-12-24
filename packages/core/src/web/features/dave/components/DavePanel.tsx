import { literal, type Text } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { IconButton, Menu, toast } from "@daive/sdk/ui"
import { failureTextOf, hrefOf, sessionAtom, usePath } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { ArrowUpRight, Ellipsis, MessageSquarePlus, Sparkles, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { SessionConversation, SessionStatus } from "../../sessions/index.ts"
import { daveSessionAtom, openDaveAtom, showDavePageAtom } from "../data/dave.ts"
import { DaveWebMessages } from "../messages.ts"
import { DAVE_PANEL } from "./DaveButton.tsx"

/** How long a page has to say its title once I am on it. */
const TITLE_MS = 300

/** Tells Dave the page I look at while its panel shows: what "this agent" means to it. */
const useShownPage = () => {
  const path = usePath()
  const show = useAtomSet(showDavePageAtom, { mode: "promiseExit" })
  useEffect(() => {
    const tell = () => {
      if (document.visibilityState === "visible") {
        void show({ payload: { path: path.slice(0, 2_000), title: document.title.slice(0, 500) } })
      }
    }
    const timer = setTimeout(tell, TITLE_MS)
    window.addEventListener("focus", tell)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("focus", tell)
    }
  }, [path, show])
}

/**
 * Dave, unfolded beside the page: the one conversation that changes my Daive. Its session is made
 * with my first message, and stays the same until I start a new one. `focus`: I just opened it, so
 * its composer takes the focus.
 */
export const DavePanel = ({
  focus,
  onClose,
}: {
  readonly focus: boolean
  readonly onClose: () => void
}) => {
  const t = useT(DaveWebMessages)
  const text = useText()
  const open = useAtomSet(openDaveAtom, { mode: "promiseExit" })
  const held = useAtomValue(daveSessionAtom)
  // Until the sessions say it themselves.
  const [made, setMade] = useState<string | null>(null)
  const madeHeld = useAtomValue(sessionAtom(made ?? ""))
  const shown = madeHeld ?? held
  const session = shown?.id ?? null
  const panel = useRef<HTMLElement>(null)
  useShownPage()
  useEffect(() => {
    if (focus) panel.current?.querySelector("textarea")?.focus()
  }, [focus])

  const create = async (
    fresh: boolean,
  ): Promise<{ readonly session: string } | { readonly failure: Text }> => {
    const exit = await open({ payload: fresh ? { fresh } : {} })
    return Exit.isSuccess(exit)
      ? exit.value
      : { failure: failureTextOf(exit) ?? literal(t("failed")) }
  }
  const startFresh = async () => {
    const result = await create(true)
    if ("failure" in result) toast({ tone: "danger", title: text(result.failure) })
    else setMade(result.session)
  }
  return (
    <aside
      ref={panel}
      id={DAVE_PANEL}
      aria-label={t("name")}
      className="flex h-full min-w-0 flex-col overflow-clip rounded-2xl bg-surface shadow-sm ring-1 ring-default"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-subtle pr-2 pl-4">
        <Sparkles aria-hidden className="size-4 shrink-0 text-accent" />
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h2 className="text-body font-semibold text-primary">{t("name")}</h2>
          {shown === null ? null : <SessionStatus session={shown} still />}
        </div>
        {session === null ? null : (
          <Menu
            align="end"
            trigger={<IconButton size="sm" icon={Ellipsis} label={t("options")} />}
            items={[
              {
                key: "fresh",
                icon: MessageSquarePlus,
                label: t("fresh"),
                description: t("freshHelp"),
                onSelect: () => void startFresh(),
              },
              {
                key: "page",
                icon: ArrowUpRight,
                label: t("openPage"),
                href: hrefOf(`/sessions/${session}`),
              },
            ]}
          />
        )}
        <IconButton size="sm" icon={X} label={t("close")} onClick={onClose} />
      </header>
      <SessionConversation
        key={session ?? "new"}
        session={session ?? { key: "dave", create: () => create(false), onCreated: setMade }}
        intro={t("intro")}
        suggestions={[t("suggest.review"), t("suggest.list"), t("suggest.page")]}
        placeholder={t("placeholder")}
      />
    </aside>
  )
}
