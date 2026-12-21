import { useAtomValue } from "@effect/atom-react"
import { ChevronRight, Square } from "lucide-react"
import {
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import type { Text, WorkNode, WorkRoot } from "../contracts/index.ts"
import { TextView, useText } from "../i18n/react.tsx"
import { IconButton, ListSkeleton, toast } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import { navigate } from "./router.tsx"
import { WorkRow } from "./WorkRow.tsx"
import { workChildrenAtom, workNodeAtom, workReadAtom } from "./work.ts"
import {
  childrenIn,
  openAtFirst,
  STOP_ARMED_MS,
  TYPEAHEAD_MS,
  treeOf,
  typeaheadIn,
} from "./workTreeModel.ts"

/** A tree of work: what a run, a session or a workspace started, each under what started it. */
export type WorkTreeProps = {
  /** Its accessible name. */
  readonly label: string
  /** How many levels show at first (the deeper ones folded): 2. */
  readonly open?: number | undefined
  readonly selected?: string | null | undefined
  /** Enter or a click on a row; without it, they open the node's page (`href`). */
  readonly onSelect?: ((id: string) => void) | undefined
  /** Stops a node that can be (`can` holds `stop`): `x` twice, or its Stop twice. A text says why it could not. */
  readonly onStop?: ((node: WorkNode) => Promise<Text | null>) | undefined
  /** A row's own buttons, read when its node changes. */
  readonly actionsOf?: ((node: WorkNode) => ReactNode) | undefined
  /** The nodes that start folded whatever their level: the steps a kind's panel shows already. */
  readonly folded?: ((node: WorkNode) => boolean) | undefined
} & (
  | {
      /** The tree under this root (`WatchWork`), each row reading its own node. */
      readonly root: WorkRoot
      /** Only what is under this node, its children first. */
      readonly under?: string | undefined
    }
  | { readonly nodes: ReadonlyArray<WorkNode> }
)

/** Where the rows read their nodes. */
interface Source {
  readonly useChildren: (parent: string | null) => ReadonlyArray<string>
  readonly useNode: (id: string) => WorkNode | null
}

const atomSource = (root: WorkRoot): Source => ({
  useChildren: (parent) => useAtomValue(workChildrenAtom(root, parent)),
  useNode: (id) => useAtomValue(workNodeAtom(root, id)),
})

/** What the rows share, the same object for the tree's life: each row listens to its own id. */
interface TreeState {
  readonly opened: Map<string, boolean>
  active: string | null
  selected: string | null
  armed: string | null
  readonly listeners: Map<string, Set<() => void>>
  /** The tree's latest props, read when a row is drawn or acted on. */
  latest: {
    readonly open: number
    readonly onSelect: WorkTreeProps["onSelect"]
    readonly onStop: WorkTreeProps["onStop"]
    readonly actionsOf: WorkTreeProps["actionsOf"]
    readonly folded: WorkTreeProps["folded"]
  }
  say: (text: string) => void
}

const notify = (state: TreeState, id: string | null) => {
  if (id === null) {
    for (const set of state.listeners.values()) for (const listener of set) listener()
    return
  }
  for (const listener of state.listeners.get(id) ?? []) listener()
}

const setActive = (state: TreeState, id: string | null) => {
  if (state.active === id) return
  const before = state.active
  state.active = id
  // From none to one, or back: the first row stops or starts being the one Tab reaches.
  if (before === null || id === null) notify(state, null)
  else {
    notify(state, before)
    notify(state, id)
  }
}

const setOpened = (state: TreeState, id: string, open: boolean) => {
  state.opened.set(id, open)
  notify(state, id)
}

const SourceContext = createContext<Source | null>(null)
const StateContext = createContext<TreeState | null>(null)

const useTree = () => {
  const source = useContext(SourceContext)
  const state = useContext(StateContext)
  if (source === null || state === null) throw new Error("A row of work outside its tree.")
  return { source, state }
}

/** A row's own part of the tree's state, as one string: it is drawn again only when that moves. */
const useFlags = (state: TreeState, id: string, first: boolean) => {
  const subscribe = useCallback(
    (listener: () => void) => {
      const set = state.listeners.get(id) ?? new Set()
      set.add(listener)
      state.listeners.set(id, set)
      return () => {
        set.delete(listener)
        if (set.size === 0) state.listeners.delete(id)
      }
    },
    [state, id],
  )
  const snapshot = () => {
    const opened = state.opened.get(id)
    return [
      state.active === id || (first && state.active === null) ? "t" : "-",
      state.selected === id ? "s" : "-",
      state.armed === id ? "a" : "-",
      opened === undefined ? "-" : opened ? "o" : "c",
    ].join("")
  }
  const flags = useSyncExternalStore(subscribe, snapshot, snapshot)
  return {
    tabbable: flags[0] === "t",
    selected: flags[1] === "s",
    armed: flags[2] === "a",
    opened: flags[3] === "-" ? undefined : flags[3] === "o",
  }
}

/** Arms a node's stop, or stops it when armed: the first press says what the second does. */
const useStop = (state: TreeState) => {
  const text = useText()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (node: WorkNode) => {
    const onStop = state.latest.onStop
    if (onStop === undefined || !node.can.includes("stop")) return
    const name = text(node.title)
    clearTimeout(timer.current)
    if (state.armed !== node.id) {
      const before = state.armed
      state.armed = node.id
      if (before !== null) notify(state, before)
      notify(state, node.id)
      state.say(text(SdkWebMessages.text("workTree.stopArmed", { name })))
      timer.current = setTimeout(() => {
        if (state.armed !== node.id) return
        state.armed = null
        notify(state, node.id)
      }, STOP_ARMED_MS)
      return
    }
    state.armed = null
    notify(state, node.id)
    void onStop(node).then((refused) => {
      if (refused === null) {
        state.say(text(SdkWebMessages.text("workTree.stopped", { name })))
        return
      }
      state.say(text(refused))
      toast({ tone: "danger", title: <TextView text={refused} /> })
    })
  }
}

const isControl = (target: EventTarget, row: Element) => {
  const control =
    target instanceof Element ? target.closest("button, a, input, [data-chevron]") : null
  return control !== null && row.contains(control)
}

/** One node, and what it started while open: each row reads its own node and flags. */
const Item = memo(
  ({
    id,
    level,
    first,
  }: {
    readonly id: string
    readonly level: number
    readonly first: boolean
  }) => {
    const { source, state } = useTree()
    const text = useText()
    const node = source.useNode(id)
    const children = source.useChildren(id)
    const flags = useFlags(state, id, first)
    const stop = useStop(state)
    const self = useRef<HTMLDivElement>(null)
    // A row that leaves while Tab reaches it gives that back to the first row.
    useEffect(
      () => () => {
        if (state.active === id) setActive(state, null)
      },
      [state, id],
    )
    if (node === null) return null
    const name = text(node.title)
    const parent = children.length > 0
    const open =
      parent &&
      (flags.opened ??
        (openAtFirst(level, state.latest.open) && state.latest.folded?.(node) !== true))
    const { onSelect, onStop, actionsOf } = state.latest
    const choose = () => {
      if (onSelect !== undefined) onSelect(node.id)
      else if (node.href !== null) navigate(node.href)
    }
    const stoppable = onStop !== undefined && node.can.includes("stop")
    const own = actionsOf?.(node)
    const actions =
      own === undefined && !stoppable ? undefined : (
        <>
          {own}
          {stoppable ? (
            <IconButton
              size="sm"
              variant="ghost"
              icon={Square}
              tabIndex={-1}
              label={text(
                SdkWebMessages.text(flags.armed ? "workTree.stopAgain" : "workTree.stop", {
                  name,
                }),
              )}
              pressed={flags.armed}
              onClick={() => stop(node)}
            />
          ) : null}
        </>
      )
    return (
      <div
        ref={self}
        role="treeitem"
        aria-level={level}
        aria-expanded={parent ? open : undefined}
        aria-selected={onSelect === undefined ? undefined : flags.selected}
        aria-label={name}
        tabIndex={flags.tabbable ? 0 : -1}
        data-work-id={id}
        data-name={name}
        className="outline-none [&:focus-visible>[data-row]]:outline-2 [&:focus-visible>[data-row]]:outline-focus [&[aria-selected=true]>[data-row]]:bg-selected/60"
        onFocus={(event) => {
          if (event.target === event.currentTarget) setActive(state, id)
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return
          if (event.altKey || event.ctrlKey || event.metaKey) return
          if (event.key === "Enter") {
            event.preventDefault()
            event.stopPropagation()
            choose()
          } else if (event.key === "x" && stoppable) {
            event.preventDefault()
            event.stopPropagation()
            stop(node)
          }
        }}
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the row's keys are its tree item's. */}
        <div
          data-row=""
          className="cursor-pointer rounded-md"
          style={{ paddingLeft: `${(level - 1) * 1.25}rem` }}
          onClick={(event: MouseEvent<HTMLDivElement>) => {
            if (isControl(event.target, event.currentTarget)) return
            self.current?.focus()
            choose()
          }}
        >
          <WorkRow
            kind={node.kind}
            mark={{ state: node.state, still: true }}
            title={node.title}
            detail={node.detail}
            why={node.why}
            progress={node.progress}
            startedAt={node.startedAt}
            endedAt={node.endedAt}
            leading={
              parent ? (
                // The arrows open and close a row: this is the mouse's way.
                <span
                  data-chevron=""
                  aria-hidden
                  className="flex size-4 shrink-0 items-center justify-center rounded text-tertiary hover:text-primary"
                  onClick={() => setOpened(state, id, !open)}
                >
                  <ChevronRight
                    className={`size-3.5 motion-safe:transition-transform ${open ? "rotate-90" : ""}`}
                  />
                </span>
              ) : (
                <span aria-hidden className="size-4 shrink-0" />
              )
            }
            actions={actions}
          />
        </div>
        {open ? (
          // biome-ignore lint/a11y/useSemanticElements: a group of tree items, not of fields.
          <div role="group">
            <Branch parent={id} level={level + 1} />
          </div>
        ) : null}
      </div>
    )
  },
)

