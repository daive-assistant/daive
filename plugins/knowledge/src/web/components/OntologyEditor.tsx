import { type Issue, issueText, type Text } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  ConfirmDialog,
  EmptyState,
  FormActionBar,
  IssueList,
  Menu,
  PageHeader,
  toast,
} from "@daive/sdk/ui"
import {
  catalogValueAtom,
  causeTextOf,
  DockedPage,
  DraftConflictBanner,
  DraftStatus,
  hrefOf,
  useAutosave,
  useDropUnread,
  useShortcut,
  useTargetKindIcon,
  useUnreadProblem,
} from "@daive/sdk/web"
import { RegistryContext, useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { type Cause, Exit } from "effect"
import { FileDiff, Plus, RotateCcw, Shapes, Spline, TriangleAlert } from "lucide-react"
import { useCallback, useContext, useEffect, useRef, useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import {
  type Home,
  type OntologyState,
  ontologyIssues,
  PLUGIN_ID,
  type Suggestion,
} from "../../shared/index.ts"
import {
  createDraftAtom,
  discardDraftAtom,
  dismissSuggestionAtom,
  editorAtom,
  writeDraftAtom,
} from "../data/knowledge.ts"
import { HOME_ROUTE } from "../model/addresses.ts"
import {
  aboutOf,
  addRelation,
  addType,
  type Draft,
  freeName,
  has,
  isDirty,
  issuesOf,
  nodeOf,
  type Picked,
  saidBy,
  suggestedOf,
  take,
  typeNameOf,
} from "../model/ontology.ts"
import { OntologyDrawing, OntologyList } from "./OntologyDrawing.tsx"
import { OntologyPanel } from "./OntologyPanel.tsx"
import { SaveOntologyDialog } from "./SaveOntologyDialog.tsx"
import { Suggestions } from "./Suggestions.tsx"
import { useAuthorDock } from "./useAuthorDock.ts"

/** Throws the draft away, once I say so: the ontology stays as it was saved. */
export const DiscardDraft = ({
  id,
  open,
  onOpenChange,
  onDone,
}: {
  readonly id: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onDone: () => void
}) => {
  const t = useT(KnowledgeMessages)
  const discard = useAtomSet(discardDraftAtom, { mode: "promiseExit" })
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      tone="danger"
      title={t("ontology.discardConfirm")}
      body={t("ontology.discardBody")}
      confirmLabel={t("ontology.discard")}
      describeError={(cause) => <TextView text={causeTextOf(cause as Cause.Cause<unknown>)} />}
      onConfirm={async () => {
        const exit = await discard({ payload: { id } })
        if (Exit.isFailure(exit)) throw exit.cause
        onDone()
      }}
    />
  )
}

export interface OntologyEditorProps {
  /** The draft it writes, or the one its first change makes. */
  readonly id: string
  /** The draft's file as it is now; `null` before it is made. */
  readonly entry: OntologyState | null
  /** Where the editor starts when I changed nothing: the draft's file, or the ontology. */
  readonly initial: Draft
  readonly home: Home
  /** The digest of the ontology the draft was made from; `null` when there was none. */
  readonly from: string | null
  /** Claude's side shows at once. */
  readonly claude: boolean
  readonly onWritten: (state: OntologyState) => void
}

/**
 * The editor of the ontology: the drawing, what is picked in it, what the agent suggests, and
 * Claude beside. What I change is written in a draft as I go, since Claude reads it there; the
 * ontology itself changes once, when I save it, after a review.
 */
export const OntologyEditor = ({
  id,
  entry,
  initial,
  home,
  from,
  claude,
  onWritten,
}: OntologyEditorProps) => {
  const t = useT(KnowledgeMessages)
  const text = useText()
  const iconOf = useTargetKindIcon()
  const catalog = useAtomValue(catalogValueAtom)
  const create = useAtomSet(createDraftAtom, { mode: "promiseExit" })
  const write = useAtomSet(writeDraftAtom, { mode: "promiseExit" })
  const dismiss = useAtomSet(dismissSuggestionAtom, { mode: "promiseExit" })
  const registry = useContext(RegistryContext)
  const [stored, setStored] = useAtom(editorAtom(id))
  const [picked, setPicked] = useState<Picked | null>(null)
  /** Just added: what it lacks is not said wrong before I left it. */
  const [newest, setNewest] = useState<Picked | null>(null)
  /** How many were added here: each takes the focus on its name, once. */
  const [added, setAdded] = useState(0)
  const [showAll, setShowAll] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const panel = useRef<HTMLDivElement | null>(null)

  // What I changed is kept while I am elsewhere; with nothing of mine, the file is followed.
  const draft: Draft =
    stored !== null && isDirty(stored) ? stored : { ...initial, renames: stored?.renames ?? [] }
  const { document } = draft
  const made = entry !== null
  const dirty = isDirty(draft)
  // The file changed under what I did not save: Claude wrote in it, or another tab did.
  const stale = dirty && made && entry.digest !== draft.base
  const toSave =
    home.ontology.document === null || saidBy(document) !== saidBy(home.ontology.document)

  const places = document.types.map((one) => `${id}:${one.name}`)
  const unread = useUnreadProblem(places)
  const dropUnread = useDropUnread()
  const issues = ontologyIssues(document)
  const shown = showAll
    ? issues
    : issues.filter((issue) => {
        const about = aboutOf(document, issue)
        return about === null || newest === null || nodeOf(about) !== nodeOf(newest)
      })
  const general = shown.filter((issue) => aboutOf(document, issue) === null)

  const [makeFailure, setMakeFailure] = useState<Text | null>(null)
  const makeFailureRef = useRef<Text | null>(null)
  const autosave = useAutosave({
    key: saidBy(document),
    dirty: dirty && !stale,
    // The first change makes the draft at once: Claude has a file to write in.
    ...(made ? {} : { delay: 0 }),
    save: async () => {
      if (made && !dirty) return true
      const writeOver = async (base: string | null): Promise<OntologyState | null> => {
        const exit = await write({ payload: { id, document, base } })
        return Exit.isSuccess(exit) ? exit.value : null
      }
      let now: OntologyState | null
      if (made) now = await writeOver(draft.base)
      else {
        const exit = await create({ payload: { id, document } })
        makeFailureRef.current = Exit.isFailure(exit) ? causeTextOf(exit.cause) : null
        setMakeFailure(makeFailureRef.current)
        now = Exit.isSuccess(exit) ? exit.value.state : null
        if (Exit.isSuccess(exit) && exit.value.id !== id) {
          // Another tab made one meanwhile: what I changed waits there, for me to choose.
          registry.set(editorAtom(exit.value.id), { ...draft, base: null })
          return true
        }
        // Made already by an answer that never came back: what I typed since is written over it.
        if (now !== null && (now.document === null || saidBy(now.document) !== saidBy(document))) {
          now = await writeOver(now.digest)
        }
      }
      if (now === null) return false
      const { digest } = now
      onWritten(now)
      setStored((current) =>
        current === null ? null : { ...current, saved: document, base: digest },
      )
      return true
    },
  })
  const { flush } = autosave
  /** The draft on disk before something is done with it: `null`, or why it is not. */
  const ensureMade = useCallback(
    async (): Promise<Text | null> =>
      (await flush())
        ? null
        : (makeFailureRef.current ?? KnowledgeMessages.text("ontology.draftFailed")),
    [flush],
  )
  const dock = useAuthorDock(id, claude, made ? undefined : ensureMade)

  // Closing the tab loses what is not written: the browser asks. Another page of Daive keeps it.
  const unwritten = dirty && !made
  useEffect(() => {
    if (!unwritten) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [unwritten])

  const edit = (change: (now: Draft) => Draft) => setStored(change(draft))
  const pick = (next: Picked | null) => {
    setPicked(next)
    // What I left is judged as the rest is.
    if (newest !== null && (next === null || nodeOf(next) !== nodeOf(newest))) setNewest(null)
  }
  const add = (next: Picked, change: (now: Draft) => Draft) => {
    edit(change)
    setPicked(next)
    setNewest(next)
    setAdded((count) => count + 1)
  }
  const node = picked === null || !has(document, picked) ? null : picked
  const isShown = node !== null
  useEffect(() => {
    // Under the drawing on a narrow page: what I picked comes in view.
    if (isShown) panel.current?.scrollIntoView?.({ block: "nearest" })
  }, [isShown])
  useEffect(() => {
    if (added === 0) return
    // The menu that added it fades away, then gives the focus back to its button: after both.
    const later = setTimeout(() => {
      const name = panel.current?.querySelector("input")
      name?.focus()
      name?.select()
    }, 200)
    return () => clearTimeout(later)
  }, [added])

  const submit = () => {
    if (reviewing) return
    const [first] = issues
    if (first !== undefined || unread !== null) {
      setShowAll(true)
      const about = first === undefined ? null : aboutOf(document, first)
      if (about !== null) setPicked(about)
      return
    }
    if (!toSave) return
    void flush()
    setReviewing(true)
  }
  const submitRef = useRef(submit)
  submitRef.current = submit
  useShortcut(
    {
      id: `${PLUGIN_ID}.ontology.save`,
      keys: ["mod+s"],
      scope: "editor",
      group: KnowledgeMessages.text("title"),
      label: KnowledgeMessages.text("ontology.review"),
      run: () => {
        // A name is taken as I leave its field.
        if (globalThis.document.activeElement instanceof HTMLElement) {
          globalThis.document.activeElement.blur()
        }
        setTimeout(() => submitRef.current(), 0)
      },
    },
    [],
  )

  const onTake = (suggestion: Suggestion) => {
    const next = suggestedOf(suggestion)
    if (next === null) return
    edit((now) => take(now, suggestion))
    pick(next)
    void onLeave(suggestion)
  }
  const onLeave = async (suggestion: Suggestion) => {
    const exit = await dismiss({ payload: { id: suggestion.id } })
    if (Exit.isFailure(exit)) {
      toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
    }
  }

  const kinds = (catalog?.targetKinds ?? []).filter(
    ({ kind }) => !document.types.some((one) => one.from?.includes(kind)),
  )
  const newType = () => {
    const name = freeName(document, "type", "NewType")
    add({ what: "type", name }, (now) => addType(now, { name, description: "" }))
  }
  const addMenu = (
    <Menu
      align="end"
      trigger={
        <Button size="sm" icon={Plus}>
          {t("ontology.addType")}
        </Button>
      }
      items={[
        { key: "mine", label: t("ontology.addMine"), icon: Shapes, onSelect: newType },
        ...(kinds.length === 0
          ? []
          : [{ type: "label" as const, key: "tools", label: t("ontology.addFromTools") }]),
        ...kinds.map(({ kind, label, plural }) => ({
          key: kind,
          label: text(plural),
          icon: iconOf(kind),
          onSelect: () => {
            const name = freeName(document, "type", typeNameOf(text(label)) || "Thing")
            add({ what: "type", name }, (now) =>
              addType(now, {
                name,
                description: t("ontology.toolDescription", { plural: text(plural) }),
                from: [kind],
              }),
            )
          },
        })),
      ]}
    />
  )
  const newRelation = () => {
    const name = freeName(document, "relation", "NEW_RELATION")
    // From the type I look at, most likely.
    const ends = node?.what === "type" ? [node.name] : []
    add({ what: "relation", name }, (now) =>
      addRelation(now, { name, description: "", from: ends, to: [] }),
    )
  }
  const count = shown.length + (showAll && unread !== null ? 1 : 0)
  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          size="detail"
          sticky={false}
          title={t("ontology.title")}
          documentTitle={t("ontology.title")}
          breadcrumb={[{ label: t("title"), href: hrefOf(HOME_ROUTE) }]}
          description={
            made || dirty ? (
              <DraftStatus state={!made && autosave.state === "idle" ? "unborn" : autosave.state} />
            ) : (
              <span>
                {t("ontology.help")}{" "}
                <span className="font-mono text-mono-sm" title={home.ontology.file}>
                  knowledge/ontology.json
                </span>
              </span>
            )
          }
          actions={
            <>
              {addMenu}
              <Button
                size="sm"
                icon={Spline}
                disabledReason={
                  document.types.length === 0 ? t("ontology.relationNeedsType") : undefined
                }
                onClick={newRelation}
              >
                {t("ontology.addRelation")}
              </Button>
            </>
          }
        />
      }
    >
      {!made && dirty && makeFailure !== null ? (
        <Banner
          tone="danger"
          icon={TriangleAlert}
          actions={
            <Button size="sm" icon={RotateCcw} onClick={() => void flush()}>
              {t("retry")}
            </Button>
          }
        >
          <span className="font-medium">{t("ontology.draftFailed")}</span>
          <span className="block break-words">
            <TextView text={makeFailure} />
          </span>
        </Banner>
      ) : null}
      {stale ? (
        <DraftConflictBanner
          onTakeTheirs={() => {
            for (const place of places) dropUnread(place)
            setStored(null)
          }}
          // Mine over it: the next write starts from what is there now.
          onKeepMine={() => setStored({ ...draft, base: entry.digest })}
        />
      ) : null}
      {made && from !== home.ontology.digest ? (
        <Banner tone="waiting" icon={FileDiff}>
          {t("ontology.moved")}
        </Banner>
      ) : null}
      <IssueList
        issues={general.map((issue: Issue, i) => <TextView key={i} text={issueText(issue)} />)}
      />
      <Suggestions
        suggestions={home.suggestions}
        document={document}
        onTake={onTake}
        onLeave={(one) => void onLeave(one)}
      />
      {document.types.length === 0 ? (
        <EmptyState
          icon={Shapes}
          title={t("ontology.empty")}
          description={t("ontology.emptyHelp")}
          primary={addMenu}
        />
      ) : (
        <div className="grid min-w-0 grid-cols-1 items-start gap-6 @[1000px]:grid-cols-[minmax(0,1fr)_26rem] @[1000px]:grid-rows-[auto_1fr]">
          <OntologyDrawing ontology={document} issues={shown} onPick={pick} />
          <div ref={panel} className="min-w-0 @[1000px]:row-span-2">
            {node === null ? (
              <p className="rounded-xl border border-dashed border-strong p-4 text-body text-secondary">
                {t("panel.none")}
              </p>
            ) : (
              <OntologyPanel
                picked={node}
                document={document}
                issues={issuesOf(document, shown, node)}
                place={id}
                onEdit={edit}
                onPick={(next) => {
                  // Another name is the same thing: it is as new as it was.
                  if (next !== null && newest !== null) setNewest(next)
                  if (next === null) pick(null)
                  else setPicked(next)
                }}
              />
            )}
          </div>
          <OntologyList ontology={document} issues={shown} picked={node} onPick={pick} />
        </div>
      )}
      <FormActionBar
        persistent
        width="full"
        dirty={toSave && document.types.length > 0}
        saveLabel={t("ontology.review")}
        issueCount={count}
        onShowIssues={submit}
        error={showAll && unread !== null ? <TextView text={unread} /> : undefined}
        onSave={submit}
        onDiscard={() => {
          if (made) setDiscarding(true)
          else setStored(null)
        }}
      />
      {reviewing ? (
        <SaveOntologyDialog
          saved={home.ontology}
          document={document}
          tracked={draft.renames}
          draft={made ? id : null}
          onSaved={() => {
            setReviewing(false)
            setStored(null)
          }}
          onClose={() => setReviewing(false)}
        />
      ) : null}
      <DiscardDraft
        id={id}
        open={discarding}
        onOpenChange={setDiscarding}
        onDone={() => setStored(null)}
      />
    </DockedPage>
  )
}
