import { type CatalogSnapshot, textOf } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Checkbox, Dialog, Field, Input } from "@daive/sdk/ui"
import { causeTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { DEFAULT_BUDGET, type WorkflowDocument } from "../../shared/document.ts"
import { askablesOf } from "../../shared/keep.ts"
import type { WorkflowEntry } from "../../shared/rpcs.ts"
import { keepBenchAtom } from "../data/atoms.ts"

/** A workflow's file name made from its label: lower case, digits and dashes. */
export const nameOfLabel = (label: string): string =>
  label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)

export interface KeepDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly bench: string
  readonly document: WorkflowDocument
  readonly catalog: CatalogSnapshot
  /** What it starts from, in words; `null`: no target. */
  readonly startsFrom: string | null
  /** The target the last try ran on, in words. */
  readonly triedOn: string | null
  /** What the last whole try cost; `null` when unknown. */
  readonly lastCostUsd: number | null
  /** Before it is written: what the bench still holds unwritten is written first. */
  readonly before: () => Promise<boolean>
  /** The draft is about to go; `false`: it was not kept. */
  readonly onLeaving: (leaving: boolean) => void
  readonly onKept: (entry: WorkflowEntry) => void
}

/**
 * « Keep it as a workflow », the first `Save`: its name and file, what it starts from, its budget
 * and the values asked each time it is launched. The values I typed are ticked already: they are
 * the ones that change from one time to the next.
 */
export const KeepDialog = ({
  open,
  onOpenChange,
  bench,
  document,
  catalog,
  startsFrom,
  triedOn,
  lastCostUsd,
  before,
  onLeaving,
  onKept,
}: KeepDialogProps) => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const keep = useAtomSet(keepBenchAtom, { mode: "promiseExit" })
  const askables = useMemo(() => askablesOf(document, catalog), [document, catalog])
  const [label, setLabel] = useState(document.label)
  const [name, setName] = useState(nameOfLabel(document.label))
  const [named, setNamed] = useState(false)
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set())
  const [failure, setFailure] = useState<ReactNode>(null)
  const [pending, setPending] = useState(false)
  // Opened again: from what the bench holds now, what I typed ticked.
  useEffect(() => {
    if (!open) return
    setLabel(document.label)
    setName(nameOfLabel(document.label))
    setNamed(false)
    setAsked(
      new Set(askables.filter((one) => one.typed).map((one) => `${one.step}.${one.input.name}`)),
    )
    setFailure(null)
  }, [open, document.label, askables])

  const submit = async () => {
    setPending(true)
    setFailure(null)
    if (!(await before())) {
      setPending(false)
      setFailure(t("bench.writeFailed"))
      return
    }
    const ask = askables
      .filter((one) => asked.has(`${one.step}.${one.input.name}`))
      .map((one) => ({ step: one.step, input: one.input.name }))
    onLeaving(true)
    const exit = await keep({ payload: { id: bench, name, label, ask } })
    setPending(false)
    if (Exit.isFailure(exit)) {
      onLeaving(false)
      setFailure(<TextView text={causeTextOf(exit.cause)} />)
      return
    }
    onKept(exit.value)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("keep.title")}
      size="md"
      footerStatus={failure === null ? null : <span className="text-danger">{failure}</span>}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("keep.cancel")}
          </Button>
          <Button
            variant="primary"
            pending={pending}
            disabled={name === "" || label.trim() === ""}
            shortcut="mod+enter"
            onClick={() => void submit()}
          >
            {t("keep.confirm")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field
          label={t("keep.name")}
          help={<code className="font-mono">{`workflows/${name}.json`}</code>}
        >
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={label}
              autoFocus
              onChange={(event) => {
                setLabel(event.target.value)
                if (!named) setName(nameOfLabel(event.target.value))
              }}
            />
          )}
        </Field>
        <Field label={t("keep.file")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={name}
              onChange={(event) => {
                setNamed(true)
                setName(nameOfLabel(event.target.value))
              }}
            />
          )}
        </Field>
        <p className="text-small text-secondary">
          {t("keep.startsFrom")}{" "}
          <span className="text-primary">{startsFrom ?? t("keep.noTarget")}</span>
          {triedOn === null ? null : <> {t("keep.triedOn", { target: triedOn })}</>}
        </p>
        <p className="text-small text-secondary">
          {t("keep.budget")}{" "}
          <span className="text-primary">
            {t("keep.perRun", { amount: document.budget ?? DEFAULT_BUDGET })}
          </span>
          {lastCostUsd === null ? null : <> {t("keep.lastCost", { amount: lastCostUsd })}</>}
        </p>
        {(document.writes ?? []).length === 0 ? null : (
          <p className="text-small text-secondary">
            {t("keep.allows")} <span className="text-primary">{document.writes?.join(", ")}</span>
          </p>
        )}
        {askables.length === 0 ? null : (
          <section className="flex flex-col gap-2" aria-label={t("keep.askEachTime")}>
            <header className="flex justify-between text-caption font-medium text-tertiary uppercase">
              <span>{t("keep.askEachTime")}</span>
              <span>{t("keep.otherwise")}</span>
            </header>
            {askables.map((one) => {
              const key = `${one.step}.${one.input.name}`
              return (
                <div key={key} className="flex items-center justify-between gap-3">
                  <Checkbox
                    checked={asked.has(key)}
                    onChange={(checked) =>
                      setAsked((now) => {
                        const next = new Set(now)
                        if (checked) next.add(key)
                        else next.delete(key)
                        return next
                      })
                    }
                    label={t("keep.inputOf", { input: text(one.input.label), step: one.stepLabel })}
                  />
                  <span className="truncate text-small text-secondary">
                    {one.value === null ? "—" : textOf(one.value, one.input.type)}
                  </span>
                </div>
              )
            })}
          </section>
        )}
        {/* What Enter in a field presses: a form of two fields needs a button of its own. */}
        <button type="submit" hidden disabled={pending || name === "" || label.trim() === ""} />
      </form>
    </Dialog>
  )
}
