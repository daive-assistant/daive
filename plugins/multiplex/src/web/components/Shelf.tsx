import { useT } from "@daive/sdk/i18n/react"
import { Button, Popover } from "@daive/sdk/ui"
import { markWordOf, WorkRow } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { CircleSlash } from "lucide-react"
import { MultiplexMessages } from "../../messages.ts"
import { tileAtom } from "../data/tiles.ts"

const M = MultiplexMessages

/** One tile taken off the wall, as a row, with `Put back`. */
const OffRow = ({
  id,
  onPutBack,
}: {
  readonly id: string
  readonly onPutBack: (id: string) => void
}) => {
  const t = useT(M)
  const tile = useAtomValue(tileAtom(id))
  if (tile === null) return null
  return (
    <WorkRow
      kind={id.startsWith("run:") ? "run" : "session"}
      mark={{
        state: tile.state,
        word: markWordOf({ state: tile.state, word: tile.word }),
        still: true,
      }}
      title={tile.title}
      detail={tile.detail}
      href={tile.href}
      startedAt={tile.startedAt}
      endedAt={tile.endedAt}
      trailing={
        <Button size="sm" variant="secondary" onClick={() => onPutBack(id)}>
          {t("putBack")}
        </Button>
      }
    />
  )
}

/**
 * The line under the wall, 36 px, absent when it is empty: what I took off the wall, each with
 * `Put back`.
 */
export const Shelf = ({
  off,
  onPutBack,
}: {
  /** What I took off the wall that Daive still holds. */
  readonly off: ReadonlyArray<string>
  readonly onPutBack: (id: string) => void
}) => {
  const t = useT(M)
  if (off.length === 0) return null
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-t border-subtle px-2">
      <Popover
        side="top"
        align="start"
        trigger={
          <Button size="sm" variant="ghost" icon={CircleSlash}>
            {`${t("off")} ${off.length}`}
          </Button>
        }
      >
        <div className="flex w-[420px] flex-col">
          {off.map((id) => (
            <OffRow key={id} id={id} onPutBack={onPutBack} />
          ))}
        </div>
      </Popover>
    </div>
  )
}
