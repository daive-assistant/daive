import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  Checkbox,
  Combobox,
  Dialog,
  Field,
  Form,
  Input,
  Select,
  Skeleton,
  TwoStepButton,
} from "@daive/sdk/ui"
import { failureTextOf, useHost, workspacesAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Database, Eye, Filter, FolderX, ListChecks, Trash2, TriangleAlert } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { NotionMessages } from "../../messages.ts"
import {
  type Follow,
  type FollowInput,
  type FollowState,
  type Looked,
  type LookedDatabase,
  type PropertyInfo,
  parsePage,
  type Use,
} from "../../shared/index.ts"
import { lookAtom, removeFollowAtom, saveFollowAtom } from "../data/notion.ts"
import {
  addressOfFollow,
  choicesOf,
  extrasOf,
  folderOf,
  groupCountsOf,
  hintOf,
  inputOf,
  MISSING,
  namesSame,
  PICK,
  propertiesOf,
  withLooked,
  withUse,
} from "../model/follow.ts"
import { PageIcon } from "./looks.tsx"

/** How long after the last key an address is looked at: one I paste is, nearly at once. */
const LOOK_DELAY_MS = 300

/** The choice « None » of a property, « Every row » of a view: an id is never empty. */
const NONE = ""

/** Where to look in a database: which of its sources, through which view. */
interface Where {
  readonly source: string
  readonly view: string | null
}

/** How looking at the address goes. */
type Look =
  | { readonly _tag: "Idle" }
  /** `picked`: what I just chose in the database found. */
  | { readonly _tag: "Looking"; readonly picked: Where | null }
  | { readonly _tag: "Refused"; readonly why: Text }

/** What an address named. It counts for that address alone. */
interface Found {
  readonly address: string
  readonly looked: Looked
}

/** `▤ Tasks · view “Sprint board”   41 rows, its own filter`. */
const FoundLine = ({ looked }: { readonly looked: Looked }) => {
  const t = useT(NotionMessages)
  if (looked._tag === "Page") {
    return (
      <p className="flex items-center gap-2 text-body text-primary">
        <PageIcon icon={looked.icon} />
        <span className="min-w-0 truncate">{looked.title || t("follow.untitled")}</span>
      </p>
    )
  }
  const view = looked.views.find((one) => one.id === looked.view)?.name ?? ""
  return (
    <div className="flex flex-col gap-1">
      <p className="flex flex-wrap items-center gap-x-2 text-body text-primary">
        <Database aria-hidden className="size-4 shrink-0 text-tertiary" />
        <span className="min-w-0 flex-1 truncate">
          {t("follow.database", { title: looked.title || t("follow.untitled"), view })}
        </span>
        <span className="text-small text-secondary tabular-nums">
          {t("follow.rows", { count: looked.rows.count, more: looked.rows.more ? 1 : 0 })}
          {looked.filter === "part"
            ? null
            : `, ${t(looked.filter === "whole" ? "follow.filter.whole" : "follow.filter.none")}`}
        </span>
      </p>
      {looked.filter === "part" ? (
        <p className="flex items-start gap-1.5 text-small text-warning">
          <Filter aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("follow.filter.part")}
        </p>
      ) : null}
    </div>
  )
}

/** Which source of a database that has several, and which of its views. */
const WhereFields = ({
  looked,
  picked,
  onLook,
}: {
  readonly looked: LookedDatabase
  /** What I chose, still asked of Notion. */
  readonly picked: Where | null
  readonly onLook: (at: Where) => void
}) => {
  const t = useT(NotionMessages)
  const now = picked ?? { source: looked.source.id, view: looked.view }
  if (looked.sources.length < 2 && looked.views.length === 0) return null
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {looked.sources.length < 2 ? null : (
        <Field label={t("follow.source")}>
          {({ id }) => (
            <Select
              id={id}
              value={now.source}
              onChange={(source) => onLook({ source, view: null })}
              options={looked.sources.map((one) => ({
                value: one.id,
                label: one.title || t("follow.untitled"),
              }))}
            />
          )}
        </Field>
      )}
      {looked.views.length === 0 ? null : (
        <Field label={t("follow.view")}>
          {({ id }) => (
            <Select
              id={id}
              value={now.view ?? NONE}
              onChange={(view) => onLook({ source: now.source, view: view === NONE ? null : view })}
              options={[
                { value: NONE, label: t("follow.view.none") },
                ...looked.views.map((one) => ({
                  value: one.id,
                  label: one.name || t("follow.untitled"),
                })),
              ]}
            />
          )}
        </Field>
      )}
    </div>
  )
}

