import { ArrowLeft, ArrowRight, Check, TriangleExclamationPoint } from "lucide-react"
import { type ReactNode, type Ref, useCallback, useEffect, useId, useRef, useState } from "react"
import { DocsLink } from "../help/DocsLink.tsx"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { useReducedMotion } from "../internal/useReducedMotion.ts"
import { ComponentsMessages } from "../messages.ts"
import { Button } from "../primitives/Button.tsx"
import {
  FormSection,
  type FormSectionProps,
  type FormSectionStatus,
  issuesOf,
  mergedStatus,
  useSectionDocs,
} from "./FormSection.tsx"
import { EditorLayout } from "./Guided.tsx"

/**
 * A form shown one step at a time, on the blocks of the guided editor: the steps on a line with
 * where each stands, the current one's fields (in `FormSection` cards when it has several groups),
 * Previous and Next, and a last step that sums up. It holds nothing of the form: the page keeps the
 * values and says which step shows (`useWizard`). A step once shown stays mounted, hidden: what its
 * fields hold themselves (a word not added yet, a command that runs) is there when I come back.
 */

/** A group of fields of a step: a card, as `FormSection variant="step"` draws it. */
export type WizardSection = Pick<
  FormSectionProps,
  "id" | "title" | "description" | "icon" | "optional" | "docs" | "help" | "children"
> & { readonly status: FormSectionStatus }

export interface WizardStep<Id extends string = string> {
  readonly id: Id
  /** On the line of steps, on Previous and Next, in the recap; and over a step of several cards. */
  readonly title: string
  /** Under its title; a step of one section says its section's. */
  readonly description?: ReactNode
  /**
   * What it asks. Its status is theirs together. One section alone is the step: its title is the
   * step's, over one card of fields.
   */
  readonly sections?: ReadonlyArray<WizardSection> | undefined
  /** What it shows that is no section, above them: a shortcut that fills the form, a preview. */
  readonly children?: ReactNode
  /** What it holds now, in a few words: its line of the last step's recap. */
  readonly summary?: ReactNode
}

export interface WizardProps<Id extends string = string> {
  /** In order; the last one sums up: it opens on a recap of the others. */
  readonly steps: ReadonlyArray<WizardStep<Id>>
  /** The step shown (`useWizard`'s `current`). */
  readonly current: Id
  readonly onStep: (id: Id) => void
  /**
   * `create`: Next is the main act, and the act that creates belongs to the last step. `edit`:
   * something that exists, saved from any step. Every step is reachable at once in both.
   */
  readonly intent: "create" | "edit"
  /** Beside the form, where there is room: a live preview. Without room, under the recap alone. */
  readonly aside?: ReactNode
  /** What the column's place depends on (`EditorLayout`). */
  readonly responsive?: "viewport" | "container" | undefined
  /**
   * The form's bar. It places `previous` at its start and `next` at its end (`null` when there is
   * none), and offers its act while `acts`: always in `edit`, on the last step in `create`.
   */
  readonly footer: (bar: {
    readonly previous: ReactNode
    readonly next: ReactNode
    readonly acts: boolean
  }) => ReactNode
}

/**
 * A step's number in its circle: a check once complete, a triangle while it has problems, dashed
 * while there is something to fill in.
 */
const StepMarker = ({
  number,
  status,
  current = false,
}: {
  readonly number: number
  readonly status: FormSectionStatus
  readonly current?: boolean
}) => {
  const failing = issuesOf(status) > 0
  return (
    <span
      aria-hidden
      className={cx(
        "flex size-8 shrink-0 items-center justify-center rounded-full border text-small font-semibold tabular-nums",
        "transition-[background-color,border-color,color,box-shadow] duration-fast",
        failing
          ? "border-danger-line bg-danger-soft text-danger"
          : current
            ? "border-transparent bg-accent text-accent-fg"
            : status === "done"
              ? "border-transparent bg-accent-soft text-accent"
              : cx(
                  "bg-raised text-secondary group-hover:text-primary",
                  // To fill in: dashed, where a step I may leave empty has a plain circle.
                  status === "pending"
                    ? "border-2 border-dashed border-strong"
                    : "border-default group-hover:border-strong",
                ),
        current && "ring-4 ring-accent-soft",
      )}
    >
      {failing ? (
        <TriangleExclamationPoint className="size-4" />
      ) : status === "done" && !current ? (
        <Check className="size-4" strokeWidth={2.5} />
      ) : (
        number
      )}
    </span>
  )
}

