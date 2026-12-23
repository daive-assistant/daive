import { literal, type Space, type Text } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { IconButton, Menu, toast } from "@daive/sdk/ui"
import { failureTextOf, hrefOf, sessionAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { ArrowUpRight, Bot, Ellipsis, MessageSquarePlus } from "lucide-react"
import { useState } from "react"
import { SessionConversation, SessionStatus } from "../../sessions/index.ts"
import { openBuddyAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { BuddyFreedom } from "./BuddyFreedom.tsx"
import { ClosePane, PaneBar } from "./Pane.tsx"

/**
 * Buddy: the one conversation the space is run from. Its session is made with my first message, and
 * again when Daive no longer holds the last one.
 */
export const BuddyPane = ({
  space,
  onClose,
}: {
  readonly space: Space
  readonly onClose: () => void
}) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const open = useAtomSet(openBuddyAtom, { mode: "promiseExit" })
  // What it was opened with, until the space says so itself.
  const [made, setMade] = useState<string | null>(null)
  const id = space.buddy ?? made
  // Read under a name no session has while there is none: it answers that it holds none.
  const held = useAtomValue(sessionAtom(id ?? ""))
  const session = id === null || held === null ? null : id
  const create = async (
    fresh: boolean,
  ): Promise<{ readonly session: string } | { readonly failure: Text }> => {
    const exit = await open({ payload: { id: space.id, ...(fresh ? { fresh } : {}) } })
    return Exit.isSuccess(exit)
      ? exit.value
      : { failure: failureTextOf(exit) ?? literal(t("spaceFailed")) }
  }
  const startFresh = async () => {
    const result = await create(true)
    if ("failure" in result) toast({ tone: "danger", title: text(result.failure) })
    else setMade(result.session)
  }
  return (
    <section aria-label={t("buddy")} className="flex h-full min-w-0 flex-col">
      <PaneBar
        icon={<Bot aria-hidden className="size-4 shrink-0 text-accent" />}
        title={
          <>
            <h2 className="text-body font-semibold text-primary">{t("buddy")}</h2>
            {held == null || session === null ? null : <SessionStatus session={held} still />}
          </>
        }
      >
        <BuddyFreedom space={space} />
        {session === null ? null : (
          <Menu
            align="end"
            trigger={<IconButton size="sm" icon={Ellipsis} label={t("buddy.options")} />}
            items={[
              {
                key: "fresh",
                icon: MessageSquarePlus,
                label: t("buddy.fresh"),
                description: t("buddy.freshHelp"),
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
        <ClosePane onClose={onClose} />
      </PaneBar>
      <SessionConversation
        key={session ?? "new"}
        session={
          session ?? {
            key: `space:${space.id}`,
            create: () => create(id !== null),
            onCreated: setMade,
          }
        }
        intro={t("buddy.intro", { space: space.name })}
        suggestions={[t("buddy.where"), t("buddy.next"), t("buddy.review")]}
        placeholder={t("buddy.placeholder")}
      />
    </section>
  )
}