/** The rows under `parent`, at `level`. */
const Branch = memo(
  ({ parent, level }: { readonly parent: string | null; readonly level: number }) => {
    const { source } = useTree()
    const ids = source.useChildren(parent)
    return ids.map((id, index) => (
      <Item key={id} id={id} level={level} first={level === 1 && index === 0} />
    ))
  },
)

/** The tree's rows, its keys and what it says. */
const Frame = ({
  label,
  top,
  source,
  open,
  selected,
  onSelect,
  onStop,
  actionsOf,
  folded,
}: {
  readonly label: string
  readonly top: string | null
  readonly source: Source
  readonly open: number
  readonly selected: string | null
  readonly onSelect: WorkTreeProps["onSelect"]
  readonly onStop: WorkTreeProps["onStop"]
  readonly actionsOf: WorkTreeProps["actionsOf"]
  readonly folded: WorkTreeProps["folded"]
}) => {
  const text = useText()
  const [said, setSaid] = useState<{ readonly n: number; readonly text: string }>({
    n: 0,
    text: "",
  })
  const [state] = useState<TreeState>(() => ({
    opened: new Map(),
    active: null,
    selected,
    armed: null,
    listeners: new Map(),
    latest: { open, onSelect, onStop, actionsOf, folded },
    say: () => undefined,
  }))
  state.latest = { open, onSelect, onStop, actionsOf, folded }
  state.say = (words) => setSaid((before) => ({ n: before.n + 1, text: words }))
  useEffect(() => {
    if (state.selected === selected) return
    const before = state.selected
    state.selected = selected
    if (before !== null) notify(state, before)
    if (selected !== null) notify(state, selected)
  }, [state, selected])
  const typed = useRef<{ text: string; at: number }>({ text: "", at: 0 })
  const ids = source.useChildren(top)

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const tree = event.currentTarget
    const item = event.target instanceof HTMLElement ? event.target : null
    if (item === null || item.getAttribute("role") !== "treeitem") return
    const items = [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')]
    const index = items.indexOf(item)
    const id = item.dataset.workId ?? ""
    const expanded = item.getAttribute("aria-expanded")
    const go = (next: Element | null | undefined) => {
      if (next instanceof HTMLElement) next.focus()
    }
    switch (event.key) {
      case "ArrowDown":
        go(items[index + 1])
        break
      case "ArrowUp":
        go(items[index - 1])
        break
      case "Home":
        go(items[0])
        break
      case "End":
        go(items.at(-1))
        break
      case "ArrowRight":
        if (expanded === "false") setOpened(state, id, true)
        else if (expanded === "true") go(items[index + 1])
        break
      case "ArrowLeft":
        if (expanded === "true") setOpened(state, id, false)
        else go(item.parentElement?.closest('[role="treeitem"]'))
        break
      case "*":
        for (const sibling of item.parentElement?.children ?? []) {
          if (sibling instanceof HTMLElement && sibling.getAttribute("aria-expanded") === "false") {
            setOpened(state, sibling.dataset.workId ?? "", true)
          }
        }
        break
      default: {
        if (event.key.length !== 1 || event.key === " ") return
        const now = Date.now()
        const before = now - typed.current.at < TYPEAHEAD_MS ? typed.current.text : ""
        typed.current = { text: before + event.key, at: now }
        const found = typeaheadIn(
          items.map((one) => one.dataset.name ?? ""),
          index,
          typed.current.text,
        )
        if (found !== null) go(items[found])
      }
    }
    event.preventDefault()
  }

  return (
    <SourceContext value={source}>
      <StateContext value={state}>
        {ids.length === 0 ? (
          <p className="px-2 py-1.5 text-small text-tertiary">
            {text(SdkWebMessages.text("workTree.empty"))}
          </p>
        ) : (
          <div role="tree" aria-label={label} className="flex flex-col" onKeyDown={onKeyDown}>
            <Branch parent={top} level={1} />
          </div>
        )}
        <div key={said.n} role="status" aria-live="polite" className="sr-only">
          {said.text}
        </div>
      </StateContext>
    </SourceContext>
  )
}

