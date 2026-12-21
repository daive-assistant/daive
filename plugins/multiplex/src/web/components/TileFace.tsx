import type { Session, WorkNode } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { markWordOf, SessionClash, SessionGlimpse, SessionRequest, StateMark } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { BookOpen } from "lucide-react"
import { type ReactNode, useEffect, useRef } from "react"
import { MultiplexMessages } from "../../messages.ts"
import { quietOfAtom } from "../data/quiet.ts"
import type { Asking } from "../model/asks.ts"
import type { WallTile } from "../model/sessionTiles.ts"
import type { QuietControl } from "./useQuiet.tsx"

/** The most lines of what a session did a tile shows: from 200 px high. */
const GLIMPSE_ROWS = 8

/**
 * Which of the glimpse's lines show, by the tile's height (`@container`), never by a state: the
 * last one from 88 px, the last three from 120 px, all eight from 200 px.
 */
const GLIMPSE_DENSITY = [
  "[&_li]:hidden",
  "[&_li:last-child]:flex",
  "[@container(min-height:120px)]:[&_li:nth-last-child(-n+3)]:flex",
  "[@container(min-height:200px)]:[&_li:nth-last-child(-n+8)]:flex",
].join(" ")

/**
 * What a session did, followed for `quiet`: mounted, it tells the wall's quiet timer; each change
 * of its lines is something new.
 */
const Glimpse = ({
  id,
  session,
  follow,
  quiet,
}: {
  readonly id: string
  readonly session: Session
  /** It works: its silence is told. */
  readonly follow: boolean
  readonly quiet: QuietControl
}) => {
  const box = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const element = box.current
    if (!follow || element === null) return
    quiet.moved(id, Date.now())
    if (typeof MutationObserver === "undefined") return () => quiet.forget(id)
    const observer = new MutationObserver(() => quiet.moved(id, Date.now()))
    observer.observe(element, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      quiet.forget(id)
    }
  }, [id, follow, quiet])
  return (
    <div
      ref={box}
      className={`flex min-h-0 flex-col justify-end overflow-hidden ${GLIMPSE_DENSITY}`}
    >
      <SessionGlimpse session={session} rows={GLIMPSE_ROWS} />
    </div>
  )
}

/** The request a tile last showed: kept once answered, so that its card says what became of it. */
interface Shown {
  readonly session: Session
  readonly request: string
}

/**
 * What a tile asks me, from 88 px high: the core's compact card (`Host.SessionRequest`), with
 * `Allow` and `Deny` when a yes shows all it allows, else `Read and answer`, which opens the tile.
 * Once answered, the card stays mounted to say `Allowed` or `Answered elsewhere`, then nothing.
 * While the connection is lost, its buttons are disabled and say why.
 */
const Request = ({
  asking,
  frozen,
  onRead,
}: {
  readonly asking: Asking | null
  readonly frozen: boolean
  readonly onRead: () => void
}) => {
  const t = useT(MultiplexMessages)
  const last = useRef<Shown | null>(null)
  if (asking !== null) last.current = { session: asking.session, request: asking.request.id }
  const shown = last.current
  if (shown === null) return null
  return (
    <fieldset
      disabled={frozen}
      title={frozen ? t("reconnecting") : undefined}
      className="hidden min-w-0 shrink-0 pt-1 [@container(min-height:88px)]:block"
    >
      <SessionRequest
        session={asking?.session ?? shown.session}
        request={shown.request}
        size="compact"
        onRead={onRead}
      />
    </fieldset>
  )
}

/**
 * A tile at rest, the summary and the live one in one component: the density is the tile's height
 * (`@container`), never a state. Under 88 px: its title and where it works, and nothing is read;
 * from 88 px, what it did last (`Host.SessionGlimpse`, mounted only then: `glimpse`); from 120 px,
 * the last three, why it waits, and a clash with another worktree; from 200 px, up to eight. At
 * work and with nothing new for two minutes, it says `quiet 3m`. Text from outside goes through
 * `plainLine`. A tile that holds others shows a mark per child and the child that speaks for it
 * (its face): its state and its name. What it asks me takes the place of what it did, from
 * 88 px: answered there without opening it when a yes shows all it allows; a run that waits for
 * me without a session's request (its `Confirm`) always says `Read and answer`.
 */
export const TileFace = ({
  tile,
  session,
  face,
  marks,
  glimpse,
  quiet,
  asking,
  runAsks,
  frozen,
  onRead,
}: {
  readonly tile: WallTile
  /** The session it speaks with: its own, or its run's. */
  readonly session: Session | null
  /** The child that speaks for it, `null` for none. */
  readonly face: WorkNode | null
  /** Its children's marks, `null` for none. */
  readonly marks: ReactNode
  /** The tile is 88 px high or more: what its session did is read and shown. */
  readonly glimpse: boolean
  readonly quiet: QuietControl
  /** What its session, or its face's, asks me; `null` for nothing. */
  readonly asking: Asking | null
  /** A run that waits for me on something no session asks (its `Confirm`): only read and answered open. */
  readonly runAsks: boolean
  /** The connection is lost: nothing is answered from here. */
  readonly frozen: boolean
  /** `Read and answer`: the tile opens where the request can be read. */
  readonly onRead: () => void
}) => {
  const t = useT(MultiplexMessages)
  const text = useText()
  const f = useFormatters()
  const working = tile.state === "working"
  const quietFor = useAtomValue(quietOfAtom(tile.id))
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden px-3 pb-2">
      <p className="truncate text-small font-medium text-primary">{text(tile.title)}</p>
      {tile.detail === null ? null : (
        <p className="truncate text-caption text-tertiary">{text(tile.detail)}</p>
      )}
      {marks}
      {face === null ? null : (
        <p className="flex min-w-0 items-center gap-1.5 text-caption text-secondary">
          <StateMark
            state={face.state}
            word={markWordOf({ state: face.state })}
            iconOnly
            still
            size="sm"
          />
          <span className="truncate">{text(face.title)}</span>
          {face.why === null ? null : (
            <span className="hidden truncate text-tertiary [@container(min-height:120px)]:inline">
              {text(face.why)}
            </span>
          )}
        </p>
      )}
      {tile.why === null ? null : (
        <p className="hidden text-caption text-secondary [@container(min-height:120px)]:block">
          {text(tile.why)}
        </p>
      )}
      <Request asking={asking} frozen={frozen} onRead={onRead} />
      {runAsks && asking === null ? (
        <div className="hidden shrink-0 pt-1 [@container(min-height:88px)]:block">
          <Button size="sm" variant="secondary" icon={BookOpen} onClick={onRead}>
            {t("readAndAnswer")}
          </Button>
        </div>
      ) : null}
      {glimpse && session !== null && asking === null ? (
        <Glimpse id={tile.id} session={session} follow={working} quiet={quiet} />
      ) : null}
      {working && glimpse && quietFor !== null ? (
        <p className="shrink-0 text-caption text-tertiary">
          {t("quiet", { for: f.duration(quietFor) })}
        </p>
      ) : null}
      {session === null ? null : (
        <div className="hidden pt-1 [@container(min-height:120px)]:block">
          <SessionClash session={session.id} compact />
        </div>
      )}
    </div>
  )
}