interface Standing<Id extends string> {
  readonly step: WizardStep<Id>
  readonly status: FormSectionStatus
}

/** The steps on a line, each a button; a narrow place shows the title of the current one alone. */
const StepLine = <Id extends string>({
  standings,
  current,
  onStep,
}: {
  readonly standings: ReadonlyArray<Standing<Id>>
  readonly current: Id
  readonly onStep: (id: Id) => void
}) => {
  const t = useT(ComponentsMessages)
  return (
    <nav aria-label={t("steps")} className="@container">
      <ol className="flex">
        {standings.map(({ step, status }, index) => {
          const here = step.id === current
          const issues = issuesOf(status)
          const before = standings[index - 1]
          return (
            <li key={step.id} className="relative min-w-0 flex-1">
              {before === undefined ? null : (
                <span
                  aria-hidden
                  className={cx(
                    "absolute top-5 right-[calc(50%+1.5rem)] left-[calc(-50%+1.5rem)] border-t-2 transition-colors duration-fast",
                    before.status === "done" ? "border-accent/40" : "border-default",
                  )}
                />
              )}
              <button
                type="button"
                aria-current={here ? "step" : undefined}
                onClick={() => onStep(step.id)}
                className={cx(
                  "group relative mx-auto flex w-fit max-w-full flex-col items-center gap-2 rounded-xl p-1 @[640px]:px-2",
                  focusRing,
                )}
              >
                <StepMarker number={index + 1} status={status} current={here} />
                <span
                  className={cx(
                    "flex-col items-center text-center",
                    here
                      ? "flex whitespace-nowrap @[640px]:whitespace-normal"
                      : "sr-only @[640px]:not-sr-only @[640px]:flex",
                  )}
                >
                  <span
                    className={cx(
                      "text-[13px] leading-5 transition-colors duration-fast",
                      here
                        ? "font-semibold text-primary"
                        : "font-medium text-secondary group-hover:text-primary",
                    )}
                  >
                    {step.title}
                  </span>{" "}
                  {issues > 0 ? (
                    <span className="text-caption font-medium text-danger">
                      {t("issues", { n: issues })}
                    </span>
                  ) : status === "pending" ? (
                    <span className="text-caption text-tertiary">{t("toFill")}</span>
                  ) : status === "done" ? (
                    <span className="sr-only">{t("sectionDone")}</span>
                  ) : null}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/** The last step's recap: each other step with what it holds, or what it still lacks. */
const StepRecap = <Id extends string>({
  standings,
  onStep,
}: {
  readonly standings: ReadonlyArray<Standing<Id>>
  readonly onStep: (id: Id) => void
}) => {
  const t = useT(ComponentsMessages)
  return (
    <ol className="flex flex-col divide-y divide-subtle rounded-2xl border border-default bg-raised shadow-xs">
      {standings.map(({ step, status }, index) => {
        const issues = issuesOf(status)
        const left = issues > 0 || status === "pending"
        return (
          <li key={step.id} className="flex items-center gap-4 px-5 py-4">
            <StepMarker number={index + 1} status={status} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 text-heading text-primary">
                {step.title}
                {issues > 0 ? (
                  <span className="text-small font-medium text-danger">
                    {t("issues", { n: issues })}
                  </span>
                ) : left ? (
                  <span className="text-small font-medium text-waiting">{t("sectionPending")}</span>
                ) : null}
              </p>
              {step.summary === undefined || step.summary === null ? null : (
                <div className="mt-0.5 line-clamp-2 text-body break-words text-secondary">
                  {step.summary}
                </div>
              )}
            </div>
            <Button
              size="sm"
              variant={left ? "secondary" : "ghost"}
              aria-label={t("editStepOf", { title: step.title })}
              onClick={() => onStep(step.id)}
            >
              {t("editStep")}
            </Button>
          </li>
        )
      })}
    </ol>
  )
}

/** A step: its place, its title, then its fields. Hidden, it keeps what its fields hold. */
const StepBody = <Id extends string>({
  step,
  shown,
  place,
  heading,
  recap,
  below,
}: {
  readonly step: WizardStep<Id>
  readonly shown: boolean
  /** "Step 2 of 5". */
  readonly place: string
  readonly heading: Ref<HTMLHeadingElement> | undefined
  readonly recap: ReactNode
  readonly below: ReactNode
}) => {
  const t = useT(ComponentsMessages)
  const titleId = useId()
  const placeId = useId()
  const sections = step.sections ?? []
  const [only] = sections
  const alone = sections.length === 1 ? only : undefined
  const docs = useSectionDocs(alone?.docs)
  const title = alone?.title ?? step.title
  const description = alone === undefined ? step.description : alone.description
  return (
    <section
      aria-labelledby={titleId}
      aria-describedby={placeId}
      data-wizard-step={step.id}
      hidden={!shown}
      className="flex min-w-0 flex-col gap-5 motion-safe:animate-fade-in"
    >
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p id={placeId} className="text-small font-medium text-accent tabular-nums">
            {place}
          </p>
          <h2
            id={titleId}
            ref={heading}
            tabIndex={-1}
            // It takes the focus only as its step shows, to be read: nothing to press, so no ring.
            className="mt-1 flex flex-wrap items-baseline gap-x-2 text-display-sm text-primary outline-none"
          >
            {title}
            {alone?.optional === true ? (
              <span className="text-small font-normal tracking-normal text-tertiary">
                {t("optional")}
              </span>
            ) : null}
          </h2>
          {description === undefined && alone?.help === undefined ? null : (
            <p className="mt-1 text-body text-secondary">
              {description}
              {alone?.help === undefined ? null : (
                <>
                  {" "}
                  <DocsLink variant="text" href={alone.help} />
                </>
              )}
            </p>
          )}
        </div>
        {docs.toggle}
      </header>
      {docs.panel}
      {recap}
      {step.children}
      {alone === undefined ? (
        sections.map((section) => (
          <FormSection key={section.id} {...section} variant="step" level={3} />
        ))
      ) : (
        <div
          id={alone.id}
          data-issues={issuesOf(alone.status) > 0 ? "" : undefined}
          className={cx(
            "flex min-w-0 scroll-mt-6 flex-col gap-4 rounded-2xl border bg-raised p-6 shadow-xs transition-colors duration-fast",
            issuesOf(alone.status) > 0 ? "border-danger-line" : "border-default",
          )}
        >
          {alone.children}
        </div>
      )}
      {below}
    </section>
  )
}

export const Wizard = <Id extends string>({
  steps,
  current,
  onStep,
  intent,
  aside,
  responsive,
  footer,
}: WizardProps<Id>) => {
  const t = useT(ComponentsMessages)
  const top = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const at = Math.max(
    0,
    steps.findIndex((one) => one.id === current),
  )
  const step = steps[at]

  // Another step: the focus goes to its title, the line of steps back in sight above it.
  const shown = useRef(step?.id)
  useEffect(() => {
    if (shown.current === step?.id) return
    shown.current = step?.id
    top.current?.scrollIntoView({ block: "nearest" })
    heading.current?.focus({ preventScroll: true })
  }, [step?.id])

  const [visited, setVisited] = useState<ReadonlySet<Id>>(new Set())
  if (step === undefined) return null
  if (!visited.has(step.id)) setVisited(new Set([...visited, step.id]))
  const previous = steps[at - 1]
  const next = steps[at + 1]
  const last = next === undefined
  const standings = steps.map((one) => ({
    step: one,
    status: mergedStatus((one.sections ?? []).map((section) => section.status)),
  }))
  return (
    <div className="flex w-full max-w-[1200px] min-w-0 flex-col gap-8">
      <div ref={top} className="scroll-mt-24">
        <StepLine standings={standings} current={step.id} onStep={onStep} />
      </div>
      <EditorLayout responsive={responsive} aside={aside}>
        {steps.map((one, index) => {
          const shown = one.id === step.id
          if (!shown && !visited.has(one.id)) return null
          const summing = shown && last
          return (
            <StepBody
              key={one.id}
              step={one}
              shown={shown}
              place={t("stepOf", { n: index + 1, total: steps.length })}
              heading={shown ? heading : undefined}
              recap={
                summing ? <StepRecap standings={standings.slice(0, -1)} onStep={onStep} /> : null
              }
              below={
                // The column shows it already where there is room for one (`EditorLayout`).
                summing && aside !== undefined ? (
                  <div
                    className={cx(
                      "flex flex-col gap-4",
                      responsive === "container" ? "@[1100px]:hidden" : "xl:hidden",
                    )}
                  >
                    {aside}
                  </div>
                ) : null
              }
            />
          )
        })}
        {footer({
          previous:
            previous === undefined ? null : (
              <Button
                variant="ghost"
                icon={ArrowLeft}
                aria-label={t("previousStepTo", { title: previous.title })}
                onClick={() => onStep(previous.id)}
              >
                {t("previousStep")}
              </Button>
            ),
          next:
            next === undefined ? null : (
              <Button
                variant={intent === "create" ? "primary" : "secondary"}
                iconEnd={ArrowRight}
                aria-label={t("nextStepTo", { title: next.title })}
                onClick={() => onStep(next.id)}
              >
                {t("nextStep")}
              </Button>
            ),
          acts: intent === "edit" || last,
        })}
      </EditorLayout>
    </div>
  )
}

const keyOf = (keptAs: string) => `daive.wizard.${keptAs}`

const readStep = (keptAs: string | null): string | null => {
  if (keptAs === null) return null
  try {
    return sessionStorage.getItem(keyOf(keptAs))
  } catch {
    return null
  }
}

const writeStep = (keptAs: string | null, step: string | null) => {
  if (keptAs === null) return
  try {
    if (step === null) sessionStorage.removeItem(keyOf(keptAs))
    else sessionStorage.setItem(keyOf(keptAs), step)
  } catch {
    // A browser that keeps nothing: a reload starts at the first step.
  }
}

/** What to look for in what an issue points at, to put the focus in it: a field, else a button. */
const FIELDS =
  "input:not([type=hidden], :disabled), textarea, select, [role=combobox], [role=radio]"
const CONTROLS = "button, [tabindex]"

export interface WizardControl<Id extends string> {
  readonly current: Id
  readonly onStep: (id: Id) => void
  /**
   * Shows `step`, then scrolls to the first of `selectors` found in it and puts the focus in its
   * field: where a problem is. Without one that matches, the step's title has the focus.
   */
  readonly reveal: (step: Id, ...selectors: ReadonlyArray<string>) => void
  /** The next visit starts at the first step: what the form held is saved. */
  readonly forget: () => void
}

/**
 * The step a `Wizard` shows. `ids`: its steps, in order; it starts at the first one, and goes back
 * there when the one shown is no more. `keptAs` names what the form is about, for the browser tab
 * to find its step again after a reload or another page, until `forget`: a draft. `null` for what
 * exists, which opens at its first step at each visit, and for a page that keeps nothing.
 */
export const useWizard = <Id extends string>(
  ids: readonly [Id, ...ReadonlyArray<Id>],
  keptAs: string | null,
): WizardControl<Id> => {
  const reduced = useReducedMotion()
  const [step, setStep] = useState<string | null>(() => readStep(keptAs))
  const [sought, setSought] = useState<{
    readonly step: Id
    readonly selectors: ReadonlyArray<string>
  } | null>(null)
  const onStep = useCallback(
    (id: Id) => {
      setStep(id)
      writeStep(keptAs, id)
    },
    [keptAs],
  )
  // Once the step is shown, after the `Wizard` below gave the focus to its title.
  useEffect(() => {
    if (sought === null) return
    const shown = document.querySelector(`[data-wizard-step="${CSS.escape(sought.step)}"]`)
    const found = sought.selectors
      .map((selector) => shown?.querySelector<HTMLElement>(selector) ?? null)
      .find((element) => element !== null)
    if (found == null) return
    found.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" })
    const control = found.matches(FIELDS)
      ? found
      : (found.querySelector<HTMLElement>(FIELDS) ?? found.querySelector<HTMLElement>(CONTROLS))
    control?.focus({ preventScroll: true })
  }, [sought])
  return {
    current: ids.find((id) => id === step) ?? ids[0],
    onStep,
    reveal: useCallback(
      (id, ...selectors) => {
        onStep(id)
        setSought({ step: id, selectors })
      },
      [onStep],
    ),
    forget: useCallback(() => writeStep(keptAs, null), [keptAs]),
  }
}