/** The tree under a root of `WatchWork`: loading, failed, or its rows. */
const RootTree = ({
  root,
  under,
  ...rest
}: Omit<Parameters<typeof Frame>[0], "source" | "top"> & {
  readonly root: WorkRoot
  readonly under: string | null
}) => {
  const text = useText()
  const key = JSON.stringify(root)
  // `key` is `root`, by value: a root given anew each render keeps its source.
  const source = useMemo(() => atomSource(JSON.parse(key) as WorkRoot), [key])
  const read = useAtomValue(workReadAtom(root))
  if (read === "reading") return <ListSkeleton rows={2} />
  if (read === "failed") {
    return (
      <p role="alert" className="px-2 py-1.5 text-small text-danger">
        {text(SdkWebMessages.text("workTree.failed"))}
      </p>
    )
  }
  return <Frame {...rest} source={source} top={under} />
}

/** A tree of nodes given whole: the gallery's and the tests'. */
const NodesTree = ({
  nodes,
  ...rest
}: Omit<Parameters<typeof Frame>[0], "source" | "top"> & {
  readonly nodes: ReadonlyArray<WorkNode>
}) => {
  const source = useMemo((): Source => {
    const shape = treeOf(nodes)
    const byId = new Map(nodes.map((node) => [node.id, node] as const))
    return {
      useChildren: (parent) => childrenIn(shape, parent),
      useNode: (id) => byId.get(id) ?? null,
    }
  }, [nodes])
  return <Frame {...rest} source={source} top={null} />
}

/**
 * A tree of work (`tree`, `treeitem`): each node a `WorkRow` under what started it, the levels
 * past `open` folded. `↑` `↓` go from row to row, `→` `←` open, close and go up, `Home` `End`,
 * `*` opens the row's siblings, a letter finds a row; `Enter` opens it; `x` arms its stop and a
 * second `x` within 3 s stops it. Text from outside stays text, cut.
 */
export const WorkTree = (props: WorkTreeProps) => {
  const common = {
    label: props.label,
    open: props.open ?? 2,
    selected: props.selected ?? null,
    onSelect: props.onSelect,
    onStop: props.onStop,
    actionsOf: props.actionsOf,
    folded: props.folded,
  }
  return "root" in props ? (
    <RootTree {...common} root={props.root} under={props.under ?? null} />
  ) : (
    <NodesTree {...common} nodes={props.nodes} />
  )
}
