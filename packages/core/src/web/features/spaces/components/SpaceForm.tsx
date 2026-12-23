import {
  followKey,
  SPACE_LIMITS,
  type SpaceDraft,
  type SpaceFollow,
  spaceRoute,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  Chip,
  Combobox,
  type ComboboxOption,
  Dialog,
  Field,
  Input,
  Select,
  Textarea,
} from "@daive/sdk/ui"
import { catalogValueAtom, failureTextOf, navigate, useTargetKindIcon } from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useMemo, useState } from "react"
import { parsedTargetsAtom } from "../../catalog/index.ts"
import { workspacesAtom } from "../../workspaces/index.ts"
import { saveSpaceAtom, spaceFormAtom, spacesAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import {
  draftOf,
  type FollowOption,
  groupKeys,
  NEW_SPACE,
  nameOf,
  optionsOf,
  withGroups,
} from "../model/follows.ts"

/** One thing alone, by its reference: found by the kinds that read it, added once I pick it. */
const ReferenceField = ({
  follows,
  onAdd,
}: {
  readonly follows: ReadonlyArray<SpaceFollow>
  readonly onAdd: (follow: SpaceFollow) => void
}) => {
  const t = useT(SpacesWebMessages)
  const iconOf = useTargetKindIcon()
  const [words, setWords] = useState("")
  const typed = words.trim()
  const parsed = useAtomValue(parsedTargetsAtom(typed))
  const found = typed !== "" && AsyncResult.isSuccess(parsed) ? parsed.value : []
  const known = new Set(follows.map(followKey))
  const offered = found.filter((one) => !known.has(followKey({ _tag: "Target", ...one })))
  return (
    <Field label={t("form.reference")} help={t("form.referenceHelp")}>
      {({ id, describedBy }) => (
        <div className="flex flex-col gap-2">
          <Input
            id={id}
            aria-describedby={describedBy}
            value={words}
            onChange={(event) => setWords(event.target.value)}
            placeholder={t("form.referencePlaceholder")}
          />
          {offered.map((one) => {
            const Icon = iconOf(one.ref.kind)
            return (
              <Button
                key={followKey({ _tag: "Target", ...one })}
                size="sm"
                icon={Icon as never}
                className="self-start"
                onClick={() => {
                  onAdd({ _tag: "Target", ref: one.ref, label: one.label })
                  setWords("")
                }}
              >
                {t("form.add", { label: one.label })}
              </Button>
            )
          })}
          {typed !== "" &&
          AsyncResult.isSuccess(parsed) &&
          !parsed.waiting &&
          found.length === 0 ? (
            <p className="text-small text-tertiary">{t("form.referenceNone")}</p>
          ) : null}
        </div>
      )}
    </Field>
  )
}

const Form = ({
  id,
  initial,
  onClose,
}: {
  readonly id: string | null
  readonly initial: SpaceDraft
  readonly onClose: () => void
}) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const catalog = useAtomValue(catalogValueAtom)
  const read = useAtomValue(workspacesAtom)
  const workspaces = AsyncResult.isSuccess(read) ? read.value : []
  const save = useAtomSet(saveSpaceAtom, { mode: "promiseExit" })
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<Text | null>(null)
  const kinds = catalog?.targetKinds
  const options = useMemo(() => optionsOf(kinds ?? []), [kinds])
  const change = (part: Partial<SpaceDraft>) => {
    setRefused(null)
    setDraft((before) => ({ ...before, ...part }))
  }
  const shownOf = (one: FollowOption): ComboboxOption<string> => ({
    value: one.key,
    label: one.label,
    meta: <TextView text={one.what} />,
  })
  // A group its plugin no longer offers keeps the name it had when I added it.
  const labelOf = (key: string) =>
    draft.follows.find((follow) => followKey(follow) === key)?.label ??
    options.find((one) => one.key === key)?.label ??
    key
  const alone = draft.follows.filter((follow) => follow._tag === "Target")
  const name = nameOf(draft)
  const missing =
    draft.follows.length === 0 ? t("form.needsFollow") : name === "" ? t("form.needsName") : null
  const submit = async () => {
    if (missing !== null || busy) return
    setBusy(true)
    const exit = await save({ payload: { id, draft: { ...draft, name } } })
    setBusy(false)
    if (Exit.isFailure(exit)) {
      setRefused(failureTextOf(exit))
      return
    }
    onClose()
    if (id === null) navigate(spaceRoute(exit.value.id))
  }
  const groupField = (only: "all" | "linked") => (
    <Combobox
      multiple
      aria-label={t(only === "all" ? "form.follows" : "form.linked")}
      value={groupKeys(draft.follows, only)}
      onChange={(keys) => change({ follows: withGroups(draft.follows, only, keys, options) })}
      options={options.map(shownOf)}
      labelOf={labelOf}
      placeholder={t(only === "all" ? "form.followsPlaceholder" : "form.linkedPlaceholder")}
      emptyText={options.length === 0 ? t("form.followsNone") : undefined}
    />
  )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t(id === null ? "form.newTitle" : "form.editTitle")}
      description={t("form.description")}
      dirty={JSON.stringify(draft) !== JSON.stringify(initial)}
      footerStatus={
        refused !== null ? (
          <span role="alert" className="text-danger">
            {text(refused)}
          </span>
        ) : (
          (missing ?? undefined)
        )
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={missing !== null || busy}
            onClick={() => void submit()}
          >
            {t(id === null ? "form.create" : "form.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label={t("form.follows")} help={t("form.followsHelp")}>
          {() => groupField("all")}
        </Field>
        <Field label={t("form.linked")} help={t("form.linkedHelp")}>
          {() => groupField("linked")}
        </Field>
        <ReferenceField
          follows={draft.follows}
          onAdd={(follow) => change({ follows: [...draft.follows, follow] })}
        />
        {alone.length === 0 ? null : (
          <ul className="-mt-3 flex flex-wrap gap-1.5">
            {alone.map((follow) => (
              <li key={followKey(follow)}>
                <Chip
                  onRemove={() =>
                    change({ follows: draft.follows.filter((one) => one !== follow) })
                  }
                >
                  {follow.label}
                </Chip>
              </li>
            ))}
          </ul>
        )}
        <Field label={t("form.name")}>
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={draft.name}
              maxLength={SPACE_LIMITS.name}
              placeholder={nameOf({ ...draft, name: "" }) || t("form.namePlaceholder")}
              onChange={(event) => change({ name: event.target.value })}
            />
          )}
        </Field>
        <Field label={t("form.note")} help={t("form.noteHelp")}>
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              rows={3}
              value={draft.note}
              maxLength={SPACE_LIMITS.note}
              placeholder={t("form.notePlaceholder")}
              onChange={(event) => change({ note: event.target.value })}
            />
          )}
        </Field>
        <Field label={t("form.workspace")} help={t("form.workspaceHelp")}>
          {({ id, describedBy }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              value={draft.workspace ?? "nowhere"}
              onChange={(value) => change({ workspace: value === "nowhere" ? null : value })}
              options={[
                { value: "nowhere", label: t("form.workspaceNone") },
                ...workspaces.map((one) => ({ value: one.id as string, label: one.name })),
              ]}
            />
          )}
        </Field>
      </div>
    </Dialog>
  )
}

/** The form of a space, wherever it is asked from: mounted once, in the bar of the Focus mode. */
export const SpaceFormHost = () => {
  const [asked, setAsked] = useAtom(spaceFormAtom)
  const spaces = useAtomValue(spacesAtom)
  if (asked === null) return null
  const held = AsyncResult.isSuccess(spaces)
    ? spaces.value.find(({ space }) => space.id === asked.id)?.space
    : undefined
  if (asked.id !== null && held === undefined) return null
  return (
    <Form
      key={asked.id ?? "new"}
      id={asked.id}
      initial={held === undefined ? NEW_SPACE : draftOf(held)}
      onClose={() => setAsked(null)}
    />
  )
}
