import { type SpaceSummary, spaceRoute } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { CountBadge, IconButton, Tooltip } from "@daive/sdk/ui"
import {
  hrefOf,
  matchPath,
  navigate,
  routeOf,
  type ShortcutSpec,
  StateMark,
  useHost,
  usePath,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Plus } from "lucide-react"
import { useEffect, useRef } from "react"
import {
  openSpacesAtom,
  peekedAtom,
  spaceFormAtom,
  waitingBySpaceAtom,
  waitingInAtom,
} from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"

/** Held longer than this, a space's key only looks at it. */
const HOLD_MS = 260

/** How many spaces have a key of their own. */
const KEYED = 9

/** The space of the route shown, `null` on the list of them all. */
export const useCurrentSpace = (): string | null =>
  matchPath("/focus/:space", routeOf(usePath()))?.space ?? null

const Tab = ({
  summary,
  index,
  current,
}: {
  readonly summary: SpaceSummary
  readonly index: number
  readonly current: boolean
}) => {
  const t = useT(SpacesWebMessages)
  const { space, runs } = summary
  const waiting = useAtomValue(waitingInAtom(space.id)).length
  const link = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (current) link.current?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [current])
  return (
    <li className="shrink-0">
      <Tooltip
        side="bottom"
        content={space.name}
        shortcut={index < KEYED ? `Alt+${index + 1}` : undefined}
      >
        <a
          ref={link}
          href={hrefOf(spaceRoute(space.id))}
          aria-current={current ? "page" : undefined}
          aria-label={
            waiting > 0
              ? t("tab.waiting", { name: space.name, count: waiting })
              : runs.length > 0
                ? t("tab.working", { name: space.name, count: runs.length })
                : space.name
          }
          data-testid="space-tab"
          className={`flex h-8 max-w-56 items-center gap-2 rounded-lg px-2.5 text-body transition-colors duration-fast focus-visible:outline-2 focus-visible:outline-focus ${
            current
              ? "bg-surface font-medium text-primary shadow-xs ring-1 ring-default"
              : "text-secondary hover:bg-hover hover:text-primary"
          }`}
        >
          {waiting > 0 ? (
            <CountBadge count={waiting} tone="waiting" label="" />
          ) : runs.length > 0 ? (
            <StateMark state="working" iconOnly size="sm" />
          ) : null}
          <span className="truncate">{space.name}</span>
        </a>
      </Tooltip>
    </li>
  )
}

/**
 * The keys of the spaces: `⌥` and a digit goes to one, from a field too; held, it only looks at it
 * (`SpacePeek`) and lets me go back to what I was typing.
 */
const useSpaceKeys = (spaces: ReadonlyArray<SpaceSummary>) => {
  const { registerShortcut } = useHost()
  const setPeeked = useAtomSet(peekedAtom)
  const ids = spaces.slice(0, KEYED).map(({ space }) => space.id)
  const key = ids.join("\n")
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const removers = (key === "" ? [] : key.split("\n")).map((id, index) => {
      const spec: ShortcutSpec = {
        id: `focus.space.${index + 1}`,
        keys: [`alt+digit${index + 1}`],
        // The page's own: in Focus these keys are the spaces', whatever a plugin does with them.
        scope: "target",
        group: SpacesWebMessages.text("keys"),
        label: SpacesWebMessages.text("keys.space", { n: index + 1 }),
        hold: true,
        run: () => {
          clearTimeout(timer)
          timer = setTimeout(() => setPeeked(id), HOLD_MS)
        },
        onRelease: ({ heldMs, lost }) => {
          clearTimeout(timer)
          setPeeked(null)
          if (!lost && heldMs < HOLD_MS) navigate(spaceRoute(id))
        },
      }
      return registerShortcut(spec)
    })
    return () => {
      clearTimeout(timer)
      setPeeked(null)
      for (const remove of removers) remove()
    }
  }, [key, registerShortcut, setPeeked])
}

/** The spaces as tabs, each with what waits for me in it or whether something works there. */
export const SpaceTabs = () => {
  const t = useT(SpacesWebMessages)
  const spaces = useAtomValue(openSpacesAtom)
  // Read by every tab: kept while the bar shows.
  useAtomValue(waitingBySpaceAtom)
  const current = useCurrentSpace()
  const openForm = useAtomSet(spaceFormAtom)
  useSpaceKeys(spaces)
  return (
    <div className="flex min-w-0 items-center gap-1">
      <nav aria-label={t("spaces")} className="min-w-0 overflow-x-auto [scrollbar-width:none]">
        <ul className="flex items-center gap-1 p-0.5">
          {spaces.map((summary, index) => (
            <Tab
              key={summary.space.id}
              summary={summary}
              index={index}
              current={summary.space.id === current}
            />
          ))}
        </ul>
      </nav>
      <IconButton
        size="sm"
        icon={Plus}
        label={t("newSpace")}
        className="text-tertiary"
        onClick={() => openForm({ id: null })}
      />
    </div>
  )
}
