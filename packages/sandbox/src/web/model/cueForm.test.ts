import type { CueArg } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { argsFromForm, argsFromJson, initialValues, UNSET } from "./cueForm.ts"

const ARGS: ReadonlyArray<CueArg> = [
  { name: "key", kind: "string", required: false },
  { name: "url", kind: "string", required: true },
  { name: "count", kind: "integer", required: false },
  { name: "loud", kind: "boolean", required: true },
  { name: "quiet", kind: "boolean", required: false },
  { name: "state", kind: "choice", required: true, choices: ["open", "closed"] },
  { name: "status", kind: "choice", required: false, choices: [500, 401] },
  { name: "tags", kind: "json", required: false },
]

describe("the form of a cue's arguments", () => {
  it("starts empty, a required switch off and a required choice on its first value", () => {
    assert.deepStrictEqual(initialValues(ARGS), {
      key: "",
      url: "",
      count: null,
      loud: false,
      quiet: UNSET,
      state: "0",
      status: UNSET,
      tags: "",
    })
  })

  it("sends what is filled, typed, and leaves out what is not", () => {
    assert.deepStrictEqual(
      argsFromForm(ARGS, {
        ...initialValues(ARGS),
        url: "http://127.0.0.1:1/x",
        count: 3,
        quiet: "false",
        state: "1",
        status: "0",
        tags: '["a"]',
      }),
      {
        ok: true,
        args: {
          url: "http://127.0.0.1:1/x",
          count: 3,
          loud: false,
          quiet: false,
          state: "closed",
          status: 500,
          tags: ["a"],
        },
      },
    )
  })

  it("says what is missing or mistyped, by field", () => {
    assert.deepStrictEqual(
      argsFromForm(ARGS, { ...initialValues(ARGS), count: 2.5, tags: "{nope" }),
      { ok: false, issues: { url: "required", count: "notAnInteger", tags: "notJson" } },
    )
  })

  it("reads arguments typed as JSON, none when nothing is typed", () => {
    assert.deepStrictEqual(argsFromJson(""), { ok: true, args: undefined })
    assert.deepStrictEqual(argsFromJson('{"a":1}'), { ok: true, args: { a: 1 } })
    assert.deepStrictEqual(argsFromJson("{"), { ok: false })
  })
})
