/**
 * Embeddings made of words, for a sandbox without a model: each word gives a direction of its own,
 * those that mean the same thing, in English or in French, give the same. So a search by meaning
 * finds « facture en double » in « Retries double the invoice », as a real model does.
 */

/** Words that mean the same here, without their accents. */
const SAME: ReadonlyArray<string> = [
  "invoice bill facture facturation billing",
  "double twice duplicate deux doublon",
  "retry redelivery resend relance renvoi reessai again",
  "service program programme",
  "decision choice choix",
  "pitfall trap gotcha piege surprise",
  "export download telecharger exporter",
  "import upload importer",
  "empty blank vide",
  "file fichier",
  "date day jour",
  "hour time heure",
  "timezone fuseau utc",
  "money amount montant argent price prix",
  "cent penny centime",
  "round arrondi arrondir",
  "vat tax tva taxe",
  "line ligne",
  "total sum somme",
  "cache cached",
  "refund remboursement rembourser",
  "login signin connexion connecter",
  "signature sign signed signe",
  "page paginate paged pagination",
  "error fail failure erreur echec",
  "slow lent",
  "customer client",
  "accent accents encoding encodage",
  "key cle",
]

/** What says nothing of a subject. */
const STOP = new Set(
  "a an the and or of to in on for with without by from as at is are was be it its that this what why how when who which we our us you not no than then so if while still never always each every one un une le la les l d des du de et ou en au aux dans sur pour par avec sans est sont que qui quoi pourquoi comment quand on nous notre nos se sa son ses ce cette ces ne pas plus".split(
    " ",
  ),
)

const DIMENSIONS = 256
/** How much more the first line, a title, says than the others. */
const TITLE_WEIGHT = 3

/** A word without its plural nor its ending: `retries` and `retry`, `doubled` and `double` are one. */
const stem = (word: string): string =>
  word.length < 5 ? word : word.replace(/(ing|ed|es|s|e)$/, "").replace(/y$/, "i")

const CONCEPTS: ReadonlyMap<string, string> = new Map(
  SAME.flatMap((group) => {
    const words = group.split(" ").map(stem)
    return words.map((word): readonly [string, string] => [word, words[0] ?? word])
  }),
)

const conceptsOf = (text: string): ReadonlyArray<string> =>
  (
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  )
    .filter((word) => !STOP.has(word))
    .map((word) => CONCEPTS.get(stem(word)) ?? stem(word))

/** The direction of a concept: always the same one. */
const directionOf = (concept: string): number => {
  let hash = 2166136261
  for (const letter of concept) hash = Math.imul(hash ^ (letter.codePointAt(0) ?? 0), 16777619)
  return (hash >>> 0) % DIMENSIONS
}

/** The embedding of `text`, of length 1. */
export const embeddingOf = (text: string): ReadonlyArray<number> => {
  // Never all zeros: a text of no word is close to nothing, and still an embedding.
  const vector = new Array<number>(DIMENSIONS).fill(0.001)
  const [title = "", ...others] = text.split("\n")
  const add = (said: string, weight: number) => {
    for (const concept of new Set(conceptsOf(said))) {
      const at = directionOf(concept)
      vector[at] = (vector[at] ?? 0) + weight
    }
  }
  add(title, TITLE_WEIGHT)
  add(others.join("\n"), 1)
  const length = Math.hypot(...vector)
  return vector.map((one) => one / length)
}