/** The property a use reads, among those of its type; one that is gone asks for another. */
const UseField = ({
  use,
  form,
  properties,
  help,
  onChange,
}: {
  readonly use: Use
  readonly form: FollowInput
  /** `null`: not read yet, what I chose stays as it is. */
  readonly properties: ReadonlyArray<PropertyInfo> | null
  readonly help?: ReactNode
  readonly onChange: (form: FollowInput) => void
}) => {
  const t = useT(NotionMessages)
  if (form.what._tag === "Page") return null
  const chosen = form.what.use[use]
  const choices = choicesOf(properties ?? [], use)
  const unknown = chosen !== null && !choices.some((one) => one.id === chosen)
  const gone = unknown && properties !== null
  return (
    <Field
      label={t(`follow.${use}`)}
      help={help}
      error={gone ? t("state.propertyGone", { use }) : undefined}
    >
      {({ id, describedBy, invalid }) => (
        <Select
          id={id}
          aria-describedby={describedBy}
          invalid={invalid}
          disabled={properties === null}
          placeholder={t(properties === null ? "follow.notRead" : "state.pickProperty")}
          value={unknown ? null : (chosen ?? NONE)}
          onChange={(property) => onChange(withUse(form, use, property === NONE ? null : property))}
          options={[
            { value: NONE, label: t("follow.none") },
            ...choices.map((one) => ({ value: one.id, label: one.name })),
          ]}
        />
      )}
    </Field>
  )
}

/** What a database adds to the form: what Daive reads in it, what else it shows, my notes. */
const DatabaseFields = ({
  form,
  properties,
  onChange,
}: {
  readonly form: FollowInput
  readonly properties: ReadonlyArray<PropertyInfo> | null
  readonly onChange: (form: FollowInput) => void
}) => {
  const t = useT(NotionMessages)
  const { what } = form
  if (what._tag === "Page") return null
  const counts = groupCountsOf(properties?.find((one) => one.id === what.use.status))
  const nameOf = (id: string) => properties?.find((one) => one.id === id)?.name ?? id
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <UseField
          use="status"
          form={form}
          properties={properties}
          help={counts === null ? undefined : t("follow.groups", counts)}
          onChange={onChange}
        />
        <UseField use="person" form={form} properties={properties} onChange={onChange} />
        <UseField use="due" form={form} properties={properties} onChange={onChange} />
        <UseField use="key" form={form} properties={properties} onChange={onChange} />
      </div>
      {properties === null ? (
        <p className="text-small text-secondary">{t("follow.notRead.help")}</p>
      ) : (
        <Field label={t("follow.show")}>
          {({ id, describedBy }) => (
            <Combobox
              id={id}
              aria-describedby={describedBy}
              multiple
              placeholder={t("follow.show.add")}
              value={what.show}
              labelOf={nameOf}
              options={extrasOf(properties, Object.values(what.use)).map((one) => ({
                value: one.id,
                label: one.name,
              }))}
              onChange={(show) => onChange({ ...form, what: { ...what, show } })}
            />
          )}
        </Field>
      )}
    </>
  )
}

/** The folder its work runs in: one of mine, or none, which I then pick at each start. */
const WorkspaceField = ({
  form,
  onChange,
}: {
  readonly form: FollowInput
  readonly onChange: (form: FollowInput) => void
}) => {
  const t = useT(NotionMessages)
  const workspaces = useAtomValue(workspacesAtom)
  const mine = AsyncResult.isSuccess(workspaces) ? workspaces.value : []
  const folder = folderOf(form.workspace, mine)
  return (
    <Field label={t("follow.workspace")} help={t("follow.workspace.help")}>
      {({ id, describedBy }) => (
        <Select
          id={id}
          aria-describedby={describedBy}
          value={folder}
          onChange={(next) => onChange({ ...form, workspace: hintOf(next, mine, form.workspace) })}
          options={[
            { value: PICK, label: t("follow.workspace.pick") },
            // Known to a colleague's machine, not to this one: kept until I choose another.
            ...(folder === MISSING && form.workspace !== null
              ? [
                  {
                    value: MISSING,
                    icon: FolderX,
                    label: AsyncResult.isSuccess(workspaces)
                      ? t("follow.workspace.missing", { name: form.workspace.name })
                      : form.workspace.name,
                  },
                ]
              : []),
            ...mine.map((one) => ({ value: one.id, label: one.name })),
          ]}
        />
      )}
    </Field>
  )
}

