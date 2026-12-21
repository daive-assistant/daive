import type { ClashFile, ClashSide, Collision } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button, PopoverClose, SkeletonText, useNow } from "@daive/sdk/ui"
import { hrefOf, navigate, type SideOpen, sessionAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { ExternalLink, GitCompareArrows } from "lucide-react"
import type { KeyboardEvent } from "react"
import { collisionAtom } from "../data/radar.ts"
import { RadarWebMessages } from "../messages.ts"
import {
  absoluteIn,
  blocksInOrder,
  countsOf,
  firstLineOf,
  linesOf,
  raises,
} from "../model/radarModel.ts"

/** Control characters of a file's path, made visible: a path is shown, never obeyed. */
const visible = (text: string) =>
  [...text]
    .map((char) => {
      const code = char.charCodeAt(0)
      return code < 0x20 || code === 0x7f ? `\\u${code.toString(16).padStart(4, "0")}` : char
    })
    .join("")

/** A side's lead session, by its title. */
const useTitleOf = (side: ClashSide): string => {
  const t = useT(RadarWebMessages)
  const lead = side.sessions[0] ?? ""
  const session = useAtomValue(sessionAtom(lead))
  return session?.title ?? t("unknownSession")
}

/** One file of the collision: where its blocks are on each side, or why it clashes without them. */
const FileRows = ({
  file,
  titleA,
  titleB,
}: {
  readonly file: ClashFile
  readonly titleA: string
  readonly titleB: string
}) => {
  const t = useT(RadarWebMessages)
  const { real, added } = blocksInOrder(file)
  const count = file.blocks.length + file.moreBlocks
  const where = (line: string | null) => line ?? t("notFound")
  return (
    <li className="flex flex-col gap-1 border-t border-default px-4 py-2.5 first:border-t-0">
      <div className="flex min-w-0 items-baseline gap-2">
        <code
          className="min-w-0 flex-1 truncate font-mono text-mono-sm text-primary"
          title={file.path}
        >
          <bdi>{visible(file.path)}</bdi>
        </code>
        <span className="shrink-0 text-caption text-secondary">
          {file.kind === "content"
            ? t("sameLines")
            : file.kind === "addAdd"
              ? t("bothCreated")
              : null}
        </span>
      </div>
      {file.kind === "modifyDelete" || file.kind === "other" ? (
        <p className="text-small text-secondary">{t(`kind.${file.kind}`)}</p>
      ) : null}
      {real.map(({ block, index }) => (
        <p key={index} className="text-small text-secondary tabular-nums">
          {t("blockPlace", {
            index: index + 1,
            count,
            placeA: block.a.lines === 0 ? t("noLines") : where(linesOf(block.a)),
            titleA,
            placeB: block.b.lines === 0 ? t("noLines") : where(linesOf(block.b)),
            titleB,
          })}
        </p>
      ))}
      {added.map(({ index }) => (
        <p key={index} className="text-small text-tertiary">
          {t("bothAdded", { index: index + 1, count })}
        </p>
      ))}
      {file.moreBlocks > 0 ? (
        <p className="text-small text-tertiary">{t("moreBlocks", { count: file.moreBlocks })}</p>
      ) : null}
    </li>
  )
}

/** The card of a collision that exists: its sides, its files, and the ways to look at them. */
const CardBody = ({
  collision,
  session,
  openFile,
}: {
  readonly collision: Collision
  readonly session: string
  readonly openFile?: ((open: SideOpen) => void) | undefined
}) => {
  const t = useT(RadarWebMessages)
  const f = useFormatters()
  const now = useNow()
  const titleA = useTitleOf(collision.a)
  const titleB = useTitleOf(collision.b)
  const mine: "a" | "b" = collision.b.sessions.includes(session) ? "b" : "a"
  const own = mine === "a" ? collision.a : collision.b
  const other = mine === "a" ? collision.b : collision.a
  const counts = countsOf(collision)
  const first = collision.files.find(raises) ?? collision.files[0]
  const keeper = collision.told === null ? null : collision.told.keeps === "a" ? titleA : titleB
  const branchOf = (side: ClashSide) => side.branch ?? t("detached")

  const open = () => {
    const line = first === undefined ? null : firstLineOf(first, mine)
    if (openFile !== undefined && first !== undefined) {
      openFile({ path: absoluteIn(own.folder, first.path), ...(line === null ? {} : { line }) })
      return
    }
    navigate(`/sessions/${encodeURIComponent(session)}/changes`)
  }
  const lead = other.sessions[0]

  return (
    <>
      <header className="flex flex-col gap-1 border-b border-default px-4 py-3">
        <h2 className="flex items-center gap-2 text-body font-semibold text-primary">
          <GitCompareArrows aria-hidden className="size-4 shrink-0 text-waiting" />
          {t("cardTitle")}
        </h2>
        <p className="flex min-w-0 items-center gap-2 text-small text-primary">
          <span className="min-w-0 truncate">
            {t("sideOf", { title: titleA, branch: branchOf(collision.a) })}
          </span>
          <span aria-hidden className="shrink-0 text-tertiary">
            ⇄
          </span>
          <span className="min-w-0 truncate">
            {t("sideOf", { title: titleB, branch: branchOf(collision.b) })}
          </span>
        </p>
        <p className="text-small text-secondary">
          {t("meta", {
            since: collision.since,
            checked: collision.checkedAt,
            now: Math.max(now, collision.checkedAt),
            files: counts.files,
            blocks: counts.blocks,
            added: counts.bothAdded,
          })}
        </p>
      </header>
      <ul className="flex flex-col">
        {collision.files.map((file) => (
          <FileRows key={file.path} file={file} titleA={titleA} titleB={titleB} />
        ))}
        {collision.moreFiles > 0 ? (
          <li className="border-t border-default px-4 py-2 text-small text-tertiary">
            {t("moreFiles", { count: collision.moreFiles })}
          </li>
        ) : null}
      </ul>
      <footer className="flex flex-col gap-2 border-t border-default px-4 py-3">
        {collision.told === null || keeper === null ? null : (
          <p className="text-small text-secondary">
            {t("told", { at: collision.told.at, title: keeper })}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            icon={ExternalLink}
            onClick={open}
            title={t("openHint")}
          >
            {t("open")}
          </Button>
          {lead === undefined ? null : (
            <Button
              size="sm"
              variant="ghost"
              href={hrefOf(`/sessions/${encodeURIComponent(lead)}/changes`)}
            >
              {t("openOther")}
            </Button>
          )}
        </div>
        <span className="sr-only">{f.dateTime(collision.checkedAt)}</span>
      </footer>
    </>
  )
}

/**
 * The card of a collision (`id`), as `session` sees it: the conflict a merge of the two branches
 * would hit, its files and where its blocks are on each side (as the last check read them).
 * `openFile`: opens a file of the session's folder in a side of its page; without it, `Open` leads
 * to the session's changes. The keys it handles never reach the tile it is drawn from.
 */
export const ClashCard = ({
  id,
  session,
  openFile,
}: {
  readonly id: string
  readonly session: string
  readonly openFile?: ((open: SideOpen) => void) | undefined
}) => {
  const t = useT(RadarWebMessages)
  const collision = useAtomValue(collisionAtom(id))
  const contain = (event: KeyboardEvent) => event.stopPropagation()
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only keeps its keys from the tile.
    <div className="flex flex-col" onKeyDown={contain}>
      {collision === undefined ? (
        <div className="px-4 py-3">
          <span className="sr-only">{t("cardLoading")}</span>
          <SkeletonText lines={3} />
        </div>
      ) : collision === null ? (
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <p className="text-body text-primary">{t("gone")}</p>
          <PopoverClose asChild>
            <Button size="sm" variant="secondary">
              {t("close")}
            </Button>
          </PopoverClose>
        </div>
      ) : (
        <CardBody collision={collision} session={session} openFile={openFile} />
      )}
    </div>
  )
}
