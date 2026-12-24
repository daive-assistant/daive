import {
  CORE_RULES_OWNER,
  CORE_SOURCE,
  DaveMessages,
  DEFAULT_LATE,
  EMPTY_SPACE_DRAFT,
  Gather,
  LatePolicy,
  literal,
  newDraftId,
  type PluginSettingsState,
  parseSubjectKey,
  Refused,
  RuleScalar,
  type RuleSpec,
  ruleKeyOf,
  SpaceFollow,
  schemaOfType,
  subjectKey,
  type Text,
  Value,
  When,
} from "@daive/sdk/contracts"
import { OperationFailed, sessionTool } from "@daive/sdk/server"
import { Clock, Effect, Layer, Option, Random, Schema, Stream } from "effect"
import { Catalog } from "../catalog/index.ts"
import {
  type Change,
  coreTool,
  DAVE_TOOLS,
  linkOf,
  onlyDave,
  pluginChanges,
  preferenceChanges,
} from "../dave/index.ts"
import { EventKinds } from "../events/index.ts"
import { englishReader } from "../runs/index.ts"
import { ToolRegistry } from "../sessions/index.ts"
import { PluginSettingsTabs, Preferences } from "../settings/index.ts"
import { SpaceDrafts } from "../spaces/index.ts"
import { Rules, rulePageOf, TriggerEngine } from "../triggers/index.ts"
import { Workspaces } from "../workspaces/index.ts"

/** How many kinds of event one call lists at most. */
const EVENTS_AT_MOST = 40

const t = DaveMessages.text

const Automation = Schema.Struct({
  id: Schema.optionalKey(
    Schema.String.annotate({
      description: `The one to change, as ${DAVE_TOOLS.automations} gives it. Left out: a new one.`,
    }),
  ),
  name: Schema.String.annotate({ description: "Its name, in the person's language." }),
  enabled: Schema.optionalKey(Schema.Boolean),
  action: Schema.String.annotate({
    description: 'What it launches, as core_find_actions names it: "workflow:review".',
  }),
  inputs: Schema.optionalKey(Schema.Record(Schema.String, Value)),
  on: Schema.optionalKey(
    Schema.Array(Schema.String).annotate({
      description: `The events it starts on, by their whole names (${DAVE_TOOLS.events}). Left out with "schedule".`,
    }),
  ),
  where: Schema.optionalKey(
    Schema.Record(Schema.String, RuleScalar).annotate({
      description: "Fields of the event's data and the value each must hold.",
    }),
  ),
  inputsFrom: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.String).annotate({
      description: "Inputs taken from the event: the name of a field of its data, by input name.",
    }),
  ),
  workspace: Schema.optionalKey(
    Schema.String.annotate({
      description: `Where it runs when its event has no target, and for one on a schedule: a workspace's id, as ${DAVE_TOOLS.automations} lists them.`,
    }),
  ),
  schedule: Schema.optionalKey(
    Schema.Struct({ when: When, late: Schema.optionalKey(LatePolicy) }).annotate({
      description: "Starts at a time instead of on an event.",
    }),
  ),
  gather: Schema.optionalKey(
    Schema.NullOr(Gather).annotate({
      description:
        "Starts once for a burst of its events on a target: after quietMs without any, atMostMs after the first at the latest (10 seconds to 1 hour each). null: once per event. Not with a schedule.",
    }),
  ),
  perDay: Schema.optionalKey(
    Schema.NullOr(Schema.Int).annotate({
      description:
        "How many times a day it may start, in place of the person's common cap. null: the common one. Not with a schedule.",
    }),
  ),
  quiet: Schema.optionalKey(
    Schema.Boolean.annotate({ description: "Its runs that end well notify nothing." }),
  ),
})
type Automation = typeof Automation.Type

/** An address, a list, a number as one line of a card. */
const shown = (value: Value | null): Text =>
  value === null
    ? t("card.unset")
    : literal(typeof value === "string" ? value : JSON.stringify(value))

/**
 * Dave's tools on what is not a file of mine: my settings and my plugins', my automations, a space
 * to prepare. It reads them at once; every change is a card with exactly what changes. Never a
 * secret, nor whom I trust, nor the mode Claude works in, nor whether an automation starts alone:
 * those stay mine, on their own pages.
 */
