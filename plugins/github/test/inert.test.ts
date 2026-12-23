import { assert, describe, it } from "@effect/vitest"
import { APART, descriptionUpdateOf, inertOf } from "../src/server/domain/inert.ts"

/** What GitHub reads as closing an issue: a word, a colon or none, spaces, then what names one. */
const CLOSES =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+(?:(?:[\w.-]+\/[\w.-]+)?#\d+|GH-\d+|https?:\/\/\S+\/(?:issues|pull)\/\d+)/i
/** What it reads as naming someone. */
const NAMES = /(?:^|[^\w`])@[A-Za-z0-9]/

const WORDS = ["close", "closes", "closed", "fix", "fixes", "fixed", "resolve", "Resolves", "FIXED"]
const BETWEEN = [" ", ": ", "  ", "\n", " \n ", ":\t", " **", " [", "&nbsp;"]
const ISSUES = ["#12", "GH-12", "acme/api#12", "https://github.com/acme/api/issues/12"]

describe("the text Daive posts", () => {
  it("closes nothing, however a closing word and an issue are written", () => {
    for (const word of WORDS) {
      for (const between of BETWEEN) {
        for (const issue of ISSUES) {
          const text = `This ${word}${between}${issue} for good.`
          const sent = inertOf(text)
          assert.notMatch(sent, CLOSES, JSON.stringify(text))
          assert.include(sent, `${word}${APART}`, JSON.stringify(text))
          // The reference still links.
          assert.include(sent, issue, JSON.stringify(text))
        }
      }
    }
    assert.notMatch(inertOf("Fixes &#35;12"), CLOSES)
    assert.notMatch(inertOf("F&#105;xes #12"), CLOSES)
  })

  it("names nobody, runs no command, and says the rest as written", () => {
    for (const text of ["@alice look", "cc @acme/backend", "(@bob)", "**@alice**", "a\n@alice"]) {
      assert.notMatch(inertOf(text), NAMES, text)
    }
    assert.strictEqual(inertOf("/deploy now"), "\\/deploy now")
    assert.strictEqual(inertOf("See #12 and src/a.ts"), "See #12 and src/a.ts")
    // In a closed block of code, GitHub reads nothing.
    const code = "```sh\n/deploy @alice # fixes #12\n```"
    assert.strictEqual(inertOf(code), code)
  })
})

describe("a new description", () => {
  it("keeps what its author closes, and parts what is new", () => {
    const current = "Keeps the page.\n\nCloses #41.\ncc @alice"
    const update = descriptionUpdateOf(current, `${current}\nFixes #7 with @bob`)
    assert.strictEqual(update._tag, "Update")
    if (update._tag !== "Update") return
    assert.include(update.text, "Closes #41.\ncc @alice")
    assert.include(update.text, `Fixes${APART} #7 with @${APART}bob`)
    assert.strictEqual(descriptionUpdateOf(current, current)._tag, "Unchanged")
  })
})