/**
 * `Follow`: the address of a database, of one of its views or of a page, what Daive guessed of it,
 * which I may change, and what following it means for Claude. Also how I change what I follow, or
 * stop. Nothing is followed, nor shown to Claude, before `Follow`.
 */
export const FollowDialog = ({
  state,
  address: given,
  followed,
  onClose,
  onSaved,
  onRemoved,
}: {
  /** What I follow already, to change it; `null` for a new one. */
  readonly state: FollowState | null
  /** The address it opens with (pasted in the palette). */
  readonly address: string
  readonly followed: ReadonlyArray<FollowState>
  readonly onClose: () => void
  readonly onSaved: (follow: Follow) => void
  readonly onRemoved: () => void
}) => {
  const t = useT(NotionMessages)
  const host = useHost()
  const ask = useAtomSet(lookAtom, { mode: "promiseExit" })
  const save = useAtomSet(saveFollowAtom, { mode: "promiseExit" })
  const remove = useAtomSet(removeFollowAtom, { mode: "promiseExit" })
  const own = state === null ? null : addressOfFollow(state)
  const first = own ?? given
  const [address, setAddress] = useState(first)
  const [look, setLook] = useState<Look>({ _tag: "Idle" })
  const [found, setFound] = useState<Found | null>(null)
  const [form, setForm] = useState<FollowInput | null>(
    state === null ? null : inputOf(state.follow),
  )
  // Whether the name is mine: a guess follows the view looked at, my words stay.
  const [named, setNamed] = useState(state !== null)
  const [busy, setBusy] = useState<"saving" | "removing" | null>(null)
  const [refused, setRefused] = useState<Text | null>(null)
  const asked = useRef(0)

  const at = address.trim()
  // What was found stays while another of its views is asked: of another address, it is nothing.
  const looked = found?.address === at ? found.looked : null
  const looking = look._tag === "Looking"

  const lookAt = (where: Partial<Where> = {}, picked: Where | null = null) => {
    const turn = ++asked.current
    setLook({ _tag: "Looking", picked })
    void ask({ payload: { address: at, ...where } }).then((exit) => {
      // Another address was asked meanwhile: this answer is of the one before.
      if (asked.current !== turn) return
      if (Exit.isFailure(exit)) {
        const why = failureTextOf(exit)
        if (why !== null) setLook({ _tag: "Refused", why })
        return
      }
      setLook({ _tag: "Idle" })
      setFound({ address: at, looked: exit.value })
      setForm((now) => withLooked(exit.value, now, named))
    })
  }

  const what = state?.follow.what
  useEffect(() => {
    asked.current++
    if (at === "") return setLook({ _tag: "Idle" })
    const known = parsePage(at) !== null
    // At once: what the address before named is not what would be saved.
    setLook(known ? { _tag: "Looking", picked: null } : { _tag: "Idle" })
    const timer = setTimeout(() => {
      if (!known) {
        setLook({ _tag: "Refused", why: NotionMessages.text("follow.refused.address") })
        return
      }
      // What I follow opens on its own source and view, whatever its database shows first.
      lookAt(what?._tag === "Database" ? { source: what.source, view: what.view } : {})
    }, LOOK_DELAY_MS)
    return () => clearTimeout(timer)
    // An address is looked at when it changes, not when a choice of the form does.
  }, [at])

  // Known only once its database was read, which may end while the dialog is open.
  useEffect(() => {
    if (own !== null) setAddress((now) => (now.trim() === "" ? own : now))
  }, [own])

  // An answer that comes once the dialog is closed is of nothing.
  useEffect(() => () => void asked.current++, [])

  const properties =
    form === null ? null : propertiesOf(form.what, found?.looked ?? null, state?.database ?? null)
  // A new one shows its form once its address was read; one I follow, at once.
  const shown = state !== null || looked !== null ? form : null
  // What the form names is what the address does: found there, or what I follow, its address as is.
  const agrees =
    looked !== null ||
    (state !== null &&
      form !== null &&
      at === first.trim() &&
      namesSame(form.what, state.follow.what))
  const savable = agrees && !looking
  const notesNow = followed.find(
    (one) =>
      one.follow.what._tag === "Database" && one.follow.what.notes && one.follow.id !== form?.id,
  )

  const submit = () => {
    if (shown === null || busy !== null || !savable) return
    if (shown.name.trim() === "") {
      return setRefused(NotionMessages.text("follow.refused.name"))
    }
    setBusy("saving")
    setRefused(null)
    void save({ payload: { ...shown, name: shown.name.trim() } }).then((exit) => {
      setBusy(null)
      if (Exit.isFailure(exit)) return setRefused(failureTextOf(exit))
      const { name, what: saved } = exit.value
      const takesNotes = saved._tag === "Database" && saved.notes && notesNow !== undefined
      host.toast({
        title: NotionMessages.text(takesNotes ? "follow.notes.moved" : "follow.saved", { name }),
        tone: "success",
      })
      onSaved(exit.value)
    })
  }

  const stop = () => {
    if (state === null) return
    setBusy("removing")
    void remove({ payload: { id: state.follow.id } }).then((exit) => {
      setBusy(null)
      const why = failureTextOf(exit)
      if (why !== null) return setRefused(why)
      host.toast({ title: NotionMessages.text("follow.removed", { name: state.follow.name }) })
      onRemoved()
    })
  }

  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={state === null ? t("follow.title") : t("follow.edit")}
      description={t("follow.description")}
      footerStatus={
        shown === null ? undefined : (
          <span className="inline-flex items-center gap-1.5">
            <Eye aria-hidden className="size-3.5 shrink-0" />
            {t(shown.what._tag === "Page" ? "follow.readsPage" : "follow.reads")}
          </span>
        )
      }
      footer={
        <>
          {state === null ? null : (
            <TwoStepButton
              label={t("follow.remove")}
              confirmLabel={t("follow.remove.confirm")}
              icon={Trash2}
              size="md"
              pending={busy === "removing"}
              onConfirm={stop}
            />
          )}
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            icon={ListChecks}
            shortcut="Mod+Enter"
            onClick={submit}
            pending={busy === "saving"}
            disabled={shown === null || !savable || busy === "removing"}
          >
            {t(state === null ? "follow.save" : "follow.change")}
          </Button>
        </>
      }
    >
      <Form onSubmit={submit} width="full">
        <Field
          label={t("follow.address")}
          error={look._tag === "Refused" ? <TextView text={look.why} /> : undefined}
        >
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              type="url"
              autoFocus={state === null}
              placeholder={t("follow.placeholder")}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          )}
        </Field>
        {looking ? (
          <div role="status" className="flex flex-col gap-2 text-small text-secondary">
            {t("follow.looking")}
            {looked === null ? <Skeleton className="h-5 w-2/3" /> : null}
          </div>
        ) : null}
        {looked === null ? null : <FoundLine looked={looked} />}
        {looked?._tag === "Database" ? (
          <WhereFields
            looked={looked}
            picked={look._tag === "Looking" ? look.picked : null}
            onLook={(where) => lookAt(where, where)}
          />
        ) : null}
        {shown === null ? null : (
          <>
            <Field label={t("follow.name")} required>
              {({ id }) => (
                <Input
                  id={id}
                  value={shown.name}
                  onChange={(event) => {
                    setNamed(true)
                    setForm({ ...shown, name: event.target.value })
                  }}
                />
              )}
            </Field>
            <DatabaseFields form={shown} properties={properties} onChange={setForm} />
            <WorkspaceField form={shown} onChange={setForm} />
            <div className="flex flex-col gap-3">
              {shown.what._tag === "Page" ? null : (
                <Checkbox
                  checked={shown.what.notes}
                  label={t("follow.notes")}
                  onChange={(notes) => {
                    if (shown.what._tag === "Page") return
                    setForm({ ...shown, what: { ...shown.what, notes } })
                  }}
                />
              )}
              <Checkbox
                checked={shown.outside}
                label={t("follow.outside")}
                onChange={(outside) => setForm({ ...shown, outside })}
              />
            </div>
          </>
        )}
        {refused === null ? null : (
          <p role="alert" className="flex items-start gap-1.5 text-small text-danger">
            <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <TextView text={refused} />
          </p>
        )}
      </Form>
    </Dialog>
  )
}
