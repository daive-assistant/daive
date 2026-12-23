import {
  EMPTY_SPACE_DRAFT,
  launchableFromSession,
  SPACE_LIMITS,
  type SpaceDraftDocument,
  type SpaceDraftEntry,
  spaceDraftText,
  spaceRoute,
  subjectKey,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Field,
  FormActionBar,
  Input,
  PageHeader,
  Textarea,
  toast,
  useWizard,
  Wizard,
  type WizardStep,
} from "@daive/sdk/ui"
import {
  catalogValueAtom,
  causeTextOf,
  DockedPage,
  DraftConflictBanner,
  DraftStatus,
  failureTextOf,
  hrefOf,
  navigate,
  useAutosave,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  createSpaceAtom,
  createSpaceDraftAtom,
  NO_TICKS,
  type SpaceEditing,
  spaceEditingAtom,
  spaceTicksAtom,
  writeSpaceDraftAtom,
} from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { nameOf } from "../model/follows.ts"
import { FOCUS } from "../model/mode.ts"
import { ActionTicks } from "./ActionTicks.tsx"
import { FollowPicker } from "./FollowPicker.tsx"
import { SpacePreviewPanel, useSpacePreview, useWorkspaceNames } from "./SpacePreviewPanel.tsx"
import { useSpaceDock } from "./useSpaceDock.ts"

const STEPS = ["follows", "about", "buddy"] as const
type StepId = (typeof STEPS)[number]

export interface SpaceWizardProps {
  readonly id: string
  /** The draft's file as it is on disk now; `null` while it is not made. */
  readonly entry: SpaceDraftEntry | null
  /** Claude's side shows at once. */
  readonly claude: boolean
  readonly onWritten: (entry: SpaceDraftEntry) => void
  readonly onMade: () => void
}

/**
 * A new space, step by step: what it follows, what it is about, how Buddy starts; what it would
 * hold beside, and Claude docked on the right, who writes the same draft. Nothing is made before
 * my « Create »: not the space, not the first message, nor what Buddy may start alone, which only
 * my ticks here say and no file holds.
 */
