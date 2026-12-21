import {
  Ellipsis,
  MessageCircleQuestionMark,
  Pause,
  Play,
  RotateCcw,
  Square,
  Trash2,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import {
  literal,
  RunMessages,
  type RunSummary,
  type Text,
  type WorkNode,
  WorkState,
} from "../../src/contracts/index.ts"
import { Markdown } from "../../src/ui/content/index.ts"
import {
  Button,
  EmptyState,
  IconButton,
  List,
  Menu,
  movedTo,
  Row,
  Section,
  SegmentedControl,
  Switch,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { RunTileView } from "../../src/web/RunTileView.tsx"
import { StateMark } from "../../src/web/StateMark.tsx"
import { WorkRow } from "../../src/web/WorkRow.tsx"
import { WorkTree } from "../../src/web/WorkTree.tsx"
import { runMarkOf, sessionMarkOf } from "../../src/web/workLook.ts"
import { MoreGalleryMessages } from "./messages.ts"
import {
  LEAVES_AFTER_MS,
  MOVE_ANSWER_MS,
  type Quantity,
  type Queued,
  quantityOf,
  queueOf,
  startOf,
  WORK_NOW,
  WRITING_ANSWER,
  WRITING_EVERY_MS,
  WRITING_STEP,
  workRowsOf,
  workTreeOf,
} from "./pieces.samples.ts"

/**
 * The pieces the app and the plugins share, at two widths, their lists empty, with one of each, or
 * with 200.
 */
export const PiecesSection = () => {
  const t = useT(MoreGalleryMessages)
  const [width, setWidth] = useState<"360" | "900">("900")
  const [quantity, setQuantity] = useState<Quantity>("1")
  return (
    <Section
      title={t("piecesTitle")}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            aria-label={t("piecesWidth")}
            size="sm"
            value={width}
            onChange={setWidth}
            options={[
              { value: "360", label: t("piecesNarrow") },
              { value: "900", label: t("piecesWide") },
            ]}
          />
          <SegmentedControl
            aria-label={t("piecesQuantity")}
            size="sm"
            value={quantity}
            onChange={setQuantity}
            options={[
              { value: "0", label: t("piecesNone") },
              { value: "1", label: t("piecesOneOfEach") },
              { value: "200", label: t("piecesMany") },
            ]}
          />
        </div>
      }
    >
      <div className="flex max-w-full flex-col gap-4" style={{ width: Number(width) }}>
        <Writing />
        <States />
        <Rows quantity={quantity} />
        {/* A new tree and a new queue per quantity: each keeps what I did to it. */}
        <Tree key={`tree-${quantity}`} quantity={quantity} />
        <Tiles quantity={quantity} />
        <Sortable key={`queue-${quantity}`} quantity={quantity} />
      </div>
    </Section>
  )
}

/**
 * An answer that writes itself: a finished paragraph can be selected and copied, and a closed
 * code block run, while the rest is written.
 */
const Writing = () => {
  const t = useT(MoreGalleryMessages)
  const [length, setLength] = useState(0)
  const [paused, setPaused] = useState(false)
  const writing = length < WRITING_ANSWER.length
  useEffect(() => {
    if (paused || !writing) return
    const timer = setInterval(
      () => setLength((at) => Math.min(WRITING_ANSWER.length, at + WRITING_STEP)),
      WRITING_EVERY_MS,
    )
    return () => clearInterval(timer)
  }, [paused, writing])
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-caption text-tertiary">{t("piecesWriting")}</span>
        <Button
          size="sm"
          variant="ghost"
          icon={paused ? Play : Pause}
          disabled={!writing}
          onClick={() => setPaused((value) => !value)}
        >
          {paused ? t("piecesResume") : t("piecesPause")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={RotateCcw}
          onClick={() => {
            setLength(0)
            setPaused(false)
          }}
        >
          {t("piecesReplay")}
        </Button>
      </div>
      {/* A new instance per replay: one that wrote stays cut in blocks. */}
      <Markdown
        key={length === 0 ? "start" : "written"}
        source={WRITING_ANSWER.slice(0, length)}
        streaming={writing}
        codeAction={runAction}
      />
    </div>
  )
}

/** What a finished code block lets me do here: nothing, shown. */
const runAction = () => <RunButton />

const RunButton = () => {
  const t = useT(MoreGalleryMessages)
  return (
    <Button size="sm" variant="ghost" icon={Play}>
      {t("piecesRun")}
    </Button>
  )
}

/** The seven states, then the same with a word or an icon of their own, still, and alone. */
const States = () => {
  const t = useT(MoreGalleryMessages)
  return (
    <div className="flex flex-col gap-2">
      <span className="text-caption text-tertiary">{t("piecesStates")}</span>
      <div className="flex flex-wrap items-center gap-4">
        {WorkState.literals.map((state) => (
          <StateMark key={state} state={state} />
        ))}
      </div>
      <span className="text-caption text-tertiary">{t("piecesOwnWord")}</span>
      <div className="flex flex-wrap items-center gap-4">
        <StateMark {...runMarkOf({ status: "preparing" })} />
        <StateMark {...runMarkOf({ status: "running", abandoning: true })} />
        <StateMark {...sessionMarkOf("new", null)} />
        <StateMark {...sessionMarkOf("parked", null)} />
        <StateMark {...sessionMarkOf("paused", null)} />
        <StateMark {...sessionMarkOf("waiting", { kind: "question", subject: "" })} />
        <StateMark
          state="needsMe"
          word={RunMessages.text("status.waiting")}
          icon={MessageCircleQuestionMark}
        />
        <StateMark {...runMarkOf({ status: "cancelled" })} />
      </div>
      <span className="text-caption text-tertiary">{t("piecesStill")}</span>
      <div className="flex flex-wrap items-center gap-4">
        <StateMark state="working" still />
        <StateMark state="working" still iconOnly />
      </div>
      <span className="text-caption text-tertiary">{t("piecesIconOnly")}</span>
      <div className="flex flex-wrap items-center gap-3">
        {WorkState.literals.map((state) => (
          <StateMark key={state} state={state} iconOnly />
        ))}
        {WorkState.literals.map((state) => (
          <StateMark key={`sm-${state}`} state={state} iconOnly size="sm" />
        ))}
      </div>
    </div>
  )
}

/** A row of each kind and state, a link or not, with what it may carry. */
const Rows = ({ quantity }: { readonly quantity: Quantity }) => {
  const t = useT(MoreGalleryMessages)
  const rows = workRowsOf(quantity)
  return (
    <div className="flex flex-col gap-2">
      <span className="text-caption text-tertiary">{t("piecesRows")}</span>
      {rows.length === 0 ? (
        <EmptyState size="inline" title={t("piecesNoWork")} />
      ) : (
        <div className="flex flex-col rounded-lg border border-default bg-raised p-1">
          {rows.map((row, index) => (
            <WorkRow
              // A row has no id: the list keys it by its place, the samples repeated at 200.
              key={`${row.kind}-${index}`}
              kind={row.kind}
              mark={{ state: row.state }}
              title={literal(row.title)}
              detail={"detail" in row ? literal(row.detail) : null}
              why={"why" in row ? literal(row.why) : null}
              progress={"progress" in row ? row.progress : null}
              startedAt={"startedAt" in row ? row.startedAt : null}
              endedAt={"endedAt" in row ? row.endedAt : null}
              href={index % 2 === 0 ? "#pieces" : null}
              actions={
                row.state === "working" || row.state === "needsMe" ? (
                  <IconButton size="sm" variant="ghost" icon={Square} label={t("piecesStop")} />
                ) : undefined
              }
            />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * A queue to put in order, against a server of its own that answers after a moment: a selection
 * moves together, the next move can be refused, a row can leave while it is lifted, and the grips
 * go inactive when nothing is connected.
 */
const Sortable = ({ quantity }: { readonly quantity: Quantity }) => {
  const t = useT(MoreGalleryMessages)
  const [queue, setQueue] = useState<ReadonlyArray<Queued>>(() => queueOf(quantity))
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [refuse, setRefuse] = useState(false)
  const [offline, setOffline] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const refuseNext = useRef(refuse)
  refuseNext.current = refuse
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => {
      setQueue((before) => before.filter((item) => item.id !== "pipeline"))
      setLeaving(false)
    }, LEAVES_AFTER_MS)
    return () => clearTimeout(timer)
  }, [leaving])
  return (
    <div className="flex flex-col gap-2">
      <span className="text-caption text-tertiary">{t("piecesSortable")}</span>
      <div className="flex flex-wrap items-center gap-4">
        <Switch checked={refuse} onChange={setRefuse} label={t("piecesRefuseNext")} />
        <Switch checked={offline} onChange={setOffline} label={t("piecesOffline")} />
        <Button
          size="sm"
          variant="ghost"
          disabled={leaving || !queue.some((item) => item.id === "pipeline")}
          onClick={() => setLeaving(true)}
        >
          {t("piecesLeaves")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={RotateCcw}
          onClick={() => {
            setQueue(queueOf(quantity))
            setSelected(new Set())
          }}
        >
          {t("piecesResetQueue")}
        </Button>
      </div>
      <span className="text-small font-medium text-secondary">{t("piecesQueue")}</span>
      {queue.length === 0 ? <EmptyState size="inline" title={t("piecesNoQueue")} /> : null}
      <List
        aria-label={t("piecesQueue")}
        items={queue}
        getKey={(item) => item.id}
        selection={{ selected, onChange: setSelected }}
        selectLabel={(item) => t("piecesSelect", { name: item.title })}
        sortable={{
          nameOf: (item) => item.title,
          announce: (id, order) => t("piecesStartsAround", { time: startOf(order.indexOf(id)) }),
          ...(offline ? { disabled: t("piecesNotConnected") } : {}),
          onMove: (ids, to) =>
            new Promise((resolve) => {
              setTimeout(() => {
                if (refuseNext.current) {
                  setRefuse(false)
                  resolve(literal(t("piecesRefused")))
                  return
                }
                setQueue((before) => {
                  const order = movedTo(
                    before.map((item) => item.id),
                    ids,
                    to.index,
                  )
                  return order.flatMap((id) => before.filter((item) => item.id === id))
                })
                resolve(null)
              }, MOVE_ANSWER_MS)
            }),
        }}
        renderRow={(item, { sort }) => {
          const position = queue.findIndex((queued) => queued.id === item.id)
          return (
            <div className="flex min-w-0 items-center pl-2">
              {sort?.handle}
              <Row
                className="min-w-0 flex-1"
                leading={<StateMark state="held" iconOnly />}
                title={item.title}
                trailing={t("piecesStartsShort", { time: startOf(position) })}
                controls={
                  <Menu
                    trigger={
                      <IconButton
                        icon={Ellipsis}
                        label={t("piecesRowActions")}
                        size="sm"
                        data-actions=""
                      />
                    }
                    items={[
                      ...(sort?.menu ?? []),
                      { key: "start", label: t("piecesStartNow"), icon: Play },
                      { key: "remove", label: t("piecesRemove"), icon: Trash2, tone: "danger" },
                    ]}
                  />
                }
              />
            </div>
          )
        }}
      />
    </div>
  )
}

/** The nodes of the sample tree, as `WatchWork` would send them, at a fixed hour. */
const treeNodes = (quantity: Quantity = "1"): ReadonlyArray<WorkNode> =>
  workTreeOf(quantity).map((sample, index, all) => {
    const alive = sample.state === "working" || sample.state === "needsMe"
    return {
      id: sample.id,
      parent: sample.parent,
      kind: sample.kind,
      title: literal(sample.title),
      detail: null,
      state: sample.state,
      why: "why" in sample ? literal(sample.why) : null,
      startedAt: WORK_NOW - (all.length - index) * 60_000,
      endedAt: alive || sample.state === "held" ? null : WORK_NOW,
      progress: null,
      usage: null,
      href: null,
      can: alive ? ["stop"] : [],
    }
  })

/**
 * A tree of work on three levels, the deeper one folded: a working row stops with `x` twice
 * (or its Stop twice), the next stop is refused.
 */
const Tree = ({ quantity }: { readonly quantity: Quantity }) => {
  const t = useT(MoreGalleryMessages)
  const [nodes, setNodes] = useState(() => treeNodes(quantity))
  const [selected, setSelected] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-2">
      <span className="text-caption text-tertiary">{t("piecesTree")}</span>
      <div className="rounded-lg border border-default bg-raised p-1">
        <WorkTree
          label={t("piecesTreeLabel")}
          nodes={nodes}
          selected={selected}
          onSelect={setSelected}
          onStop={async (node): Promise<Text | null> => {
            if (node.state === "needsMe") return literal(t("piecesStopRefused"))
            setNodes((before) =>
              before.map((one) =>
                one.id === node.id ? { ...one, state: "stopped", endedAt: WORK_NOW, can: [] } : one,
              ),
            )
            return null
          }}
        />
      </div>
      <Button
        size="sm"
        variant="ghost"
        icon={RotateCcw}
        onClick={() => setNodes(treeNodes(quantity))}
      >
        {t("piecesReplay")}
      </Button>
    </div>
  )
}

/** A run as `WatchRun` would send it, at a fixed hour. */
const runSample = (more: Partial<RunSummary>): RunSummary => ({
  id: "release",
  subject: { kind: "agent", name: "release" },
  digest: "d",
  label: literal("Release the web"),
  targets: {},
  placement: { workspace: "web", checkout: { _tag: "Main" }, path: "/srv/web" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  sessions: [],
  status: "running",
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: null,
  produced: [],
  error: null,
  exit: null,
  limit: null,
  usage: null,
  hold: null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  tell: null,
  checked: null,
  now: null,
  createdAt: WORK_NOW - 300_000,
  startedAt: WORK_NOW - 300_000,
  endedAt: null,
  updatedAt: WORK_NOW,
  ...more,
})

/** A tile of each state, at the gallery's quantity. */
const TILES: ReadonlyArray<{ readonly key: string; readonly run: RunSummary | null | undefined }> =
  [
    { key: "read", run: undefined },
    { key: "unknown", run: null },
    { key: "working", run: runSample({}) },
    { key: "asking", run: runSample({ status: "waiting", waitingForMe: true }) },
    { key: "done", run: runSample({ status: "succeeded", endedAt: WORK_NOW }) },
    { key: "failed", run: runSample({ status: "failed", endedAt: WORK_NOW }) },
  ]

/** A run in a tile, in each of its states; the last one too short for its tree. */
const Tiles = ({ quantity }: { readonly quantity: Quantity }) => {
  const t = useT(MoreGalleryMessages)
  const tree = <WorkTree label={t("piecesTreeLabel")} nodes={treeNodes()} />
  const request = (
    <div className="flex items-center gap-2">
      <span className="text-small text-primary">{t("piecesTileRequest")}</span>
      <Button size="sm" variant="primary">
        {t("piecesApprove")}
      </Button>
    </div>
  )
  const progress = literal(t("piecesProgress"))
  const tiles = quantityOf(TILES, quantity, (tile, n) => ({ ...tile, key: `${tile.key}-${n}` }))
  if (tiles.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <span className="text-caption text-tertiary">{t("piecesTiles")}</span>
        <EmptyState size="inline" title={t("piecesNoRuns")} />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <span className="text-caption text-tertiary">{t("piecesTiles")}</span>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3">
        {tiles.map(({ key, run }) => (
          <RunTileView
            key={key}
            run={run}
            request={request}
            tree={tree}
            progress={progress}
            actions={
              <IconButton size="sm" variant="ghost" icon={Ellipsis} label={t("piecesRowActions")} />
            }
          />
        ))}
        <div className="h-60">
          <RunTileView
            run={runSample({})}
            request={request}
            tree={tree}
            progress={progress}
            fills
          />
        </div>
      </div>
    </div>
  )
}
