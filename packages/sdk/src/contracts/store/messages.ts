import { defineMessages } from "../../i18n/index.ts"

/**
 * What the store says, namespace `core.store`: the words of a data source's state, the refusals
 * of its RPCs, and why a plugin's declaration of its store is not one (told on the plugin, whose
 * load it fails).
 */
export const StoreMessages = defineMessages("core.store", {
  en: {
    "state.idle": "Not read yet",
    "state.reading": "Reading",
    "state.ok": "Up to date",
    "state.failing": "Failing",
    unknownSource: "No plugin reads this data source.",
    unknownStore: (p: { owner: string }) => `The plugin ${p.owner} keeps no store.`,
    /** A bug of the plugin: every kind it reads or writes is declared first. */
    undeclaredKind: (p: { owner: string; kind: string }) =>
      `${p.owner} did not declare the kind ${p.kind} in its store.`,
    /** A bug of the plugin: every data source it reads is declared first. */
    undeclaredSource: (p: { owner: string; source: string }) =>
      `${p.owner} did not declare the data source ${p.source} in its store.`,
    "declaration.unreadable":
      "Its store is not declared as one is: kinds and data sources, each by its name.",
    "declaration.name": (p: { name: string }) =>
      `“${p.name}” cannot name a kind or a data source: a lower-case letter, then lower-case letters, digits or _, 40 characters at most.`,
    "declaration.fieldName": (p: { kind: string; name: string }) =>
      `“${p.name}” cannot name a field of ${p.kind}: a lower-case letter, then letters, digits or _, 40 characters at most.`,
    "declaration.unknownRef": (p: { kind: string; field: string; ref: string }) =>
      `The field ${p.field} of ${p.kind} refers to ${p.ref}, which is not a kind of the store.`,
    "declaration.owners": (p: { kind: string }) =>
      `${p.kind} has more than one owner: a kind is owned by one kind at most.`,
    "declaration.ownerOwned": (p: { kind: string; owner: string }) =>
      `${p.kind} is owned by ${p.owner}, which is owned too: ownership has one level.`,
    "declaration.unknownIndex": (p: { kind: string; name: string }) =>
      `The index ${p.name} of ${p.kind} is not one of its fields.`,
    "declaration.lazyIsField": (p: { kind: string; name: string }) =>
      `${p.name} is a field of ${p.kind} already: a value read on demand takes another name.`,
    "declaration.unknownSourceKind": (p: { source: string; kind: string }) =>
      `The data source ${p.source} lists ${p.kind}, which is not a kind of the store.`,
  },
})
