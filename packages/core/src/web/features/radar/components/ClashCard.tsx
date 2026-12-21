import {
  type BlockPlace,
  type BlockText,
  type ClashBlock,
  type ClashBlockText,
  type ClashFile,
  type ClashSide,
  type Collision,
  exactIgnorePattern,
  isTextKey,
  type Session,
  type TellResult,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  CodeBlock,
  ErrorState,
  PopoverClose,
  SegmentedControl,
  SkeletonText,
  toast,
  useNow,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  hrefOf,
  navigate,
  type SideOpen,
  sessionAtom,
  workspacesAtom,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ChevronRight, ExternalLink, EyeOff, GitCompareArrows, Send } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react"
import {
  blocksAtom,
  blocksKeyOf,
  collisionAtom,
  sideKeyOf,
  sideOutsideAtom,
  tellCollisionAtom,
  updateRadarPolicyAtom,
} from "../data/radar.ts"
import { RadarWebMessages } from "../messages.ts"
import {
  absoluteIn,
  blockAfter,
  blocksInOrder,
  countsOf,
  fileToIgnore,
  firstLineOf,
  ignoreWith,
  linesOf,
  otherSide,
  proposedKeeper,
  raises,
  shortCommit,
  textOf,
  visibleCode,
} from "../model/radarModel.ts"

/** Control characters of a file's path, made visible: a path is shown, never obeyed. */
const visible = (text: string) =>
  [...text]
    .map((char) => {
      const code = char.charCodeAt(0)
      return code < 0x20 || code === 0x7f ? `\\u${code.toString(16).padStart(4, "0")}` : char
    })
    .join("")

/** A side's lead session; `undefined` while the sessions are unread, `null` once it is gone. */
const useLeadOf = (side: ClashSide): Session | null | undefined =>
  useAtomValue(sessionAtom(side.sessions[0] ?? ""))

/** The two sides as the card names them. */
interface Sides {
  readonly titleA: string
  readonly titleB: string
}

/** A marker line of the conflict, as git writes it. */
const Marker = ({ children }: { readonly children: ReactNode }) => (
  <p className="truncate font-mono text-mono-sm text-tertiary">
    <bdi>{children}</bdi>
  </p>
)

/** One part of a block: its lines from the side's file, numbered from where they sit there. */
const Part = ({ text, place }: { readonly text: BlockText; readonly place: BlockPlace | null }) => {
  const t = useT(RadarWebMessages)
  if (text.text === "") return <p className="pl-3 text-small text-tertiary">{t("noPartLines")}</p>
  return (
    <div className="flex flex-col gap-0.5">
      <CodeBlock
        code={visibleCode(text.text)}
        lineNumbers={place !== null && place.line !== null}
        firstLine={place?.line ?? 1}
        maxLines={12}
        wrap
        bare
      />
      {text.cut ? <p className="text-caption text-tertiary">{t("partCut")}</p> : null}
    </div>
  )
}

/** A block as the conflict git would write: our lines, the base's, theirs, between markers. */
const BlockParts = ({
  block,
  text,
  sides,
  base,
}: {
  readonly block: ClashBlock
  readonly text: ClashBlockText
  readonly sides: Sides
  readonly base: string
}) => {
  const t = useT(RadarWebMessages)
  return (
    <div className="flex flex-col gap-1">
      <Marker>{`<<<<<<< ${sides.titleA}`}</Marker>
      <Part text={text.a} place={block.a} />
      {text.base === null ? null : (
        <>
          <Marker>{`||||||| ${t("baseMarker", { commit: shortCommit(base) })}`}</Marker>
          <Part text={text.base} place={null} />
        </>
      )}
      <Marker>=======</Marker>
      <Part text={text.b} place={block.b} />
      <Marker>{`>>>>>>> ${sides.titleB}`}</Marker>
    </div>
  )
}

/** The blocks' texts: `undefined` while they are read. */
type Texts = ReadonlyArray<ClashBlockText> | undefined

/** A block where both only added lines: folded, its lines shown on demand. */
const AddedBlock = ({
  file,
  index,
  count,
  texts,
  sides,
  base,
}: {
  readonly file: ClashFile
  readonly index: number
  readonly count: number
  readonly texts: Texts
  readonly sides: Sides
  readonly base: string
}) => {
  const t = useT(RadarWebMessages)
  const [open, setOpen] = useState(false)
  const block = file.blocks[index]
  const text = texts === undefined ? undefined : textOf(texts, file.path, index)
  return (
    <div data-clash-block tabIndex={-1} className="flex flex-col gap-1 rounded-md outline-none">
      <p className="text-small text-tertiary">{t("bothAdded", { index: index + 1, count })}</p>
      {text === undefined || block === undefined ? null : (
        <>
          <Button
            size="sm"
            variant="ghost"
            icon={ChevronRight}
            aria-expanded={open}
            className="self-start"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? t("hideAdded") : t("showAdded")}
          </Button>
          {open ? <BlockParts block={block} text={text} sides={sides} base={base} /> : null}
        </>
      )}
    </div>
  )
}

