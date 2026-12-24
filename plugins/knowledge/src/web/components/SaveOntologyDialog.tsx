import { issueText, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  Dialog,
  Field,
  InlineNotice,
  IssueList,
  Select,
  SkeletonText,
  toast,
} from "@daive/sdk/ui"
import { causeTextOf, failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { CircleCheck, Equal, Minus, Plus } from "lucide-react"
import { useEffect, useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import type { Ontology, OntologyPreview, OntologyState, Rename } from "../../shared/index.ts"
import { previewOntologyAtom, saveOntologyAtom } from "../data/knowledge.ts"
import {
  became,
  type Fate,
  fatesOf,
  heldRenames,
  newNamesOf,
  type What,
} from "../model/ontology.ts"

/** The value of « no other name »: none of a type or a relation is written so. */
const NOTHING = "-"
const BOTH = ["type", "relation"] as const

/** What becomes of the things of each name: another name they follow, the same one, or nothing. */
const Fates = ({
  what,
  fates,
  renames,
  onChange,
}: {
  readonly what: What
  readonly fates: ReadonlyArray<Fate>
  readonly renames: ReadonlyArray<Rename>
  readonly onChange: (renames: ReadonlyArray<Rename>) => void
}) => {
  const t = useT(KnowledgeMessages)
  return fates.map(({ name, stays, choices }) => {
    const to = renames.find((one) => one.what === what && one.from === name)?.to ?? null
    return (
      <li key={name} data-gone={name} className="flex min-w-0 flex-col gap-1">
        {choices.length === 0 ? (
          <span className="flex min-w-0 items-center gap-2 text-body text-primary">
            {stays ? (
              <Equal aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            ) : (
              <Minus aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            )}
            {t(stays ? "review.keptName" : "review.removed", { name })}
          </span>
        ) : (
          <Field label={t("review.became", { name })}>
            {(ids) => (
              <Select<string>
                id={ids.id}
                aria-describedby={ids.describedBy}
                className="w-72"
                value={to ?? NOTHING}
                onChange={(next) =>
                  onChange(became(renames, what, name, next === NOTHING ? null : next))
                }
                options={[
                  { value: NOTHING, label: stays ? t("review.still", { name }) : t("review.gone") },
                  ...choices.map((one) => ({
                    value: one,
                    label: t("review.renamed", { name: one }),
                  })),
                ]}
              />
            )}
          </Field>
        )}
      </li>
    )
  })
}

/**
 * Before the ontology is saved: what comes, what goes or is called something else, and what the
 * base holds that would no longer fit. Nothing is ever deleted by it.
 */
export const SaveOntologyDialog = ({
  saved,
  document,
  tracked,
  draft,
  onSaved,
  onClose,
}: {
  /** The file now: what is written over, if it is still that. */
  readonly saved: OntologyState
  readonly document: Ontology
  /** The names I changed in the editor. */
  readonly tracked: ReadonlyArray<Rename>
  readonly draft: string | null
  readonly onSaved: () => void
  readonly onClose: () => void
}) => {
  const t = useT(KnowledgeMessages)
  const preview = useAtomSet(previewOntologyAtom, { mode: "promiseExit" })
  const save = useAtomSet(saveOntologyAtom, { mode: "promiseExit" })
  const [said, setSaid] = useState(tracked)
  const [seen, setSeen] = useState<OntologyPreview | null>(null)
  const [failure, setFailure] = useState<Text | null>(null)
  const [refusal, setRefusal] = useState<Text | null>(null)
  const [saving, setSaving] = useState(false)
  const before = saved.document
  const renames = heldRenames(before, document, said)
  const asked = JSON.stringify([document, renames])
  useEffect(() => {
    let isCurrent = true
    setSeen(null)
    const [nextDocument, nextRenames]: readonly [Ontology, ReadonlyArray<Rename>] =
      JSON.parse(asked)
    void preview({ payload: { document: nextDocument, renames: nextRenames } }).then((exit) => {
      if (!isCurrent) return
      setFailure(failureTextOf(exit))
      if (Exit.isSuccess(exit)) setSeen(exit.value)
    })
    return () => {
      isCurrent = false
    }
  }, [asked, preview])

  const added = BOTH.flatMap((what) => newNamesOf(before, document, what, renames))
  // Asked of the renames I made in the editor: what I change here moves no question.
  const fates = BOTH.map((what) => ({ what, of: fatesOf(before, document, what, tracked) }))
  const submit = async () => {
    if (saving) return
    setSaving(true)
    const exit = await save({ payload: { document, base: saved.digest, renames, draft } })
    setSaving(false)
    if (Exit.isFailure(exit)) return setRefusal(causeTextOf(exit.cause))
    toast({ tone: "success", icon: CircleCheck, title: t("review.saved") })
    onSaved()
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("review.title")}
      description={t("review.help")}
      footerStatus={
        refusal === null ? undefined : (
          <span role="alert" className="text-small text-danger">
            <TextView text={refusal} />
          </span>
        )
      }
      footer={
        <>
          <Button onClick={onClose}>{t("review.back")}</Button>
          <Button
            variant="primary"
            pending={saving}
            disabledReason={
              seen === null && failure === null
                ? t("review.reading")
                : seen !== null && seen.issues.length > 0
                  ? t("review.issues")
                  : undefined
            }
            onClick={() => void submit()}
          >
            {t("review.save")}
          </Button>
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-5">
        {added.length === 0 ? null : (
          <ul className="flex min-w-0 flex-col gap-1">
            {added.map((name) => (
              <li key={name} className="flex min-w-0 items-center gap-2 text-body text-primary">
                <Plus aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                {t("review.added", { name })}
              </li>
            ))}
          </ul>
        )}
        {fates.some(({ of }) => of.length > 0) ? (
          <ul className="flex min-w-0 flex-col gap-3">
            {fates.map(({ what, of }) => (
              <Fates key={what} what={what} fates={of} renames={renames} onChange={setSaid} />
            ))}
          </ul>
        ) : null}
        <section aria-label={t("review.misfits")} className="flex min-w-0 flex-col gap-2">
          <h3 className="text-body font-medium text-primary">{t("review.misfits")}</h3>
          {failure !== null ? (
            <InlineNotice tone="danger">
              <TextView text={failure} />
            </InlineNotice>
          ) : seen === null ? (
            <SkeletonText lines={2} />
          ) : seen.unread ? (
            <InlineNotice tone="waiting">{t("review.unread")}</InlineNotice>
          ) : seen.misfits.length === 0 ? (
            <p role="status" className="text-body text-secondary">
              {t("review.allFit")}
            </p>
          ) : (
            <>
              <ul className="flex min-w-0 flex-col gap-1 text-body text-primary">
                {seen.misfits.map((one) => (
                  <li key={one.name}>
                    {t("review.misfit", { name: one.name, count: one.count })}{" "}
                    <span className="text-secondary">
                      <TextView text={issueText(one.issue)} />
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-small text-secondary">{t("review.kept")}</p>
            </>
          )}
          {seen === null ? null : (
            <IssueList
              issues={seen.issues.map((issue, i) => <TextView key={i} text={issueText(issue)} />)}
            />
          )}
        </section>
      </div>
    </Dialog>
  )
}
