import { useT } from "@daive/sdk/i18n/react"
import { GroupLabel, IconButton } from "@daive/sdk/ui"
import { useHost } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Clock, Pencil, X } from "lucide-react"
import type { ReactNode } from "react"
import { NotionMessages } from "../../messages.ts"
import type { FollowState, OpenedPage } from "../../shared/index.ts"
import { closePageAtom } from "../data/notion.ts"
import { PageIcon, useTitle } from "./looks.tsx"

/** The pages under the databases: those I follow alone, then those I opened, which Claude may read. */

const Line = ({
  href,
  icon,
  title,
  current,
  under,
  controls,
}: {
  readonly href: string
  readonly icon: string | null
  readonly title: string
  readonly current: boolean
  readonly under?: ReactNode
  readonly controls: ReactNode
}) => (
  <li
    className={`flex items-center gap-1 rounded-md pr-1 ${current ? "bg-sunken" : "hover:bg-sunken"}`}
  >
    <a
      href={href}
      aria-current={current ? "page" : undefined}
      title={title}
      className="flex min-w-0 flex-1 items-start gap-2 rounded-md px-2.5 py-1.5 text-body text-secondary hover:text-primary"
    >
      <span className="mt-0.5">
        <PageIcon icon={icon} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className={`truncate ${current ? "text-primary" : ""}`}>{title}</span>
        {under}
      </span>
    </a>
    {controls}
  </li>
)

export const PagesBeside = ({
  followed,
  opened,
  openId,
  hrefOfPage,
  onEdit,
  onClosed,
}: {
  /** What I follow, the pages alone. */
  readonly followed: ReadonlyArray<FollowState>
  readonly opened: ReadonlyArray<OpenedPage>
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
                        void close({ payload: { id: page.id } }).then(() => {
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
