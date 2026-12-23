import { useT } from "@daive/sdk/i18n/react"
import { GroupLabel, IconButton } from "@daive/sdk/ui"
import { failureTextOf, useHost } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Clock, Pencil, TriangleAlert, X } from "lucide-react"
import type { ReactNode } from "react"
import { NotionMessages } from "../../messages.ts"
import type { FollowState, OpenedPage } from "../../shared/index.ts"
import { chosenAtom, closePageAtom, pageAtom } from "../data/notion.ts"
import { followsHere } from "../model/page.ts"
import { PageIcon, useTitle } from "./looks.tsx"

/** The pages under the databases: those I follow alone, then those I opened, which Claude may read. */

/** The link of a page: a click on it opens the page, my gesture. */
const Line = ({
  id,
  href,
  icon,
  title,
  current,
  drifted,
  under,
  controls,
}: {
  readonly id: string
  readonly href: string
  readonly icon: string | null
  readonly title: string
  readonly current: boolean
  /** It changed since Claude read it. */
  readonly drifted: boolean
  readonly under?: ReactNode
  readonly controls?: ReactNode
}) => {
  const t = useT(NotionMessages)
  const choose = useAtomSet(chosenAtom)
  return (
    <li
      className={`flex items-center gap-1 rounded-md pr-1 ${current ? "bg-sunken" : "hover:bg-sunken"}`}
    >
      <a
        href={href}
        aria-current={current ? "page" : undefined}
        title={title}
        onClick={(event) => {
          if (followsHere(event)) choose(id)
        }}
        className="flex min-w-0 flex-1 items-start gap-2 rounded-md px-2.5 py-1.5 text-body text-secondary hover:text-primary"
      >
        <span className="mt-0.5">
          <PageIcon icon={icon} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className={`truncate ${current ? "text-primary" : ""}`}>{title}</span>
          {drifted ? (
            <span className="flex items-start gap-1 text-small text-warning">
              <TriangleAlert aria-hidden className="mt-0.5 size-3 shrink-0" />
              {t("drift.chip")}
            </span>
          ) : null}
          {under}
        </span>
      </a>
      {controls}
    </li>
  )
}

/** A page that changed under a session, by its id: named once what Daive holds of it is there. */
const ChangedLine = ({
  id,
  href,
  current,
}: {
  readonly id: string
  readonly href: string
  readonly current: boolean
}) => {
  const t = useT(NotionMessages)
  const titleOf = useTitle()
  const result = useAtomValue(pageAtom(id))
  const page = AsyncResult.isSuccess(result) ? result.value.page : null
  const title = page === null ? t("kind.page") : titleOf(page.title)
  return (
    <Line
      id={id}
      href={href}
      icon={page?.icon ?? null}
      title={page === null || page.key === null ? title : `${page.key} ${title}`}
      current={current}
      drifted
    />
  )
}

/**
 * The pages that changed since Claude read them and that the list does not show: opened, followed
 * alone, rows of another database or left out by the filter. The menu counts them.
 */
export const ChangedElsewhere = ({
  ids,
  openId,
  hrefOfPage,
}: {
  readonly ids: ReadonlyArray<string>
  readonly openId: string | null
  readonly hrefOfPage: (id: string) => string
}) => {
  const t = useT(NotionMessages)
  if (ids.length === 0) return null
  return (
    <section className="mb-3 flex flex-col gap-1">
      <GroupLabel as="h2" count={ids.length} icon={TriangleAlert}>
        {t("list.changedElsewhere")}
      </GroupLabel>
      <ul aria-label={t("list.changedElsewhere")} className="flex flex-col">
        {ids.map((id) => (
          <ChangedLine key={id} id={id} href={hrefOfPage(id)} current={id === openId} />
        ))}
      </ul>
    </section>
  )
}

export const PagesBeside = ({
  followed,
  opened,
  drifted,
  openId,
  hrefOfPage,
  onEdit,
  onClosed,
}: {
  /** What I follow, the pages alone. */
  readonly followed: ReadonlyArray<FollowState>
  readonly opened: ReadonlyArray<OpenedPage>
  /** What changed since Claude read it, by id. */
  readonly drifted: ReadonlyArray<string>
  readonly openId: string | null
  readonly hrefOfPage: (id: string) => string
  readonly onEdit: (state: FollowState) => void
  /** Claude may no longer read this page. */
  readonly onClosed: (id: string) => void
}) => {
  const t = useT(NotionMessages)
  const titleOf = useTitle()
  const host = useHost()
  const close = useAtomSet(closePageAtom, { mode: "promiseExit" })
  return (
    <div className="flex flex-col gap-4">
      {followed.length === 0 ? null : (
        <ul aria-label={t("list.followed")} className="flex flex-col">
          {followed.map((state) => {
            const { follow } = state
            if (follow.what._tag === "Database") return null
            return (
              <Line
                key={follow.id}
                id={follow.what.page}
                drifted={drifted.includes(follow.what.page)}
                href={hrefOfPage(follow.what.page)}
                icon={state.icon}
                title={follow.name}
                current={openId === follow.what.page}
                controls={
                  <IconButton
                    size="xs"
                    icon={Pencil}
                    label={t("follow.edit.one", { name: follow.name })}
                    onClick={() => onEdit(state)}
                    className="text-tertiary hover:text-primary"
                  />
                }
              />
            )
          })}
        </ul>
      )}
      <section className="flex flex-col gap-1">
        <GroupLabel as="h2" className="px-2.5">
          {t("list.opened")}
        </GroupLabel>
        {opened.length === 0 ? (
          <p className="px-2.5 text-small text-tertiary">{t("list.opened.none")}</p>
        ) : (
          <ul className="flex flex-col">
            {opened.map((page) => {
              const title = titleOf(page.title)
              const until =
                page.until === null ? t("list.untilDone") : t("list.until", { at: page.until })
              return (
                <Line
                  key={page.id}
                  id={page.id}
                  drifted={drifted.includes(page.id)}
                  href={hrefOfPage(page.id)}
                  icon={page.icon}
                  title={page.key === null ? title : `${page.key} ${title}`}
                  current={openId === page.id}
                  under={
                    <span className="flex items-start gap-1 text-small text-tertiary">
                      <Clock aria-hidden className="mt-0.5 size-3 shrink-0" />
                      {until}
                    </span>
                  }
                  controls={
                    <IconButton
                      size="xs"
                      icon={X}
                      label={t("list.close")}
                      onClick={() =>
                        void close({ payload: { id: page.id } }).then((exit) => {
                          // Not taken back: it must not be said that it is.
                          const why = failureTextOf(exit)
                          if (why !== null) return host.toast({ title: why, tone: "danger" })
                          host.toast({ title: NotionMessages.text("list.close.done") })
                          onClosed(page.id)
                        })
                      }
                      className="text-tertiary hover:text-primary"
                    />
                  }
                />
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