/** One file of the collision: its blocks as the conflict, or why it clashes without them. */
const FileRows = ({
  file,
  texts,
  sides,
  base,
  onFocusFile,
}: {
  readonly file: ClashFile
  readonly texts: Texts
  readonly sides: Sides
  readonly base: string
  /** The file where the focus went last: the one `Ignore this file` takes. */
  readonly onFocusFile: (path: string) => void
}) => {
  const t = useT(RadarWebMessages)
  const { real, added } = blocksInOrder(file)
  const count = file.blocks.length + file.moreBlocks
  const where = (line: string | null) => line ?? t("notFound")
  return (
    <li
      className="flex flex-col gap-2 border-t border-default px-4 py-2.5 first:border-t-0"
      onFocus={() => onFocusFile(file.path)}
    >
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
      {real.map(({ block, index }) => {
        const text = texts === undefined ? undefined : textOf(texts, file.path, index)
        return (
          <div
            key={index}
            data-clash-block
            tabIndex={-1}
            className="flex flex-col gap-1 rounded-md outline-none focus-visible:outline-2 focus-visible:outline-focus"
          >
            <p className="text-small text-secondary tabular-nums">
              {t("blockPlace", {
                index: index + 1,
                count,
                placeA: block.a.lines === 0 ? t("noLines") : where(linesOf(block.a)),
                titleA: sides.titleA,
                placeB: block.b.lines === 0 ? t("noLines") : where(linesOf(block.b)),
                titleB: sides.titleB,
              })}
            </p>
            {text === undefined ? null : (
              <BlockParts block={block} text={text} sides={sides} base={base} />
            )}
          </div>
        )
      })}
      {added.map(({ index }) => (
        <AddedBlock
          key={index}
          file={file}
          index={index}
          count={count}
          texts={texts}
          sides={sides}
          base={base}
        />
      ))}
      {file.moreBlocks > 0 ? (
        <p className="text-small text-tertiary">{t("moreBlocks", { count: file.moreBlocks })}</p>
      ) : null}
    </li>
  )
}

/** Whether a refusal says the collision changed while I looked. */
const isChanged = (text: Text) => isTextKey(text) && text.key === "core.radar.changed"

/** Whether the key comes with a modifier the card's single keys never take. */
const modified = (event: KeyboardEvent) => event.metaKey || event.ctrlKey || event.altKey

/** Whether the key was typed in a field. */
const inField = (event: KeyboardEvent) =>
  event.target instanceof HTMLElement &&
  (event.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName))

