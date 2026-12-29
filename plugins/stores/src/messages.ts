import { defineMessages } from "@daive/sdk/i18n"

/** "Contact" inside a sentence: "contact"; an acronym stays as it is. */
const inside = (name: string): string =>
  /^\p{Lu}\p{Ll}/u.test(name) ? `${name.charAt(0).toLowerCase()}${name.slice(1)}` : name

/** The sentences of the Stores plugin. */
export const StoresMessages = defineMessages("stores", {
  en: {
    "issue.name": "A name is lower case words joined by _, 32 characters at most.",
    "issue.unreadable": (p: { reason: string }) => `This file does not read: ${p.reason}`,
    "issue.title": "A store needs a name.",
    "issue.schemaEmpty": "Pick the schema of its items.",
    "issue.schema": (p: { name: string }) =>
      `The schema ${p.name} is not there, or is not an object with fields.`,
    "issue.index": (p: { field: string }) =>
      `${p.field} holds a long text or an object: it cannot be a filter.`,
    "issue.field": (p: { field: string }) => `The schema has no field ${p.field}.`,

    "refused.unknown": (p: { name: string }) => `No store is named ${p.name}.`,
    "refused.closed": (p: { name: string }) => `The store ${p.name} does not open.`,
    "refused.issues": "This store cannot be saved as it is.",
    "refused.taken": (p: { name: string }) => `A store is already named ${p.name}.`,
    "refused.changed":
      "This store changed since I opened it: I reload the page to see it as it is.",
    "refused.write": (p: { reason: string }) => `The file was not written: ${p.reason}`,
    "refused.filter": (p: { field: string }) =>
      `${p.field} is not an index of this store: it cannot be filtered by.`,
    "refused.itemUnknown": (p: { id: string }) => `This store has no item ${p.id}.`,
    "refused.itemChanged":
      "This item changed since I opened it. I copy what I typed, then reload the page.",
    "refused.item": "This item does not fit its schema.",
    "refused.key": (p: { field: string; key: string }) =>
      `Another item already has ${p.key} as its ${inside(p.field)}, the key of the schema.`,
    "refused.target": (p: { text: string }) =>
      `“${p.text}” names no target of the right kind, or several.`,

    "event.added": "An item was added to a store",
    "event.changed": "An item of a store changed",
    "event.removed": "An item of a store was deleted",

    "fn.search": "Words",
    "fn.searchHelp": "An item must hold them all, whatever the field.",
    "fn.where": "Where",
    "fn.whereHelp": "The value each of these fields must hold.",
    "fn.from": "From",
    "fn.fromHelp": "The least each of these fields may hold.",
    "fn.to": "To",
    "fn.toHelp": "The most each of these fields may hold.",
    "fn.offset": "Skip",
    "fn.offsetHelp": "How many items to skip.",
    "fn.limit": "At most",
    "fn.limitHelp": (p: { n: number }) => `How many items to give: ${p.n} at most.`,
    "fn.total": "Total",
    "fn.id": "Id",
    "fn.values": "Values",
    "fn.list": (p: { title: string }) => `List ${p.title}`,
    "fn.get": (p: { name: string }) => `Read: ${p.name}`,
    "fn.add": (p: { name: string }) => `Add: ${p.name}`,
    "fn.update": (p: { name: string }) => `Change: ${p.name}`,
    "fn.remove": (p: { name: string }) => `Delete: ${p.name}`,

    "card.add": (p: { name: string }) => `Add to my store: ${p.name}`,
    "card.update": (p: { name: string }) => `Change in my store: ${p.name}`,
    "card.remove": (p: { name: string }) => `Delete from my store, for good: ${p.name}`,
    "card.allow": "Allow",

    "permissions.label": "Stores",
    "permissions.help": "What Claude changes in my stores, in a session.",
    "permissions.add": "Adds an item",
    "permissions.update": "Changes an item",
    "permissions.remove": "Deletes an item, for good",

    "tool.list": "Lists my stores",
    "tool.find": "Finds items of a store",
    "tool.add": "Adds an item to a store",
    "tool.update": "Changes an item of a store",
    "tool.remove": "Deletes an item of a store",

    "nav.all": "All stores",
    "nav.create": "Create a store",

    "page.loading": "Reading my stores",
    "page.back": "All my stores",
    "page.notFound": "No such store",
    "page.notFoundHelp": "It was deleted, or its file has another name.",

    "list.title": "Stores",
    "list.about":
      "What I keep in Daive: items shaped by one of my schemas, listed, filtered and edited.",
    "list.create": "New store",
    "list.empty": "No store yet",
    "list.emptyHelp":
      "I pick a schema, and I get a list, a form and a page for its items. My scripts, my workflows and Claude can use them too.",
    "list.error": "My stores could not be read",
    "list.actions": (p: { name: string }) => `Actions of ${p.name}`,
    "list.actionsColumn": "Actions",
    "list.search": "Search",
    "list.select": (p: { name: string }) => `Select ${p.name}`,
    "list.selectAll": "Select every item shown",
    "list.selected": (p: { n: number }) =>
      p.n === 1 ? "1 item selected" : `${p.n} items selected`,
    "list.unselect": "Clear the selection",
    "list.nothing": "Nothing matches",
    "list.pages": "Pages of the list",
    "list.range": (p: { from: number; to: number; total: number }) =>
      `${p.from}–${p.to} of ${p.total}`,
    "list.previous": "Previous",
    "list.next": "Next",
    "list.total": (p: { n: number; all: number }) =>
      p.n < p.all ? `${p.n} of ${p.all} items` : p.n === 1 ? "1 item" : `${p.n} items`,
    "list.layout": "Shown as",
    "list.table": "Table",
    "list.cards": "Cards",
    "list.columns": "Fields shown",
    "list.addColumn": "Add a field",
    "list.removeColumn": (p: { name: string }) => `Take out ${p.name}`,
    "list.noColumn": "The title alone shows.",

    "filter.between": (p: { from: string; to: string }) => `${p.from} – ${p.to}`,
    "filter.from": (p: { from: string }) => `from ${p.from}`,
    "filter.to": (p: { to: string }) => `up to ${p.to}`,
    "filter.least": "From",
    "filter.most": "Up to",
    "filter.clearOne": "Clear",
    "filter.clear": "Clear the filters",
    "filter.unfit": "To mend",

    "sort.label": "Order",
    "sort.default": "Order at first",
    "sort.direction": "Direction",
    "sort.ascending": "Ascending",
    "sort.descending": "Descending",
    "sort.changed": "Last changed",
    "sort.created": "Last added",
    "sort.up": (p: { field: string }) => `${p.field}, ascending`,
    "sort.down": (p: { field: string }) => `${p.field}, descending`,

    "store.kind": "Store",
    "store.count": (p: { n: number }) =>
      p.n === 0 ? "No item" : p.n === 1 ? "1 item" : `${p.n} items`,
    "store.customize": "Customize",
    "store.empty": "Nothing here yet",
    "store.emptyHelp": "I add the first item, or I ask Claude to do it in a session.",
    "store.error": "This store could not be read",
    "store.broken": "This store does not open",
    "store.kept": (p: { n: number }) =>
      p.n === 1 ? "Its item is still there." : `Its ${p.n} items are still there.`,

    "item.new": (p: { name: string }) => `New ${inside(p.name)}`,
    "item.add": "Add",
    "item.open": "Open",
    "item.edit": "Edit",
    "item.editing": (p: { name: string }) => `Edit ${p.name}`,
    "item.added": (p: { name: string }) => `The ${inside(p.name)} is added`,
    "item.saved": (p: { name: string }) => `The ${inside(p.name)} is saved`,
    "item.notFound": "No such item",
    "item.notFoundHelp": "It was deleted from this store, or it is on another machine.",
    "item.unfit": "Some values do not fit the schema",
    "item.createdAt": "Added",
    "item.updatedAt": "Changed",
    "item.id": "Id",
    "item.outside": "May hold text from outside",
    "item.outsideHelp":
      "A script wrote it, or a session that had read something someone else may have written.",

    "value.yes": "Yes",
    "value.no": "No",

    "form.none": "None",
    "form.file": "A file is set by a script, not in this form.",

    "fields.schema": "Schema",
    "fields.schemaHelp": "The fields of an item. Any object of Tooling › Schemas will do.",
    "fields.schemaHolds": (p: { fields: string; more: number }) =>
      p.more === 0 ? `Its fields: ${p.fields}.` : `Its fields: ${p.fields} and ${p.more} more.`,
    "fields.schemaPick": "Pick a schema",
    "fields.schemaNone": "No schema has this name.",
    "fields.schemaNew": "New schema",
    "fields.title": "Name",
    "fields.titleExample": "Contacts",
    "fields.singular": "One item is called",
    "fields.singularHelp": "On its buttons and its cards.",
    "fields.singularExample": "Contact",
    "fields.description": "Description",
    "fields.descriptionExample": "The people I work with",
    "fields.icon": "Icon",
    "fields.color": "Color",
    "fields.name": "File name",
    "fields.nameHelp": (p: { name: string }) =>
      `Kept in stores/${p.name}.json. It is also its name in my scripts, and it does not change afterwards.`,
    "fields.indexes": "Filters",
    "fields.indexesHelp": "The indexes of the store: my scripts and Claude filter by them too.",
    "fields.titleField": "Title of an item",
    "fields.titleFieldHelp": "The field an item is called by, everywhere in Daive.",

    "create.title": "New store",
    "create.about":
      "A schema and a name are enough. I arrange the list, the form and the page later.",
    "create.do": "Create",
    "create.done": (p: { name: string }) => `${p.name} is ready`,
    "create.noSchema": "A store needs a schema",
    "create.noSchemaHelp":
      "A schema says which fields an item has. I create one that is an object, then I come back.",

    "settings.title": (p: { name: string }) => `Customize ${p.name}`,
    "settings.tabs": "What I customize",
    "settings.general": "General",
    "settings.list": "List",
    "settings.form": "Form",
    "settings.page": "Page",
    "settings.otherSchema": (p: { n: number }) =>
      `${p.n === 1 ? "The item" : `The ${p.n} items`} of this store keep their values. Those that do not fit the new schema are listed as to mend.`,
    "settings.files": "Its file",
    "settings.filesHelp":
      "How the store is set goes with the project, in git. Its items stay on this machine.",

    "arrange.addInside": "Add a field of an object or a relation",
    "arrange.automatic": "Follows the schema by itself, until I change something here.",
    "arrange.mine": "Arranged by me.",
    "arrange.reset": "Follow the schema again",
    "arrange.section": (p: { n: number }) => `Section ${p.n}`,
    "arrange.title": (p: { name: string }) => `Title of ${p.name}`,
    "arrange.untitled": "No title",
    "arrange.description": (p: { name: string }) => `Description of ${p.name}`,
    "arrange.noDescription": "No description",
    "arrange.actions": (p: { name: string }) => `Actions of ${p.name}`,
    "arrange.fieldActions": (p: { name: string }) => `Actions of the field ${p.name}`,
    "arrange.up": "Move up",
    "arrange.down": "Move down",
    "arrange.remove": "Delete the section",
    "arrange.removeKept": "It holds a field every item must have.",
    "arrange.aside": "In the column on the right",
    "arrange.empty": "No field here: I move one from its menu, or add a hidden one below.",
    "arrange.half": "Half a line",
    "arrange.halfBadge": "½ line",
    "arrange.whole": "A whole line",
    "arrange.moveTo": (p: { name: string }) => `Move to ${p.name}`,
    "arrange.hide": "Hide",
    "arrange.add": "Add a section",
    "arrange.hidden": "Hidden fields",
    "arrange.hiddenHelp": "They keep their values. I click one to show it.",

    "preview.title": "Preview",
    "preview.mine": "On my items",
    "preview.example": "On a made-up item",

    "save.do": "Save",
    "save.saved": (p: { name: string }) => `Saved: ${p.name}`,

    "delete.confirm": "Delete",
    "delete.failed": "Nothing was deleted",
    "delete.store": (p: { name: string }) => `Delete ${p.name}?`,
    "delete.storeBody": (p: { n: number }) =>
      p.n === 0
        ? "Its file goes away. It holds no item."
        : `Its file goes away, and ${p.n === 1 ? "the item it holds" : `the ${p.n} items it holds`} with it, for good.`,
    "delete.storeConfirm": "Delete the store",
    "delete.item": (p: { name: string }) => `Delete ${p.name}?`,
    "delete.items": (p: { n: number }) => `Delete ${p.n} items?`,
    "delete.itemsBody": "It is for good: nothing keeps a copy.",
  },
})

/** The catalogs the web registers when it loads the plugin. */
export default [StoresMessages]