export const SpaceWizard = ({ id, entry, claude, onWritten, onMade }: SpaceWizardProps) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const catalog = useAtomValue(catalogValueAtom)
  const createDraft = useAtomSet(createSpaceDraftAtom, { mode: "promiseExit" })
  const writeDraft = useAtomSet(writeSpaceDraftAtom, { mode: "promiseExit" })
  const create = useAtomSet(createSpaceAtom, { mode: "promiseExit" })
  const [stored, setStored] = useAtom(spaceEditingAtom(id))
  const [ticks, setTicks] = useAtom(spaceTicksAtom(id))
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Text | null>(null)
  const wizard = useWizard<StepId>(STEPS, id)

  // With nothing of mine to write, the file is followed: Claude writes there.
  const onDisk: SpaceEditing = {
    document: entry?.document ?? EMPTY_SPACE_DRAFT,
    saved: entry?.document ?? EMPTY_SPACE_DRAFT,
    base: entry?.digest ?? null,
  }
  const said = ({ document, saved }: SpaceEditing) =>
    spaceDraftText(document) !== spaceDraftText(saved)
  const editing = stored !== null && said(stored) ? stored : onDisk
  const { document } = editing
  const dirty = said(editing)
  const made = entry !== null
  const madeNow = useRef(made)
  if (made) madeNow.current = true
  const stale = dirty && entry !== null && entry.digest !== editing.base

  const change = (part: Partial<SpaceDraftDocument>) => {
    setFailure(null)
    setStored({ ...editing, document: { ...document, ...part } })
  }

  const writeFailure = useRef<Text | null>(null)
  const autosave = useAutosave({
    key: spaceDraftText(document),
    dirty: dirty && !stale && !pending,
    // The first change makes the draft at once: Claude has a file to write in.
    ...(made ? {} : { delay: 0 }),
    save: async () => {
      if (made && !dirty) return true
      const write = (base: string | null) => writeDraft({ payload: { id, document, base } })
      let exit = made ? await write(editing.base) : await createDraft({ payload: { id, document } })
      // Made already by an answer that never came back: what I typed since is written over it.
      if (
        !made &&
        Exit.isSuccess(exit) &&
        (exit.value.document === null ||
          spaceDraftText(exit.value.document) !== spaceDraftText(document))
      ) {
        exit = await write(exit.value.digest)
      }
      writeFailure.current = Exit.isFailure(exit) ? causeTextOf(exit.cause) : null
      if (Exit.isFailure(exit)) return false
      const { digest } = exit.value
      madeNow.current = true
      onWritten(exit.value)
      setStored((now) => (now === null ? null : { ...now, saved: document, base: digest }))
      if (!made) onMade()
      return true
    },
  })
  const { flush } = autosave
  /** The draft on disk before Claude writes in it: `null`, or why it is not. */
  const ensureMade = useCallback(
    async (): Promise<Text | null> =>
      (await flush())
        ? null
        : (writeFailure.current ?? SpacesWebMessages.text("wizard.draftFailed")),
    [flush],
  )
  const dock = useSpaceDock(id, claude, made ? undefined : ensureMade)

  // Closing the tab loses what is not written: the browser asks.
  const unwritten = dirty && !made
  useEffect(() => {
    if (!unwritten) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [unwritten])

  const previewed = useSpacePreview(document.follows)
  const { preview } = previewed
  const places = useWorkspaceNames(preview?.workspaces ?? [])
  const launchables = (catalog?.launchables ?? []).filter((one) =>
    launchableFromSession(one, catalog?.actionKinds ?? []),
  )
  /** What I ticked, as it still is: one that changed since asks for another tick. */
  const alone = launchables.filter((one) => ticks.get(subjectKey(one.subject)) === one.digest)
  const suggested = document.suggested.filter((key) =>
    launchables.some((one) => subjectKey(one.subject) === key),
  )
  const name = nameOf(document)
  const message = document.message.trim()
  const missing: { readonly step: StepId; readonly why: string } | null =
    document.follows.length === 0
      ? { step: "follows", why: t("form.needsFollow") }
      : name === ""
        ? { step: "about", why: t("form.needsName") }
        : null

  const submit = async () => {
    if (pending) return
    if (missing !== null) {
      wizard.reveal(missing.step, "input")
      return
    }
    setPending(true)
    setFailure(null)
    if (dirty && !stale) await flush()
    const exit = await create({
      payload: {
        draft: { name, note: document.note, follows: document.follows },
        alone: alone.map(({ subject, digest }) => ({ subject, digest })),
        message,
        from: madeNow.current ? id : null,
      },
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setFailure(failureTextOf(exit))
      return
    }
    const { space, unsent } = exit.value
    if (unsent !== null) {
      toast({ tone: "danger", title: t("wizard.unsent", { reason: text(unsent) }) })
    }
    setStored(null)
    setTicks(NO_TICKS)
    wizard.forget()
    navigate(spaceRoute(space.id), { replace: true })
  }

  const steps: ReadonlyArray<WizardStep<StepId>> = [
    {
      id: "follows",
      title: t("form.follows"),
      summary: document.follows.map((one) => one.label).join(" · "),
      sections: [
        {
          id: "space-follows",
          title: t("form.follows"),
          description: t("wizard.followsHelp"),
          status: document.follows.length === 0 ? "pending" : "done",
          children: (
            <>
              <FollowPicker
                follows={document.follows}
                onChange={(follows) => change({ follows })}
                preview={preview}
              />
              {preview === null ? null : (
                <p role="status" className="text-small text-secondary @[1100px]:hidden">
                  {t("card.targets", { count: preview.total })}
                  {places.length === 0
                    ? null
                    : ` · ${t("wizard.in", { places: places.map((one) => one.name).join(", ") })}`}
                </p>
              )}
            </>
          ),
        },
      ],
    },
    {
      id: "about",
      title: t("form.note"),
      summary: document.note.trim() === "" ? name : `${name}: ${document.note.trim()}`,
      sections: [
        {
          id: "space-about",
          title: t("form.note"),
          description: t("wizard.aboutHelp"),
          status: name === "" ? "pending" : "done",
          children: (
            <SpaceWords
              name={document.name}
              note={document.note}
              fallback={nameOf({ ...document, name: "" })}
              onChange={change}
            />
          ),
        },
      ],
    },
    {
      id: "buddy",
      title: t("wizard.buddy"),
      description: t("wizard.buddyHelp"),
      sections: [
        {
          id: "space-message",
          title: t("wizard.message"),
          description: t("wizard.messageHelp"),
          optional: true,
          status: message === "" ? "empty" : "done",
          children: (
            <Textarea
              aria-label={t("wizard.message")}
              rows={3}
              value={document.message}
              maxLength={SPACE_LIMITS.message}
              placeholder={t("wizard.messagePlaceholder")}
              onChange={(event) => change({ message: event.target.value })}
            />
          ),
        },
        {
          id: "space-alone",
          title: t("freedom"),
          description: t("freedom.help"),
          optional: true,
          status: alone.length === 0 ? "empty" : "done",
          children: (
            <div className="flex flex-col gap-3">
              {suggested.length === 0 ? null : (
                <p className="text-small text-secondary">{t("wizard.suggested")}</p>
              )}
              <ActionTicks
                launchables={launchables}
                freed={ticks}
                suggested={suggested}
                onSet={({ subject, digest }, on) =>
                  setTicks((now) => {
                    const next = new Map(now)
                    if (on) next.set(subjectKey(subject), digest)
                    else next.delete(subjectKey(subject))
                    return next
                  })
                }
              />
            </div>
          ),
        },
      ],
    },
  ]

  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          title={t("newSpace")}
          documentTitle={t("newSpace")}
          size="detail"
          sticky={false}
          breadcrumb={[{ label: t("spaces"), href: hrefOf(FOCUS) }]}
          description={
            <DraftStatus
              state={
                !made && (autosave.state === "idle" || (!dirty && autosave.state === "failed"))
                  ? "unborn"
                  : autosave.state
              }
            />
          }
        />
      }
    >
      {stale ? (
        <DraftConflictBanner
          onTakeTheirs={() => setStored(null)}
          onKeepMine={() => setStored({ ...editing, base: entry?.digest ?? null })}
        />
      ) : null}
      <Wizard
        {...wizard}
        steps={steps}
        intent="create"
        responsive="container"
        aside={<SpacePreviewPanel empty={document.follows.length === 0} previewed={previewed} />}
        footer={({ previous, next, acts }) => (
          <FormActionBar
            persistent
            width="full"
            dirty={false}
            saveWhenClean
            pending={pending}
            previous={previous}
            next={next}
            showSave={acts}
            error={failure === null ? undefined : <TextView text={failure} />}
            disabledReason={acts && missing !== null ? missing.why : undefined}
            idleHint={t(
              !acts ? "wizard.nothingYet" : message === "" ? "wizard.leavesNot" : "wizard.leaves",
            )}
            saveLabel={message === "" ? t("form.create") : t("wizard.createAndSend")}
            closeHref={hrefOf(FOCUS)}
            onSave={() => void submit()}
            onDiscard={() => setStored(null)}
          />
        )}
      />
    </DockedPage>
  )
}

/** The name of a space and what it is about: a step of the assistant, and half of the form. */
export const SpaceWords = ({
  name,
  note,
  fallback,
  onChange,
}: {
  readonly name: string
  readonly note: string
  /** The name it takes without one. */
  readonly fallback: string
  readonly onChange: (part: { readonly name: string } | { readonly note: string }) => void
}) => {
  const t = useT(SpacesWebMessages)
  return (
    <div className="flex flex-col gap-5">
      <Field label={t("form.name")}>
        {({ id, describedBy }) => (
          <Input
            id={id}
            aria-describedby={describedBy}
            value={name}
            maxLength={SPACE_LIMITS.name}
            placeholder={fallback || t("form.namePlaceholder")}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        )}
      </Field>
      <Field label={t("form.noteLabel")} help={t("form.noteHelp")}>
        {({ id, describedBy }) => (
          <Textarea
            id={id}
            aria-describedby={describedBy}
            rows={5}
            value={note}
            maxLength={SPACE_LIMITS.note}
            placeholder={t("form.notePlaceholder")}
            onChange={(event) => onChange({ note: event.target.value })}
          />
        )}
      </Field>
    </div>
  )
}