export const DaveTools = Layer.effectDiscard(
  Effect.gen(function* () {
    const registry = yield* ToolRegistry
    const preferences = yield* Preferences
    const tabs = yield* PluginSettingsTabs
    const rules = yield* Rules
    const engine = yield* TriggerEngine
    const kinds = yield* EventKinds
    const workspaces = yield* Workspaces
    const drafts = yield* SpaceDrafts
    const catalog = yield* Catalog
    const { englishOf, issueEnglish } = englishReader()

    const newId = Effect.map(Effect.all([Clock.currentTimeMillis, Random.next]), ([now, random]) =>
      newDraftId(now, random),
    )

    /** A refusal as the model reads it, with the problem of each field. */
    const told = ({ message, issues }: Refused) => ({
      message: [
        englishOf(message),
        ...(issues ?? []).map((one) => `${one.at ?? "?"}: ${issueEnglish(one)}`),
      ].join("\n"),
    })
    /** The same, on a card that cannot be drawn. */
    const undrawn = (refused: Refused) =>
      new OperationFailed({ message: refused.message, reason: told(refused).message })

    const tabOf = (plugin: string) =>
      Effect.flatMap(
        Stream.runHead(tabs.changes),
        (all): Effect.Effect<PluginSettingsState, Refused> => {
          const found = Option.getOrElse(all, () => []).find((one) => one.plugin === plugin)
          return found === undefined
            ? Effect.fail(new Refused({ message: t("refused.plugin", { plugin }) }))
            : Effect.succeed(found)
        },
      )

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.settings,
        label: t("tool.settings"),
        description: `The person's settings: Daive's own ("daive") and each plugin's, with what each field is, its value, whether the project fixes it, and what is wrong. A secret is only said to be set or not. Reads only.`,
        parameters: Schema.Struct({
          plugin: Schema.optionalKey(
            Schema.String.annotate({ description: "One plugin's alone, by its id." }),
          ),
        }),
        refuse: onlyDave,
        handler: ({ plugin }) =>
          Effect.gen(function* () {
            const all = Option.getOrElse(yield* Stream.runHead(tabs.changes), () => [])
            const wanted =
              plugin === undefined ? all : [yield* Effect.mapError(tabOf(plugin), told)]
            return {
              ...(plugin === undefined ? { daive: yield* preferences.get } : {}),
              plugins: wanted.map((state) => ({
                plugin: state.plugin,
                page: linkOf(`/settings/plugins/${state.plugin}`),
                fields: state.fields.map((field) => ({
                  name: field.name,
                  type: field.type,
                  label: englishOf(field.label),
                  ...(field.help === undefined ? {} : { help: englishOf(field.help) }),
                  ...(field.type === "select"
                    ? { options: field.options.map((one) => one.value) }
                    : {}),
                  ...(field.type === "secret"
                    ? { secret: state.secrets[field.name]?.state ?? "unset" }
                    : { value: state.values[field.name] ?? null }),
                  ...(state.fixed.includes(field.name) ? { fixedByProject: true } : {}),
                })),
                problems: state.issues.map((one) => `${one.at ?? "?"}: ${issueEnglish(one)}`),
              })),
            }
          }),
      }),
    )

    /** What `values` would change, refused when it touches what only I may, or changes nothing. */
    const changesOf = (plugin: string | undefined, values: Readonly<Record<string, Value>>) =>
      Effect.gen(function* () {
        const tab = plugin === undefined ? null : yield* tabOf(plugin)
        const mine: {
          patch: typeof values
          changes: ReadonlyArray<Change>
          mine: ReadonlyArray<string>
        } =
          tab === null
            ? preferenceChanges(yield* preferences.get, values)
            : { patch: values, ...pluginChanges(tab, values) }
        if (mine.mine.length > 0) {
          return yield* new Refused({
            message: t("refused.settings", { names: mine.mine.join(", ") }),
          })
        }
        if (mine.changes.length === 0) {
          return yield* new Refused({ message: t("refused.nothing") })
        }
        const labelOf = (name: string): Text =>
          tab?.fields.find((field) => field.name === name)?.label ?? literal(name)
        return { ...mine, labelOf }
      })

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.changeSettings,
        label: t("tool.changeSettings"),
        description: `Changes settings of the person: Daive's own without "plugin", else that plugin's. Give only what changes, by the names of ${DAVE_TOOLS.settings}; for Daive's own, by group: {"sessions": {"model": "opus"}}. The person sees each change and says yes or no. Never a secret, a list of trusted sites, what the project fixes, nor the permission mode.`,
        parameters: Schema.Struct({
          plugin: Schema.optionalKey(Schema.String),
          values: Schema.Record(Schema.String, Value),
        }),
        refuse: onlyDave,
        writes: true,
        confirm: {
          preview: ({ plugin, values }) =>
            changesOf(plugin, values).pipe(
              Effect.map(({ changes, labelOf }) => ({
                operation: coreTool(DAVE_TOOLS.changeSettings),
                label: t("card.settings"),
                target: null,
                text: plugin ?? englishOf(t("card.preferences")),
                facts: changes.map(({ name, before, after }) => ({
                  label: labelOf(name),
                  value: englishOf(
                    t("card.change", {
                      before: englishOf(shown(before)),
                      after: englishOf(shown(after)),
                    }),
                  ),
                })),
              })),
              Effect.mapError(undrawn),
            ),
        },
        handler: ({ plugin, values }) =>
          Effect.gen(function* () {
            const { patch, changes } = yield* changesOf(plugin, values)
            yield* plugin === undefined ? preferences.set(patch) : tabs.save(plugin, patch)
            return { changed: changes.map((one) => one.name) }
          }).pipe(Effect.mapError(told)),
      }),
    )

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.targets,
        label: t("tool.targets"),
        description:
          'The kinds of target things start from (a merge request, an issue, a workspace): without "kind", their names; with one, its fields, its stages, its views, the filters the person made on it, and the operations an agent may be given on it. Reads only.',
        parameters: Schema.Struct({ kind: Schema.optionalKey(Schema.String) }),
        refuse: onlyDave,
        handler: ({ kind }) =>
          Effect.gen(function* () {
            const now = Option.getOrNull(yield* Stream.runHead(catalog.snapshot))
            const all = now?.targetKinds ?? []
            const names = all.map((one) => ({ kind: one.kind, label: englishOf(one.label) }))
            if (kind === undefined) return { kinds: names }
            const found = all.find((one) => one.kind === kind)
            if (found === undefined) {
              return yield* Effect.fail({
                message: `There is no kind "${kind}". Those there are: ${names.map((one) => one.kind).join(", ")}.`,
              })
            }
            return {
              kind: found.kind,
              label: englishOf(found.label),
              hasBranch: found.hasBranch,
              fields: found.fields.map(({ name, type, description }) => ({
                name,
                type,
                description,
              })),
              stages: found.stages.map((one) => ({ id: one.id, rule: englishOf(one.rule) })),
              views: found.views.map((one) => ({ id: one.id, label: englishOf(one.label) })),
              filters: (found.filters ?? []).map((one) => ({
                id: one.id,
                label: englishOf(one.label),
              })),
              operations: (now?.operations ?? [])
                .filter((one) => one.kind === found.kind)
                .map((one) => ({
                  id: one.id,
                  description: one.description,
                  writes: one.effect === "write",
                })),
            }
          }),
      }),
    )

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.events,
        label: t("tool.events"),
        description: `The events an automation can start on, by whole name, with when each happens, what it happens to and its data. ${EVENTS_AT_MOST} at most: narrow with "query". Reads only.`,
        parameters: Schema.Struct({
          query: Schema.optionalKey(
            Schema.String.annotate({ description: "Words of its name or its description." }),
          ),
        }),
        refuse: onlyDave,
        handler: ({ query }) =>
          Effect.map(Stream.runHead(kinds.changes), (held) => {
            const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean)
            const found = Option.getOrElse(held, () => []).filter((kind) => {
              const text = `${kind.name} ${englishOf(kind.label)} ${kind.description}`.toLowerCase()
              return words.every((word) => text.includes(word))
            })
            return {
              total: found.length,
              events: found.slice(0, EVENTS_AT_MOST).map((kind) => ({
                name: kind.name,
                description: kind.description,
                ...(kind.entity === undefined ? {} : { happensTo: kind.entity }),
                data: schemaOfType(kind.data),
              })),
            }
          }),
      }),
    )

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.automations,
        label: t("tool.automations"),
        description:
          'The person\'s automations: what each launches, on which events or when, and whether it is on. Those a plugin keeps say its id as "owner": they are changed from its own files or pages. Also the workspaces, by id. Reads only.',
        parameters: Schema.Struct({}),
        refuse: onlyDave,
        handler: () =>
          Effect.gen(function* () {
            return {
              automations: (yield* rules.list).map((rule) => ({
                id: rule.id,
                owner: rule.owner,
                name: rule.name,
                enabled: rule.enabled,
                action: subjectKey(rule.subject),
                inputs: rule.inputs,
                on: rule.on,
                where: rule.where,
                ...(rule.inputsFrom === undefined ? {} : { inputsFrom: rule.inputsFrom }),
                ...(rule.workspace === undefined ? {} : { workspace: rule.workspace }),
                ...(rule.schedule === undefined ? {} : { schedule: rule.schedule }),
                ...(rule.gather === undefined ? {} : { gather: rule.gather }),
                ...(rule.perDay === undefined ? {} : { perDay: rule.perDay }),
                ...(rule.quiet === undefined ? {} : { quiet: rule.quiet }),
                page: linkOf(rulePageOf(ruleKeyOf(rule))),
              })),
              workspaces: (yield* workspaces.list).map(({ id, name }) => ({ id, name })),
            }
          }),
      }),
    )

    const mineOf = (id: string) =>
      Effect.flatMap(rules.list, (all) => {
        const found = all.find((one) => one.owner === CORE_RULES_OWNER && one.id === id)
        return found === undefined
          ? Effect.fail(new Refused({ message: t("refused.rule") }))
          : Effect.succeed(found)
      })

    /** The rule `given` asks for: what it leaves out of one that is there stays as it was. */
    const specOf = (given: Automation, newId: string) =>
      Effect.gen(function* () {
        const before = given.id === undefined ? null : yield* mineOf(given.id)
        const subject = parseSubjectKey(given.action)
        if (subject === null) {
          return yield* new Refused({ message: t("refused.action", { action: given.action }) })
        }
        const schedule =
          given.schedule === undefined
            ? given.on === undefined
              ? before?.schedule
              : undefined
            : {
                when: given.schedule.when,
                late: given.schedule.late ?? before?.schedule?.late ?? DEFAULT_LATE,
              }
        const inputsFrom = given.inputsFrom ?? before?.inputsFrom
        const workspace = given.workspace ?? before?.workspace
        // `null` takes one off. Neither goes with a time: one given with it is refused by the save.
        const kept = schedule === undefined ? before : null
        const gather = given.gather === undefined ? kept?.gather : (given.gather ?? undefined)
        const perDay = given.perDay === undefined ? kept?.perDay : (given.perDay ?? undefined)
        const quiet = given.quiet ?? before?.quiet
        return {
          id: before?.id ?? newId,
          name: given.name,
          enabled: given.enabled ?? before?.enabled ?? true,
          on: schedule === undefined ? (given.on ?? before?.on ?? []) : [],
          where: schedule === undefined ? (given.where ?? before?.where ?? {}) : {},
          ...(schedule === undefined && given.on === undefined && before?.whereOn !== undefined
            ? { whereOn: before.whereOn }
            : {}),
          subject,
          inputs: given.inputs ?? before?.inputs ?? {},
          ...(schedule !== undefined || inputsFrom === undefined ? {} : { inputsFrom }),
          ...(workspace === undefined ? {} : { workspace }),
          ...(schedule === undefined ? {} : { schedule }),
          ...(gather === undefined ? {} : { gather }),
          ...(perDay === undefined ? {} : { perDay }),
          ...(quiet === undefined ? {} : { quiet }),
        } satisfies RuleSpec
      })

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.saveAutomation,
        label: t("tool.saveAutomation"),
        description:
          "Saves an automation of the person: an action launched when an event happens, or at a time. The person sees it and says yes or no. A new one asks them before each start; only they let it start alone, on the Automations page. For something at a time the person wants with the project, prefer a schedule when there is that kind.",
        parameters: Automation,
        refuse: onlyDave,
        writes: true,
        confirm: {
          preview: (given) =>
            specOf(given, "new").pipe(
              Effect.map((spec) => ({
                operation: coreTool(DAVE_TOOLS.saveAutomation),
                label: t("card.saveAutomation"),
                target: null,
                text: spec.name,
                facts: [
                  { label: t("card.launches"), value: subjectKey(spec.subject) },
                  {
                    label: t("card.on"),
                    value:
                      spec.schedule === undefined
                        ? `${spec.on.join(", ")}${Object.keys(spec.where).length === 0 ? "" : ` ${JSON.stringify(spec.where)}`}`
                        : JSON.stringify(spec.schedule.when),
                  },
                  ...(Object.keys(spec.inputs).length === 0
                    ? []
                    : [{ label: t("card.inputs"), value: JSON.stringify(spec.inputs) }]),
                  ...(spec.gather === undefined
                    ? []
                    : [
                        {
                          label: t("card.gather"),
                          value: englishOf(t("card.gathers", spec.gather)),
                        },
                      ]),
                  ...(spec.perDay === undefined
                    ? []
                    : [{ label: t("card.perDay"), value: String(spec.perDay) }]),
                  ...(spec.quiet === true
                    ? [{ label: t("card.notices"), value: englishOf(t("card.quiet")) }]
                    : []),
                  {
                    label: t("card.state"),
                    value: englishOf(t(spec.enabled ? "card.enabled" : "card.disabled")),
                  },
                  {
                    label: t("card.starts"),
                    value: englishOf(
                      t(given.id === undefined ? "card.startsAsking" : "card.startsAsBefore"),
                    ),
                  },
                ],
              })),
              Effect.mapError(undrawn),
            ),
        },
        handler: (given) =>
          Effect.gen(function* () {
            const id = `r-${yield* newId}`
            const rule = yield* rules.save(CORE_RULES_OWNER, yield* specOf(given, id))
            return { saved: rule.id, page: linkOf(rulePageOf(ruleKeyOf(rule))) }
          }).pipe(Effect.mapError(told)),
      }),
    )

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.removeAutomation,
        label: t("tool.removeAutomation"),
        description:
          "Deletes an automation of the person's own, by its id. The person says yes or no.",
        parameters: Schema.Struct({ id: Schema.String }),
        refuse: onlyDave,
        writes: true,
        confirm: {
          preview: ({ id }) =>
            mineOf(id).pipe(
              Effect.map((rule) => ({
                operation: coreTool(DAVE_TOOLS.removeAutomation),
                label: t("card.removeAutomation"),
                target: null,
                text: rule.name,
                facts: [{ label: t("card.launches"), value: subjectKey(rule.subject) }],
              })),
              Effect.mapError(undrawn),
            ),
        },
        handler: ({ id }) =>
          Effect.gen(function* () {
            yield* mineOf(id)
            yield* rules.remove(CORE_RULES_OWNER, id)
            yield* engine.forget(CORE_RULES_OWNER)
            return { removed: id }
          }).pipe(Effect.mapError(told)),
      }),
    )

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.draftSpace,
        label: t("tool.draftSpace"),
        description:
          'Prepares a space of the Focus mode (one subject: the projects, views, repositories or targets it follows, and its own conversation) as a draft the person opens and creates themselves. Take each "follow" from core_find_follows as it gives it.',
        parameters: Schema.Struct({
          name: Schema.String,
          note: Schema.optionalKey(
            Schema.String.annotate({ description: "What it is about, for its conversation." }),
          ),
          follows: Schema.Array(SpaceFollow),
          message: Schema.optionalKey(
            Schema.String.annotate({
              description: "What its conversation gets first, once the person creates it.",
            }),
          ),
        }),
        refuse: onlyDave,
        handler: ({ name, note, follows, message }) =>
          Effect.gen(function* () {
            const id = yield* newId
            yield* drafts.create(id, {
              ...EMPTY_SPACE_DRAFT,
              name,
              follows,
              ...(note === undefined ? {} : { note }),
              ...(message === undefined ? {} : { message }),
            })
            return { draft: id, page: linkOf(`/focus/drafts/${id}`) }
          }).pipe(Effect.mapError(told)),
      }),
    )
  }),
)
