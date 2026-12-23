import {
  fixedControlOf,
  type InputSpec,
  inputOriginOf,
  type Launchable,
  offeredLaunchables,
  parseSubjectKey,
  subjectKey,
  type Value,
  withInput,
  withoutInput,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Field,
  Input,
  RadioGroup,
  Select,
  SkeletonText,
  Switch,
  Textarea,
} from "@daive/sdk/ui"
import { FieldsInput, hrefOf, useKindLook, useSubjectLook } from "@daive/sdk/web"
import { ExternalLink, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { ScheduleMessages } from "../../../messages.ts"
import { NEW_SESSION, type ScheduleDocument } from "../../../shared/document.ts"
import { withAction } from "../../model/editor.ts"
import type { ScheduleWorld } from "../world.ts"
import { CARDS } from "./WhenSection.tsx"

/** What a choice left to its default holds in its select: no choice of an action reads so. */
const BY_DEFAULT = "\u0000default"

/** One input of the action: its value, or what fills it when I leave it empty. */
const ActionInput = ({
  input,
  launchable,
  inputs,
  onChange,
}: {
  readonly input: InputSpec
  readonly launchable: Launchable
  readonly inputs: Readonly<Record<string, Value>>
  /** `undefined`: left to its default again. */
  readonly onChange: (value: Value | undefined) => void
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const label = text(input.label)
  const control = fixedControlOf(input)
  const value = inputs[input.name]
  const { [input.name]: _, ...others } = inputs
  // Where it comes from when I say nothing: the workspace, its default, or nobody.
  const origin = inputOriginOf(input, launchable, [null], others)
  const fallback = input.default
  const empty =
    origin === "target"
      ? t("what.fromWorkspace")
      : typeof fallback === "string" || typeof fallback === "number"
        ? t("what.byDefault", { value: String(fallback) })
        : ""
  const asks = origin === "open" && input.required !== false && value === undefined
  if (control?._tag === "Fields") {
    return (
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        <div className="w-full min-w-0">
          <FieldsInput
            input={input}
            help={input.help}
            value={value ?? fallback}
            onChange={(next) => onChange(next ?? undefined)}
          />
        </div>
        {value === undefined ? (
          <p className={`text-small ${asks ? "text-warning" : "text-tertiary"}`}>
            {asks
              ? t("what.asks")
              : origin === "target"
                ? t("what.fromWorkspace")
                : fallback === undefined
                  ? null
                  : t("what.default")}
          </p>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => onChange(undefined)}>
            {t("what.leaveOut")}
          </Button>
        )}
      </div>
    )
  }
  return (
    <Field
      label={label}
      help={input.help === undefined ? undefined : <TextView text={input.help} />}
      warning={asks ? t("what.asks") : undefined}
    >
      {(ids) => {
        const shared = { id: ids.id, "aria-describedby": ids.describedBy }
        switch (control?._tag) {
          case undefined:
            return <p className="text-small text-tertiary">{t("what.notHere")}</p>
          case "Boolean": {
            const on = value === undefined ? fallback === true : value === true
            return (
              <Switch
                checked={on}
                label={label}
                labelHidden
                description={t(on ? "what.yes" : "what.no")}
                onChange={(next) => onChange(next)}
              />
            )
          }
          case "Choice":
            return (
              <Select<string>
                {...shared}
                className="w-64"
                value={typeof value === "string" ? value : BY_DEFAULT}
                options={[
                  { value: BY_DEFAULT, label: empty === "" ? t("what.default") : empty },
                  ...control.choices.map((choice) => ({ value: choice, label: choice })),
                ]}
                onChange={(next) => onChange(next === BY_DEFAULT ? undefined : next)}
              />
            )
          case "Number":
            return (
              <Input
                {...shared}
                type="number"
                className="w-40"
                placeholder={empty}
                value={typeof value === "number" ? String(value) : ""}
                onChange={(event) =>
                  onChange(event.target.value === "" ? undefined : Number(event.target.value))
                }
              />
            )
          case "Text": {
            const typed = typeof value === "string" ? value : ""
            const say = (next: string) => onChange(next === "" ? undefined : next)
            return control.multiline ? (
              <Textarea
                {...shared}
                placeholder={empty}
                value={typed}
                autosize={{ minRows: 3, maxRows: 12 }}
                onChange={(event) => say(event.target.value)}
              />
            ) : (
              <Input
                {...shared}
                placeholder={empty}
                value={typed}
                onChange={(event) => say(event.target.value)}
              />
            )
          }
        }
      }}
    </Field>
  )
}

/** What a new session says first comes before its options: it is the whole task. */
const inOrder = (inputs: ReadonlyArray<InputSpec>): ReadonlyArray<InputSpec> => [
  ...inputs.filter((one) => one.name === "message"),
  ...inputs.filter((one) => one.name !== "message"),
]

/**
 * What it runs: the kind of action as cards (a session, an agent, a script, a workflow), which one,
 * then the values it starts with. Only what can run in a workspace, or in none, is offered.
 */
export const WhatSection = ({
  document,
  world,
  onChange,
}: {
  readonly document: ScheduleDocument
  readonly world: ScheduleWorld
  readonly onChange: (next: ScheduleDocument) => void
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const kindLookOf = useKindLook()
  const lookOf = useSubjectLook()
  // A kind picked, none of its actions yet.
  const [pickedKind, setPickedKind] = useState<string | null>(null)
  if (world.launchables === null) {
    return (
      <div role="status" aria-label={t("what.loading")}>
        <SkeletonText lines={3} />
      </div>
    )
  }
  const offered = offeredLaunchables(world.launchables, [null])
  if (offered.length === 0) return <p className="text-body text-secondary">{t("what.none")}</p>
  const subject = parseSubjectKey(document.action)
  const kind = subject?.kind ?? pickedKind
  const kinds = [...new Set(offered.map((one) => one.subject.kind))]
  const actions = offered.filter((one) => one.subject.kind === kind)
  const chosen = world.launchableOf(document.action) ?? null
  const pickKind = (next: string) => {
    if (next === kind) return
    setPickedKind(next)
    const [first, ...others] = offered.filter((one) => one.subject.kind === next)
    // A kind with one action is picked with it; a new session is what a session means here.
    const session = offered.find((one) => subjectKey(one.subject) === NEW_SESSION)
    const alone = next === session?.subject.kind ? session : others.length === 0 ? first : undefined
    onChange(
      alone === undefined
        ? { ...document, action: "", inputs: {} }
        : withAction(document, alone.subject),
    )
  }
  const { inputs } = document
  return (
    <>
      <RadioGroup<string>
        variant="cards"
        columns={3}
        className={CARDS}
        aria-label={t("what.kind")}
        value={kind}
        options={kinds.map((one) => {
          const info = world.kinds?.find((known) => known.kind === one)
          return {
            value: one,
            label: info === undefined ? one : text(info.label),
            icon: kindLookOf(one).icon,
          }
        })}
        onChange={pickKind}
      />
      {kind === null ? null : (
        <Field label={t("what.action")} required>
          {(ids) => (
            <Select<string>
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={chosen === null ? null : document.action}
              placeholder={t("what.pick")}
              options={actions.map((one) => ({
                value: subjectKey(one.subject),
                label: text(one.label),
                description: text(one.description),
                icon: lookOf(one.subject).icon,
              }))}
              onChange={(key) => {
                const next = parseSubjectKey(key)
                if (next !== null) onChange(withAction(document, next))
              }}
            />
          )}
        </Field>
      )}
      {document.action !== "" && chosen === null ? (
        <Banner tone="warning" icon={TriangleAlert}>
          {t("what.gone", { action: document.action })}
        </Banner>
      ) : null}
      {chosen === null ? null : (
        <>
          {chosen.issues.length === 0 ? null : (
            <Banner tone="warning" icon={TriangleAlert}>
              {t("what.issues")}
            </Banner>
          )}
          <p className="text-small text-secondary">
            <TextView text={chosen.description} />
            {chosen.editor === undefined ? null : (
              <a
                href={hrefOf(chosen.editor)}
                className="ml-2 inline-flex items-center gap-1 text-accent hover:underline"
              >
                <ExternalLink aria-hidden className="size-3.5" />
                {t("what.open")}
              </a>
            )}
          </p>
          {inOrder(chosen.inputs).map((input) => (
            <ActionInput
              key={`${document.action}:${input.name}`}
              input={input}
              launchable={chosen}
              inputs={inputs}
              onChange={(value) => {
                const next = { subject, inputs }
                onChange({
                  ...document,
                  inputs: (value === undefined
                    ? withoutInput(next, input.name)
                    : withInput(next, input.name, value)
                  ).inputs,
                })
              }}
            />
          ))}
          {document.action === NEW_SESSION && inputs.message === undefined ? (
            <p className="text-small text-warning">{t("what.noMessage")}</p>
          ) : null}
        </>
      )}
    </>
  )
}