/** The card of a collision that exists: its sides, its blocks as the conflict, and Tell both. */
const CardBody = ({
  collision,
  session,
  openFile,
  takeFocus,
}: {
  readonly collision: Collision
  readonly session: string
  readonly openFile?: ((open: SideOpen) => void) | undefined
  readonly takeFocus: boolean
}) => {
  const t = useT(RadarWebMessages)
  const f = useFormatters()
  const now = useNow()
  const root = useRef<HTMLDivElement>(null)
  const leadA = useLeadOf(collision.a)
  const leadB = useLeadOf(collision.b)
  const titleA = leadA?.title ?? t("unknownSession")
  const titleB = leadB?.title ?? t("unknownSession")
  const sides: Sides = { titleA, titleB }
  const titleOf = (side: "a" | "b") => (side === "a" ? titleA : titleB)
  const mine: "a" | "b" = collision.b.sessions.includes(session) ? "b" : "a"
  const own = mine === "a" ? collision.a : collision.b
  const other = mine === "a" ? collision.b : collision.a
  const counts = countsOf(collision)
  const first = collision.files.find(raises) ?? collision.files[0]
  const branchOf = (side: ClashSide) => side.branch ?? t("detached")

  const key = blocksKeyOf(collision.id, collision.seen)
  const read = useAtomValue(blocksAtom(key))
  const again = useAtomRefresh(blocksAtom(key))
  const texts: Texts = AsyncResult.isSuccess(read) ? read.value.blocks : undefined
  const seen = AsyncResult.isSuccess(read) ? read.value.seen : null

  const [keeps, setKeeps] = useState<"a" | "b">(() =>
    collision.told !== null
      ? collision.told.keeps
      : proposedKeeper(leadA?.createdAt, leadB?.createdAt),
  )
  const [chosen, setChosen] = useState(collision.told !== null)
  // Until I choose, the keeper proposed follows the sessions as they are read.
  useEffect(() => {
    if (!chosen) setKeeps(proposedKeeper(leadA?.createdAt, leadB?.createdAt))
  }, [chosen, leadA?.createdAt, leadB?.createdAt])
  const choose = (side: "a" | "b") => {
    setChosen(true)
    setKeeps(side)
  }
  const gives = otherSide(keeps)
  const outsideA = useAtomValue(sideOutsideAtom(sideKeyOf(collision.a.sessions)))
  const outsideB = useAtomValue(sideOutsideAtom(sideKeyOf(collision.b.sessions)))

  const tell = useAtomSet(tellCollisionAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [changed, setChanged] = useState<Text | null>(null)
  const [missed, setMissed] = useState<TellResult["failed"]>([])

  const titleOfSession = (id: string) =>
    id === collision.a.sessions[0] ? titleA : id === collision.b.sessions[0] ? titleB : id

  const tellBoth = async () => {
    if (seen === null || pending) return
    setPending(true)
    const exit = await tell({ payload: { id: collision.id, keeps, seen } })
    setPending(false)
    if (Exit.isFailure(exit)) {
      const why = causeTextOf(exit.cause)
      if (isChanged(why)) setChanged(why)
      else toast({ tone: "danger", title: <TextView text={why} /> })
      return
    }
    setChanged(null)
    const { told, failed } = exit.value
    setMissed(failed)
    if (failed.length === 0) {
      toast({
        tone: "info",
        title: t("toldBoth", { a: titleOf(gives), b: titleOf(keeps) }),
      })
      return
    }
    toast({
      tone: "warning",
      title: (
        <>
          {told.map((id) => `${t("toldOne", { title: titleOfSession(id) })} `)}
          {failed.map((one) => (
            <span key={one.session}>
              {t("notTold", { title: titleOfSession(one.session) })} <TextView
                text={one.reason}
              />{" "}
            </span>
          ))}
        </>
      ),
    })
  }

  const [focusedFile, setFocusedFile] = useState<string | null>(null)
  const workspaces = useAtomValue(workspacesAtom)
  const workspace = AsyncResult.isSuccess(workspaces)
    ? workspaces.value.find((one) => one.id === collision.workspace)
    : undefined
  const updatePolicy = useAtomSet(updateRadarPolicyAtom, { mode: "promiseExit" })
  const toIgnore = fileToIgnore(collision, focusedFile)

  /** Adds the file to the workspace's ignored paths; the toast takes it back. */
  const ignoreFile = async () => {
    if (workspace === undefined || toIgnore === null) return
    const before = workspace.radar
    const path = toIgnore
    const exit = await updatePolicy({
      payload: {
        id: workspace.id,
        radar: {
          watch: before.watch,
          ignore: ignoreWith(before.ignore, exactIgnorePattern(path)),
        },
      },
    })
    if (Exit.isFailure(exit)) {
      toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
      return
    }
    toast({
      tone: "info",
      title: t("ignoring", { path: visible(path), workspace: workspace.name }),
      action: {
        label: t("undo"),
        onClick: () => void updatePolicy({ payload: { id: workspace.id, radar: before } }),
      },
    })
  }

  const open = () => {
    const line = first === undefined ? null : firstLineOf(first, mine)
    if (openFile !== undefined && first !== undefined) {
      openFile({ path: absoluteIn(own.folder, first.path), ...(line === null ? {} : { line }) })
      return
    }
    navigate(`/sessions/${encodeURIComponent(session)}/changes`)
  }
  const lead = other.sessions[0]
  const openOther = () => {
    if (lead !== undefined) navigate(`/sessions/${encodeURIComponent(lead)}/changes`)
  }

  /** Moves the focus to the next block (`J`) or the one before (`K`). */
  const moveBlock = (step: 1 | -1) => {
    const blocks = [...(root.current?.querySelectorAll<HTMLElement>("[data-clash-block]") ?? [])]
    const current = blocks.findIndex((block) => block.contains(document.activeElement))
    const next = blockAfter(current === -1 ? null : current, step, blocks.length)
    if (next !== null) blocks[next]?.focus()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (inField(event)) return
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void tellBoth()
      return
    }
    if (modified(event)) return
    const handled = (() => {
      switch (event.key.toLowerCase()) {
        case "s":
          choose(otherSide(keeps))
          return true
        case "o":
          if (event.shiftKey) openOther()
          else open()
          return true
        case "i":
          void ignoreFile()
          return true
        case "j":
          moveBlock(1)
          return true
        case "k":
          moveBlock(-1)
          return true
        default:
          return false
      }
    })()
    if (handled) event.preventDefault()
  }

  // The card takes the focus itself once open, never a button.
  useEffect(() => {
    if (!takeFocus) return
    const frame = requestAnimationFrame(() => root.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [takeFocus])

  // A side's code stays home when one of its sessions read content from outside.
  const outside = keeps === "a" ? outsideA : outsideB

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the card's keys, read where its focus is.
    <div ref={root} tabIndex={-1} className="flex flex-col outline-none" onKeyDown={onKeyDown}>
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
      {changed === null ? null : (
        <p role="status" className="border-b border-default px-4 py-2 text-small text-primary">
          <TextView text={changed} />
        </p>
      )}
      {AsyncResult.isFailure(read) ? (
        <ErrorState size="section" title={t("blocksFailed")} onRetry={again} />
      ) : (
        <ul className="flex max-h-[55vh] flex-col overflow-y-auto">
          {texts === undefined ? (
            <li className="px-4 pt-2.5">
              <span className="sr-only">{t("blocksLoading")}</span>
              <SkeletonText lines={3} />
            </li>
          ) : null}
          {collision.files.map((file) => (
            <FileRows
              key={file.path}
              file={file}
              texts={texts}
              sides={sides}
              base={collision.base}
              onFocusFile={setFocusedFile}
            />
          ))}
          {collision.moreFiles > 0 ? (
            <li className="border-t border-default px-4 py-2 text-small text-tertiary">
              {t("moreFiles", { count: collision.moreFiles })}
            </li>
          ) : null}
        </ul>
      )}
      <footer className="flex flex-col gap-2 border-t border-default px-4 py-3">
        {collision.told === null ? null : (
          <p className="text-small text-secondary">
            {t("told", { at: collision.told.at, title: titleOf(collision.told.keeps) })}
          </p>
        )}
        {missed.length === 0 ? null : (
          <p role="status" className="text-small text-primary">
            {missed.map((one) => (
              <span key={one.session}>
                {t("notTold", { title: titleOfSession(one.session) })}{" "}
                <TextView text={one.reason} />{" "}
              </span>
            ))}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-small text-secondary">{t("keepsLabel")}</span>
          <SegmentedControl
            size="sm"
            aria-label={t("keepsLabel")}
            value={keeps}
            onChange={choose}
            options={[
              { value: "a", label: titleA, hint: "S" },
              { value: "b", label: titleB, hint: "S" },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            icon={Send}
            pending={pending}
            disabled={seen === null}
            shortcut="Mod+Enter"
            showShortcut
            onClick={() => void tellBoth()}
          >
            {collision.told === null ? t("tellBoth") : t("tellAgain")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={ExternalLink}
            onClick={open}
            title={t("openHint")}
            shortcut="O"
          >
            {t("open")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={EyeOff}
            disabled={workspace === undefined || toIgnore === null}
            title={toIgnore === null ? undefined : t("ignoreHint", { path: visible(toIgnore) })}
            shortcut="I"
            onClick={() => void ignoreFile()}
          >
            {t("ignoreFile")}
          </Button>
          {lead === undefined ? null : (
            <Button
              size="sm"
              variant="ghost"
              href={hrefOf(`/sessions/${encodeURIComponent(lead)}/changes`)}
              shortcut="Shift+O"
            >
              {t("openOther")}
            </Button>
          )}
        </div>
        <p className="text-small text-secondary">
          {t("tellExplain", { giver: titleOf(gives), keeper: titleOf(keeps) })}
        </p>
        {outside ? (
          <p className="text-small text-secondary">
            {t("readOutside", { reader: titleOf(keeps), other: titleOf(gives) })}
          </p>
        ) : null}
        <span className="sr-only">{f.dateTime(collision.checkedAt)}</span>
      </footer>
    </div>
  )
}

/**
 * The card of a collision (`id`), as `session` sees it: the conflict a merge of the two branches
 * would hit, as git would write it (as the last check read it), and Tell both, which says to both
 * sides who keeps the lines. `openFile`: opens a file of the session's folder in a side of its
 * page; without it, `Open` leads to the session's changes. `takeFocus`: the card takes the focus
 * once open. Its keys (`⌘↵`, `S`, `O`, `⇧O`, `J`, `K`) never reach the tile it is drawn from.
 */
export const ClashCard = ({
  id,
  session,
  openFile,
  takeFocus = false,
  onClose,
}: {
  readonly id: string
  /** The session whose side is `own`: the first side's lead when none is given (the desk's). */
  readonly session?: string | undefined
  readonly openFile?: ((open: SideOpen) => void) | undefined
  readonly takeFocus?: boolean | undefined
  /** Closes the card where it is not in a popover: the desk's line. */
  readonly onClose?: (() => void) | undefined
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
          {onClose === undefined ? (
            <PopoverClose asChild>
              <Button size="sm" variant="secondary">
                {t("close")}
              </Button>
            </PopoverClose>
          ) : (
            <Button size="sm" variant="secondary" onClick={onClose}>
              {t("close")}
            </Button>
          )}
        </div>
      ) : (
        <CardBody
          collision={collision}
          session={session ?? collision.a.sessions[0] ?? ""}
          openFile={openFile}
          takeFocus={takeFocus}
        />
      )}
    </div>
  )
}
