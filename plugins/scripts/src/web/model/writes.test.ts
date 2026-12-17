import { literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import type { ScriptFunction, ScriptModule } from "../../shared/rpcs.ts"
import { emptyScriptFile } from "../../shared/script.ts"
import { newWritesOf, undeclaredWritesOf, withWrite, writeGroupsOf } from "./writes.ts"

const fn = (name: string, id: string, writes: boolean): ScriptFunction => ({
  name,
  function: id,
  kind: "gitlab.merge_request",
  targetless: false,
  label: literal(name),
  description: "",
  writes,
})

const GITLAB: ScriptModule = {
  plugin: "gitlab",
  name: "GitLab",
  specifier: "daive:gitlab",
  store: null,
  functions: [
    fn("getMergeRequest", "gitlab.get_merge_request", false),
    fn("addLabels", "gitlab.add_labels", true),
    fn("postComment", "gitlab.post_comment", true),
  ],
}

const READER: ScriptModule = {
  plugin: "reader",
  name: "Reader",
  specifier: "daive:reader",
  store: null,
  functions: [fn("read", "reader.read", false)],
}

describe("writeGroupsOf", () => {
  it("keeps the modules that offer a write, with their writes alone", () => {
    expect(
      writeGroupsOf([GITLAB, READER]).map((group) => [
        group.module.plugin,
        group.writes.map((one) => one.name),
      ]),
    ).toEqual([["gitlab", ["addLabels", "postComment"]]])
  })
})

describe("withWrite", () => {
  it("declares a write once, after the others, and drops the key with the last", () => {
    const one = withWrite(emptyScriptFile(), "gitlab.add_labels", true)
    expect(one.writes).toEqual(["gitlab.add_labels"])
    const two = withWrite(withWrite(one, "gitlab.post_comment", true), "gitlab.add_labels", true)
    expect(two.writes).toEqual(["gitlab.add_labels", "gitlab.post_comment"])
    const none = withWrite(withWrite(two, "gitlab.add_labels", false), "gitlab.post_comment", false)
    expect("writes" in none).toBe(false)
  })

  it("takes out a name this Daive does not know", () => {
    const file = { ...emptyScriptFile(), writes: ["gone.write", "gitlab.add_labels"] }
    expect(withWrite(file, "gone.write", false).writes).toEqual(["gitlab.add_labels"])
  })
})

describe("undeclaredWritesOf", () => {
  const code = 'import { addLabels, postComment as reply, getMergeRequest } from "daive:gitlab"\n'

  it("names the writes the code imports and the file does not declare", () => {
    const file = { ...emptyScriptFile(), writes: ["gitlab.add_labels"] }
    expect(undeclaredWritesOf(code, file, [GITLAB, READER]).map((one) => one.name)).toEqual([
      "postComment",
    ])
  })

  it("names none when the code imports no write, or declares each", () => {
    const all = { ...emptyScriptFile(), writes: ["gitlab.add_labels", "gitlab.post_comment"] }
    expect(undeclaredWritesOf(code, all, [GITLAB])).toEqual([])
    expect(
      undeclaredWritesOf('import { read } from "daive:reader"\n', emptyScriptFile(), [READER]),
    ).toEqual([])
  })
})

describe("newWritesOf", () => {
  const disk = {
    unseen: false,
    shownChanged: [],
    writes: [{ function: "gitlab.add_labels", label: literal("Add labels") }],
  }
  const declared = ["gitlab.add_labels", "gitlab.post_comment"]

  it("marks the writes the folder as I approved it did not declare", () => {
    expect([...newWritesOf(declared, disk)]).toEqual(["gitlab.post_comment"])
  })

  it("marks every write of a folder never approved, or whose script.json changed since", () => {
    expect([...newWritesOf(declared, { ...disk, unseen: true })]).toEqual(declared)
    expect([...newWritesOf(declared, { ...disk, shownChanged: ["script.json"] })]).toEqual(declared)
    expect([...newWritesOf(declared, { ...disk, shownChanged: ["script.ts"] })]).toEqual([
      "gitlab.post_comment",
    ])
  })
})
