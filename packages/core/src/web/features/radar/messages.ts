import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * What the collision radar says, namespace `web.radar`: a session's chip and the card of a
 * collision. Why the radar is off comes from the server (`core.radar`).
 */
export const RadarWebMessages = defineMessages("web.radar", {
  en: {
    chipWith: (p: { title: string }) => `Clashes with ${p.title}`,
    chipWithMany: (p: { count: number }) => `Clashes with ${p.count} sessions`,
    chipCompact: "Clash",
    chipTold: "Clash · told",
    chipHint:
      "Same lines changed in another worktree. A merge of the two branches would stop here.",
    chipCleared: "No longer clashes",
    cardTitle: "The conflict a merge would hit",
    cardLoading: "Reading the collision",
    sideOf: (p: { title: string; branch: string }) => `${p.title} · ${p.branch}`,
    detached: "detached",
    unknownSession: "A session",
    meta: (
      p: {
        since: number
        checked: number
        now: number
        files: number
        blocks: number
        added: number
      },
      f: Formatters,
    ) =>
      [
        `Since ${f.time(p.since)}`,
        `checked ${f.relativeTime(p.checked, p.now)}`,
        f.plural(p.files, { one: "1 file", other: `${f.number(p.files)} files` }),
        p.blocks === 0
          ? null
          : `${f.plural(p.blocks, { one: "1 block", other: `${f.number(p.blocks)} blocks` })}${
              p.added === 0 ? "" : `, ${f.number(p.added)} where both only added lines`
            }`,
      ]
        .filter((part) => part !== null)
        .join(" · "),
    sameLines: "Same lines changed",
    bothCreated: "Created on both sides",
    "kind.modifyDelete": "Deleted on one side, changed on the other.",
    "kind.other": "Changed on both sides (binary, mode or rename).",
    blockPlace: (p: {
      index: number
      count: number
      placeA: string
      titleA: string
      placeB: string
      titleB: string
    }) =>
      `Block ${p.index} of ${p.count} · lines ${p.placeA} in ${p.titleA} · ${p.placeB} in ${p.titleB}`,
    notFound: "not found",
    noLines: "none",
    bothAdded: (p: { index: number; count: number }) =>
      `Block ${p.index} of ${p.count} · Both only added lines here: keeping both is usually enough.`,
    moreBlocks: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "and 1 more block", other: `and ${f.number(p.count)} more blocks` }),
    moreFiles: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "and 1 more file", other: `and ${f.number(p.count)} more files` }),
    open: "Open",
    openOther: "Open the other",
    openHint: "Opens the file at this line, or the changes of the session.",
    told: (p: { at: number; title: string }, f: Formatters) =>
      `Told both at ${f.time(p.at)} · ${p.title} keeps these lines.`,
    gone: "No longer clashes.",
    close: "Close",
    blocksFailed: "The blocks could not be read",
    blocksLoading: "Reading the blocks",
    baseMarker: (p: { commit: string }) => `base · ${p.commit}`,
    noPartLines: "(no lines)",
    partCut: "Cut here: this part is longer.",
    showAdded: "Show the lines",
    hideAdded: "Hide the lines",
    keepsLabel: "Keeps these lines",
    tellBoth: "Tell both",
    tellAgain: "Tell both again",
    tellExplain: (p: { giver: string; keeper: string }) =>
      `${p.giver} gets these blocks and puts its lines back to the base. ${p.keeper} is told it keeps them. A session at rest starts a new turn.`,
    readOutside: (p: { reader: string; other: string }) =>
      `${p.reader} read content from outside: ${p.other} gets the file and the lines, not its code.`,
    toldBoth: (p: { a: string; b: string }) => `Told ${p.a} and ${p.b}.`,
    toldOne: (p: { title: string }) => `Told ${p.title}.`,
    notTold: (p: { title: string }) => `${p.title} was not told:`,
    ignoreFile: "Ignore this file",
    ignoreHint: (p: { path: string }) => `The radar stops comparing ${p.path} in this workspace.`,
    ignoring: (p: { path: string; workspace: string }) => `Ignoring ${p.path} in ${p.workspace}.`,
    undo: "Undo",
    lineLoading: "Reading the radar",
    lineOff: "Radar · off for this workspace",
    lineNothing: "Radar · nothing to compare yet",
    lineWatching: (p: { folders: number; clashes: number }, f: Formatters) =>
      `Radar · watching ${f.plural(p.folders, {
        one: "1 folder",
        other: `${f.number(p.folders)} folders`,
      })} · ${
        p.clashes === 0
          ? "no overlapping lines found"
          : f.plural(p.clashes, {
              one: "1 clash",
              other: `${f.number(p.clashes)} clashes`,
            })
      }`,
    lineSlow: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Not watched: git took more than 10 s here.",
        other: `Not watched in ${f.number(p.count)} folders: git took more than 10 s there.`,
      }),
    lineUnreadable: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Not watched: git could not read this folder.",
        other: `Not watched in ${f.number(p.count)} folders: git could not read them.`,
      }),
    lineSkipped: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 file is too large to compare.",
        other: `${f.number(p.count)} files are too large to compare.`,
      }),
    lineLeftOut: (p: { watched: number; count: number }) =>
      `Watching the ${p.watched} most active folders of this workspace (${p.count} left out).`,
  },
})
