import { defineMessages, type Formatters } from "@daive/sdk/i18n"

const things = (count: number, f: Formatters): string =>
  f.plural(count, { one: "1 thing", other: `${f.number(count)} things` })

/** The sentences of the Knowledge plugin, by who says them. */
export const KnowledgeMessages = defineMessages("knowledge", {
  en: {
    // ——— Both sides ———
    "settings.base": "Neo4j",
    "settings.url": "Address",
    "settings.url.help":
      "Neo4j's HTTP address, not its bolt one: on this machine, or in https elsewhere. I create the database myself.",
    "settings.database": "Database",
    "settings.user": "User",
    "settings.password": "Password",
    "settings.password.help": "Kept in the vault, and sent to this address only.",
    "settings.embeddings": "Search by meaning",
    "settings.embeddingsUrl": "Ollama's address",
    "settings.embeddingsUrl.help":
      "The titles, summaries and texts of the base are sent there to be compared by meaning. Without it, the search goes by words.",
    "settings.embeddingsModel": "Model",
    "settings.embeddingsModel.help":
      "One Ollama already has: `ollama pull embeddinggemma`. Changing it computes the whole base again.",
    "settings.claude": "Claude",
    "settings.writesAlone": "Where Claude writes without asking",
    "settings.writesAlone.help":
      "The address of my Neo4j, so that the agent feeds the base alone. Without it, each of its writes asks me. I can undo any of them.",
    "settings.skipWorkspaces": "Workspaces to leave out",
    "settings.skipWorkspaces.help":
      "By name or by path: what is said in their sessions never reaches the agent.",

    "event.arrived": "Something waits for the knowledge base",

    "ontology.unreadable": (p: { reason: string }) => `This file does not read: ${p.reason}`,
    "ontology.base": "The key of the base is lower case letters, digits and -, 3 to 64 characters.",
    "ontology.tooMany": (p: { max: number }) => `At most ${p.max}.`,
    "ontology.typeName":
      "A type starts with a capital, then letters and digits: Service, MergeRequest.",
    "ontology.relationName": "A relation is capitals, digits and _: AFFECTS, FOUND_IN.",
    "ontology.reservedName": (p: { name: string }) => `${p.name} is a name Daive uses.`,
    "ontology.twice": (p: { name: string }) => `${p.name} is there twice.`,
    "ontology.noDescription": "Say what it is: Claude reads it to put things in the right place.",
    "ontology.fieldName": "A field starts with a letter, then letters, digits and _.",
    "ontology.fieldType":
      "A field is a text, a number, a date, a choice, yes or no, or a list of them.",
    "ontology.fieldsOfTool": "A type that comes from my tools has no field of its own.",
    "ontology.kindTwice": (p: { kind: string }) => `${p.kind} already has a type.`,
    "ontology.noEnds": "A relation goes from at least one type to at least one other.",
    "ontology.unknownType": (p: { name: string }) => `There is no type ${p.name}.`,

    "thing.unknownType": (p: { type: string }) => `The ontology has no type ${p.type}.`,
    "thing.ofTool": (p: { type: string }) =>
      `${p.type} comes from my tools: it is not written here.`,
    "thing.noTitle": "It needs a title.",
    "thing.unknownField": (p: { field: string; type: string }) =>
      `${p.type} has no field ${p.field}.`,
    "thing.missingField": (p: { field: string }) => `${p.field} is missing.`,
    "thing.badField": (p: { field: string }) => `${p.field} is not what the ontology says.`,
    "relation.unknown": (p: { name: string }) => `The ontology has no relation ${p.name}.`,
    "relation.badEnds": (p: { name: string; from: string; to: string }) =>
      `${p.name} does not go from ${p.from} to ${p.to}.`,

    // ——— The server ———
    "refused.unknown": "This thing is no longer in the base.",
    "refused.mine": "I wrote this one: Claude does not change it.",
    "refused.notClaudes": "Claude removes only what it wrote, and nothing I related to it.",
    "refused.tooLong": (p: { max: number }) => `At most ${p.max} characters.`,
    "refused.nameTwice": (p: { name: string }) => `${p.name} names two things here.`,
    "refused.noSuchName": (p: { name: string }) => `Nothing here is called ${p.name}.`,
    "refused.noTypeOfKind": (p: { kind: string }) =>
      `No type of the ontology comes from ${p.kind}.`,
    "refused.targetGone": "My tools no longer show this thing.",
    "refused.summaryOfMine": "Only a thing of my tools takes a summary this way.",
    "refused.toItself": "A thing has no relation to itself.",
    "refused.notWritten": "This does not fit the ontology: nothing was written.",
    "refused.failed": "Neo4j refused this write: nothing changed.",
    "refused.moved": "This changed in Neo4j meanwhile: nothing was written. Try again.",
    "refused.linkedElsewhere":
      "It is related in Neo4j to something Daive did not write: remove that relation there first.",
    "refused.maybeWritten":
      "Neo4j did not answer in time: it may have been written. Look before doing it again.",
    "refused.noBatch": "This write is no longer kept: it cannot be undone.",
    "refused.undoneAlready": "This is already undone.",

    "ontology.none": "There is no ontology yet: describe my types first.",
    "ontology.invalid": "The ontology has problems: fix them first.",
    "ontology.changed": "The ontology changed since I opened it.",
    "ontology.otherBase": "The key of the base cannot change: its things are kept under it.",
    "ontology.notSaved": (p: { reason: string }) => `The ontology is not saved: ${p.reason}`,
    "ontology.badRename": (p: { from: string; to: string }) =>
      `${p.from} cannot be renamed ${p.to}.`,

    "check.connected": (p: { version: string }) => `Connected to Neo4j ${p.version}.`,
    "check.wrongDatabase": "Neo4j answers, but it has no such database.",
    "check.version": "Version",
    "check.edition": "Edition",
    "check.api": "Query API",
    "check.unique": "Each thing is kept once",
    "check.notUnique": "Neo4j refuses the constraint that keeps each thing once",
    "check.compares": "Neo4j compares by meaning",
    "check.notCompares": "This Neo4j does not compare by meaning: it needs 5.18 or later",
    "check.model": "Model",
    "check.noOllama": "Ollama does not answer: the search goes by words",
    "check.noModel": (p: { model: string }) =>
      `Ollama does not have ${p.model}: the search goes by words`,

    "tool.ontology": "Reads what the base holds",
    "tool.search": "Searches the base",
    "tool.around": "Reads a thing of the base",
    "tool.query": "Asks the base in Cypher",
    "tool.remember": "Leaves a note for the base",
    "tool.inbox": "Reads what waits for the base",
    "tool.read_item": "Reads an item that waits",
    "tool.done": "Takes items out of the inbox",
    "tool.in_my_tools": "Lists the things of a tool",
    "tool.write": "Writes in the base",
    "tool.suggest_type": "Suggests a type or a relation",
    "tool.check_ontology": "Checks the ontology",
    "tool.list_kinds": "Lists what my tools hold",

    "agent.write.title": "Write in my knowledge base",
    "agent.write.allow": "Write",
    "agent.write.deny": "Do not write",
    "agent.write.where": "Where",
    "agent.write.from": "Learned from",
    "agent.write.adds": "Things",
    "agent.write.relates": "Relations",
    "agent.write.removes": "Removed",
    "agent.write.outside": "Learned from what anybody may have written",
    "agent.write.refused": "Claude cannot write this in the base.",
    "agent.craft.notRemoved": (p: { reason: string }) =>
      `The ontology was not removed: ${p.reason}`,
    "agent.feeding.noAgent": "This agent no longer exists.",
    "agent.feeding.unfit":
      "This agent cannot feed the base: it needs the tools that read the inbox, write in the base and empty the inbox.",
    "agent.feeding.rule": "Feed the knowledge base",
    "agent.feeding.perDay": (p: { min: number; max: number }) =>
      `Between ${p.min} and ${p.max} times a day.`,

    // ——— The pages ———
    title: "Knowledge",
    subtitle: "What Claude and I know of our work, and how it holds together.",
    add: "Add",
    browser: "Neo4j Browser",
    cancel: "Cancel",
    close: "Close",
    no: "No",
    remove: "Remove",
    removeBody: "Its write stays listed on the first page of the base, where I can undo it.",
    retry: "Try again",
    save: "Save",
    search: "Search what we know",
    yes: "Yes",
    misfit: "No longer fits",
    "names.more": (p: { count: number }, f: Formatters) => `${f.number(p.count)} more`,
    outside: "From outside",
    "settings.open": "Open the settings",

    "by.me": "Written by me",
    "by.claude": "Written by Claude",
    "by.tool": "Comes from my tools",

    "error.home": "The knowledge base cannot be read",
    "error.things": "The things cannot be read",
    "error.thing": "This thing cannot be read",

    "connect.intro":
      "Everything is kept in a Neo4j of my own. Daive creates no database and sends nothing elsewhere.",
    "connect.base": "Have a Neo4j",
    "connect.baseHelp": "One I already have, or a new one on this machine with Docker:",
    "connect.address": "Give its address",
    "connect.addressHelp": (p: { address: string }) =>
      `Its HTTP address, ${p.address} for now, and the name of the database.`,
    "connect.password": "Give its password",
    "connect.passwordHelp": "It goes in the vault. Neither Claude nor the plugin ever reads it.",
    "connect.passwordAdd": "Add the password",
    "connect.waiting": "This page goes on by itself once the base answers.",

    "base.unreachable": (p: { address: string }) => `Neo4j does not answer at ${p.address}`,
    "base.again": "I try again by myself.",

    "describe.title": "Describe what matters",
    "describe.help":
      "A few types of things, such as a decision, a service or a pitfall, and how they relate. Claude then knows what to look for and where to put it.",
    "describe.withClaude": "Create with Claude",
    "describe.myself": "Write it myself",
    "broken.title": "The ontology does not read",
    "broken.help":
      "Nothing is written in the base until its file is right again. Daive never writes over it.",
    "broken.problems": "The ontology has problems",
    "broken.problemsHelp":
      "What the base holds is still there, but nothing of it is read nor written until they are fixed.",
    "broken.fix": "Fix the ontology",

    asks: (p: { address: string }) =>
      `Each write of Claude asks me. To let it write alone, I add ${p.address} to the addresses I trust in the settings.`,
    backup:
      "The base is mine to back up: what I write here lives in Neo4j only, the ontology in the project.",

    "attention.title": "Waits for me",
    "attention.contradictions": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 thing is contradicted",
        other: `${f.number(p.count)} things contradict each other`,
      }),
    "attention.misfits": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 thing no longer fits the ontology",
        other: `${f.number(p.count)} things no longer fit the ontology`,
      }),
    "attention.suggestions": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 suggestion for the ontology",
        other: `${f.number(p.count)} suggestions for the ontology`,
      }),

    "inbox.waiting": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 thing for the agent to read",
        other: `${f.number(p.count)} things for the agent to read`,
      }),
    "inbox.session": "Session that ended",
    "inbox.target": "Closed in my tools",
    "inbox.note": "Note",
    "inbox.skip": (p: { title: string }) => `Leave ${p.title} out`,

    "latest.title": "Latest",
    "empty.title": "Nothing is known yet",
    "empty.help":
      "I write the first things myself, bring some from my tools, or let an agent feed the base after each session.",

    "list.title": "Things",
    "list.see": "See everything",
    "list.types": "Types",
    "list.typeGone": "The ontology no longer has this type",
    "list.contradictions": "Contradictions",
    "list.count": (p: { count: number }, f: Formatters) => things(p.count, f),
    "list.more": "Show more",
    "list.wordsOnly":
      "This search goes by words only: the search by meaning is off, or does not answer.",
    "list.nothing": "Nothing found",
    "list.nothingHere": "Nothing here matches these filters.",
    "list.nothingHelp": "Other words, or fewer filters, may find it.",

    "writes.title": "Latest writes",
    "writes.help": "Each can be undone, whoever made it.",
    "write.untitled": "Relations only",
    "write.counts": (p: { added: number; changed: number; removed: number }, f: Formatters) =>
      f.list(
        [
          p.added === 0 ? null : `${f.number(p.added)} added`,
          p.changed === 0 ? null : `${f.number(p.changed)} changed`,
          p.removed === 0 ? null : `${f.number(p.removed)} removed`,
        ].filter((one) => one !== null),
      ),
    "write.undone": "Undone",
    "write.undo": "Undo",
    "write.undoOne": "Undo this write",
    "write.undoSession": (p: { count: number }, f: Formatters) =>
      `Undo the ${f.number(p.count)} writes of this session`,
    "undo.done": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 thing is as it was",
        other: `${f.number(p.count)} things are as they were`,
      }),
    "undo.kept": (p: { count: number; titles: string }, f: Formatters) =>
      `${f.number(p.count)} put back. Changed since, so left alone: ${p.titles}.`,

    "feed.section": "Feeding",
    "feed.title": "Feed the base",
    "feed.help":
      "After my sessions end and my tools close something, an agent reads what waits and keeps what is worth keeping.",
    "feed.none": "Nothing is read by itself. An agent can keep what my sessions teach.",
    "feed.setUp": "Set up",
    "feed.change": "Change",
    "feed.start": "Start feeding",
    "feed.stop": "Stop feeding",
    "feed.stopConfirm": "Stop feeding the base?",
    "feed.stopBody": "What the base holds stays. What waits to be read is no longer read.",
    "feed.paused": "Paused",
    "feed.on": "On",
    "feed.gone": "Cannot start",
    "feed.summary": (p: { agent: string; count: number }, f: Formatters) =>
      `${p.agent}, at most ${f.plural(p.count, { one: "once", other: `${f.number(p.count)} times` })} a day`,
    "feed.agent": "Agent",
    "feed.agentHelp": "One of mine that can read what waits and write in the base.",
    "feed.agentIssues": "This agent has something to fix before it can start.",
    "feed.agentNone": "None of my agents writes in the base yet.",
    "feed.agentPick": "Pick an agent",
    "feed.agentMake": "Make one",
    "feed.folder": "Workspace",
    "feed.folderHelp": "Where its sessions open. It changes no file there.",
    "feed.folderNone": "Add a workspace first.",
    "feed.folderUnfit": "This agent works in none of the workspaces that are here.",
    "feed.folderPick": "Pick a workspace",
    "feed.perDay": "At most",
    "feed.perDayHelp": "Past that, a run waits for my go-ahead.",
    "feed.perDayUnit": "runs a day",
    "feed.pause": "Pause",
    "feed.pauseHelp": "What happens meanwhile still waits to be read.",
    "feed.error": "The feeding cannot be shown",
    "feed.problem.agent": "Pick the agent that feeds the base.",
    "feed.problem.agentGone": "This agent is gone, or no longer writes in the base.",
    "feed.problem.workspace": "Pick a workspace.",
    "feed.problem.workspaceGone": "This workspace is gone.",
    "feed.problem.perDay": "A whole number, from 1 to 100.",

    "thing.reading": "Thing",
    "thing.edit": "Edit",
    "thing.link": "Link",
    "thing.remove": "Remove this thing",
    "thing.removed": "Removed",
    "thing.saved": "Saved",
    "thing.removeConfirm": (p: { title: string }) => `Remove ${p.title}?`,
    "thing.removeTool":
      "It leaves the base only: nothing changes in my tools. Its write can be undone.",
    "thing.openInTool": "Open in its tool",
    "thing.noText": "No text yet.",
    "thing.stray": "No longer a field",
    "thing.misfit": "This no longer fits the ontology",
    "thing.contradicts": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Something says otherwise",
        other: `${f.number(p.count)} things say otherwise`,
      }),
    "thing.relations": "Relations",
    "thing.alone": "Related to nothing yet",
    "thing.aloneHelp":
      "What it affects, comes from or replaces is what makes it easy to find again.",
    "thing.goneTitle": "This thing is not in the base",
    "thing.goneHelp": "It was removed, or this link was never one.",

    "new.title": "New thing",
    "new.help": "What I write is mine: Claude never changes it.",
    "new.noType": "No type of mine yet",
    "new.noTypeHelp": "The ontology only has types that come from my tools.",

    "form.label": "The thing",
    "form.type": "Type",
    "form.typePick": "Pick a type",
    "form.title": "Title",
    "form.titleHelp": "One sentence that says it all.",
    "form.text": "Text",
    "form.textHelp": "In Markdown.",
    "form.create": "Create",
    "form.takesOver": "Once I save it, it is mine: Claude no longer changes it.",
    "form.moved": "It changed since I started. Saving writes over that change.",
    "form.strays": (p: { fields: string }) =>
      `This type has no field ${p.fields}: gone once I save.`,

    "proof.title": "Where it comes from",
    "proof.why": "Where it comes from",
    "proof.from": "Learned in",

    "relation.remove": (p: { title: string }) => `Remove the relation with ${p.title}`,
    "relation.removeConfirm": "Remove this relation?",
    "relation.way": (p: { from: string; to: string }) => `Relation, from ${p.from} to ${p.to}`,

    "link.title": "Link to something",
    "link.relation": "Relation",
    "link.relationPick": "Pick a relation",
    "link.out": (p: { name: string }) => `${p.name}, from this one`,
    "link.in": (p: { name: string }) => `${p.name}, to this one`,
    "link.contradicts": "The two cannot both be true.",
    "link.fromTools": (p: { type: string }) => `${p.type}, from my tools`,
    "link.thing": "To what",
    "link.thingFirst": "The relation says what can be picked.",
    "link.thingHelp": (p: { types: string }) => `${p.types}, in the base or in my tools.`,
    "link.thingPick": "Search by name or key",
    "link.nothing": "Nothing found",
    "link.noRelation": "Pick a relation first",
    "link.noThing": "Pick what to link",
    "link.save": "Link",
    "link.done": "Linked",

    "bring.title": "Bring from my tools",
    "bring.help": "They come with what my tools say of them, and follow it.",
    "bring.what": "What to bring",
    "bring.whatHelp": (p: { types: string }) => `The ontology takes ${p.types}.`,
    "bring.none": "Pick something first",
    "bring.save": "Bring",
    "bring.done": (p: { count: number }, f: Formatters) => `${things(p.count, f)} brought`,

    "graph.title": "Around it",
    "graph.label": "What is around this thing",
    "graph.around": (p: { title: string }) => `Around ${p.title}`,
    "graph.list": "The same in words",
    "graph.steps": "How far",
    "graph.one": "1 step",
    "graph.two": "2 steps",
    "graph.back": "Back to this one",
    "graph.open": "Open it",
    "graph.cut": "There is more around it than what shows here.",
    "legend.mine": "Mine",
    "legend.tools": "From my tools",
    "legend.relation": "Relation",

    "ontology.title": "Ontology",
    "ontology.help": "What matters and how it relates. It is kept in git, in",
    "ontology.drawing": "The types and their relations",
    "ontology.types": "Types",
    "ontology.relations": "Relations",
    "ontology.noRelation": "No relation yet. They are what tells why things go together.",
    "ontology.relationNeedsType": "Add a type first",
    "ontology.addType": "Add a type",
    "ontology.addRelation": "Add a relation",
    "ontology.addMine": "One of my own",
    "ontology.addFromTools": "From my tools",
    "ontology.toolDescription": (p: { plural: string }) => `${p.plural}, as my tools say them.`,
    "ontology.toFix": "To fix",
    "ontology.empty": "No type yet",
    "ontology.emptyHelp": "Three to six types are plenty to start with. Claude can propose them.",
    "ontology.review": "Review and save",
    "ontology.moved":
      "The ontology changed since this draft was opened. The review compares with what it is now.",
    "ontology.draftFailed": "The draft is not written",
    "ontology.draftUnread": "The draft cannot be read",
    "ontology.brokenDraft": "The draft does not read",
    "ontology.discard": "Discard the draft",
    "ontology.discardConfirm": "Discard the draft?",
    "ontology.discardBody": "The ontology stays as it was saved. What the draft changes is lost.",

    "panel.none": "Pick a type or a relation to change it.",
    "panel.label": (p: { name: string }) => `Settings of ${p.name}`,
    "panel.type": "Type",
    "panel.relation": "Relation",
    "panel.name": "Name",
    "panel.nameBecomes": (p: { name: string }) => `Written ${p.name}`,
    "panel.nameTaken": (p: { name: string }) => `${p.name} is taken.`,
    "panel.typeNameHelp": "Its things follow a new name once I save.",
    "panel.relationNameHelp":
      "In capitals. The relations of the base follow a new name once I save.",
    "panel.description": "What it is",
    "panel.typeHelp": "Claude reads this to know what belongs here, and what does not.",
    "panel.relationHelp": "Claude reads this to know when two things are related so.",
    "panel.from": "Comes from",
    "panel.fromHelp": "Kinds of my tools. Left empty, its things are written here.",
    "panel.fromPick": "Written here",
    "panel.fromGone": (p: { kinds: string }) => `No plugin of this project brings ${p.kinds}.`,
    "panel.kindTaken": (p: { type: string }) => `Already comes in ${p.type}`,
    "panel.fields": "Fields",
    "panel.fieldsHelp": "Beside the title and the text, which every thing has.",
    "panel.addField": "Add a field",
    "panel.relationFrom": "From",
    "panel.relationTo": "To",
    "panel.typesPick": "Pick types",
    "panel.removeType": "Remove this type",
    "panel.removeRelation": "Remove this relation",

    "suggest.title": "Suggested",
    "suggest.help": "What the agent found no place for in the ontology.",
    "suggest.why": (p: { why: string }) => `Why: ${p.why}`,
    "suggest.take": "Take",
    "suggest.leave": "Leave",
    "suggest.there": "Already in the ontology",

    "review.title": "Save the ontology",
    "review.help": "Saving deletes nothing in the base.",
    "review.back": "Back to editing",
    "review.save": "Save the ontology",
    "review.saved": "Ontology saved",
    "review.added": (p: { name: string }) => `${p.name} is new`,
    "review.removed": (p: { name: string }) => `${p.name} goes`,
    "review.became": (p: { name: string }) => `What became of ${p.name}`,
    "review.gone": "It goes",
    "review.still": (p: { name: string }) => `It is still ${p.name}`,
    "review.keptName": (p: { name: string }) => `What was ${p.name} keeps this name`,
    "review.renamed": (p: { name: string }) => `It is now ${p.name}`,
    "review.misfits": "In the base",
    "review.reading": "The base is being read",
    "review.issues": "Something in the ontology is to fix first",
    "review.unread": "The base does not answer, so what would no longer fit is not known.",
    "review.allFit": "Everything still fits.",
    "review.misfit": (p: { name: string; count: number }, f: Formatters) =>
      `${p.name}: ${f.number(p.count)} no longer ${f.plural(p.count, { one: "fits", other: "fit" })}.`,
    "review.kept": "They stay as they are, listed as no longer fitting until I take care of them.",

    "dock.title": "The ontology",
    "dock.subtitle": "Claude writes the draft, I save it",
    "dock.intro":
      "I say what matters to us and what we keep forgetting. Claude looks at my tools and proposes a few types and relations.",
    "dock.placeholder": "What should be remembered",
    "dock.suggestDescribe": "Ask me what matters, then propose a first ontology.",
    "dock.suggestTools": "Start from what my tools already have.",
    "dock.suggestLess": "Find what I could do without.",
    "dock.failed": "Claude could not start",

    // ——— The cues of the sandbox ———
    "cue.sessionTeaches": "The agent that writes the base reads what a session taught: a new write",
    "cue.down": "Neo4j stops answering",
    "cue.up": "Neo4j answers again",
  },
})

export default [KnowledgeMessages]
