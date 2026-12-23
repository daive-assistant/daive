import { type AnyCatalog, defineMessages } from "../../i18n/index.ts"
import type { Text } from "../values/Text.ts"
import type { Effects } from "./Action.ts"
import { SessionKindMessages } from "./sessionKind.messages.ts"

/**
 * What the actions folder says, namespace `core.actions`: the words of an action's effects, one
 * set for every page and plugin (`effectsText`). The save-time issue codes of `launchableIssues`
 * are the catalogs below, one per namespace of their code: `core.def`, `core.output`,
 * `core.binding`, `core.placement`, `core.template`.
 */
export const ActionsMessages = defineMessages("core.actions", {
  en: {
    "effects.read": "Read only",
    "effects.local": "Changes local files",
    "effects.external": "Writes outside",
    "effects.readHelp": "Reads without changing anything.",
    "effects.localHelp": "May change files on this machine.",
    "effects.externalHelp": "May act outside this machine: a forge, an API.",
    "output.text": "Text",
  },
})

/** The words of an action's effects, the same on every page and in every plugin. */
export const effectsText = (effects: Effects): Text => ActionsMessages.text(`effects.${effects}`)

/** The help line of an action's effects, for the editors that set them. */
export const effectsHelpText = (effects: Effects): Text =>
  ActionsMessages.text(`effects.${effects}Help`)

/** `core.def.*`: the names and defaults of a definition. */
export const DefIssueMessages = defineMessages("core.def", {
  en: {
    inputNameInvalid:
      "An input name starts with a lower-case letter, then letters, digits or _, and does not start with daive_.",
    inputDuplicate: "Two inputs have this name.",
    outputDuplicate: "Two outputs have this name.",
    defaultInvalid: "The default value does not fit the input's type.",
  },
})

/** `core.output.*`: the form of an action's output. */
export const OutputIssueMessages = defineMessages("core.output", {
  en: {
    fieldsEmpty: "An output made of fields declares at least one field.",
    textShape: "A text output has one field, text, of type Markdown.",
  },
})

/** `core.binding.*`: where a definition plugs in. */
export const BindingIssueMessages = defineMessages("core.binding", {
  en: {
    kindUnknown: (p: { kind: string }) =>
      `No plugin of this project knows the target kind ${p.kind}.`,
    kindDuplicate: (p: { kind: string }) => `Two bindings aim at the kind ${p.kind}.`,
    inputUnknown: (p: { input: string }) => `No input is named ${p.input}.`,
    fieldUnknown: (p: { kind: string; field: string }) =>
      `The kind ${p.kind} has no field ${p.field}.`,
    typeMismatch: (p: { input: string; field: string }) =>
      `The field ${p.field} cannot fill the input ${p.input}: their types differ.`,
    pickNeedsList: (p: { input: string }) =>
      `The input ${p.input} is picked from a list: its field must be a list.`,
    stageUnknown: (p: { stage: string }) => `No stage is named ${p.stage}.`,
    wildcardField: (p: { field: string }) =>
      `A binding on any target reads only the shared fields, not ${p.field}.`,
  },
})

/** `core.placement.*`: where a definition runs. */
export const PlacementIssueMessages = defineMessages("core.placement", {
  en: {
    inputUnknown: (p: { input: string }) =>
      `The placement names the input ${p.input}, which is missing or not text.`,
    whenUnknown: (p: { input: string }) =>
      `The placement depends on the input ${p.input}, which is missing or not a switch.`,
    noWorkspaceKind: "An action of this kind always works in a workspace.",
    noWorkspaceBinding:
      "Working in no workspace is said for the whole action, not for one kind of target.",
    noWorkspaceTarget:
      "It works in no workspace, so it cannot be launched on one: remove this kind from its targets.",
    noWorkspaceRestricted:
      "It works in no workspace, so it cannot be kept to some: remove the workspaces it works in.",
    noWorkspaceSource: (p: { input: string }) =>
      `It works in no workspace, so none can fill the input ${p.input}.`,
    noWorkspaceChecks: "Its checks run in a workspace, and it works in none.",
  },
})

/** `core.template.*`: placeholders of a prompt. */
export const TemplateIssueMessages = defineMessages("core.template", {
  en: {
    unknownInput: (p: { name: string }) =>
      `The instructions quote {{ ${p.name} }}, which is not an input.`,
  },
})

/** Every catalog of the actions folder, the session kind's included, for `coreCatalogs`. */
export const ActionsCatalogs: ReadonlyArray<AnyCatalog> = [
  ActionsMessages,
  DefIssueMessages,
  OutputIssueMessages,
  BindingIssueMessages,
  PlacementIssueMessages,
  TemplateIssueMessages,
  SessionKindMessages,
]
