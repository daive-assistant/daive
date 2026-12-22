import { describe, expect, it } from "vitest"
import { type VariableDocument, variableContent, variableIssues } from "./VariableDocument.ts"

const DOCUMENT: VariableDocument = {
  version: 1,
  name: "reviewers",
  description: "",
  type: { list: { record: { login: "string", lead: "boolean" }, required: ["login"] } },
  value: [{ login: "ada" }],
}

const codesOf = (patch: Partial<VariableDocument>) =>
  variableIssues({ ...DOCUMENT, ...patch }).map((one) => `${one.code}@${one.at}`)

describe("variableIssues", () => {
  it("takes a typed value, and says each problem at its place", () => {
    expect(codesOf({})).toEqual([])
    expect(codesOf({ name: "" })).toEqual(["core.variables.issue.nameEmpty@name"])
    expect(codesOf({ name: "Backend devs" })).toEqual(["core.variables.issue.nameInvalid@name"])
    expect(codesOf({ name: "default" })).toEqual(["core.variables.issue.nameReserved@name"])
    expect(codesOf({ value: null })).toEqual(["core.variables.issue.valueEmpty@value"])
    expect(codesOf({ value: [{ lead: true }] })).toEqual(["core.value.fieldMissing@value.0.login"])
    expect(codesOf({ type: "file" })[0]).toBe("core.variables.issue.file@type")
    expect(codesOf({ type: { list: { target: "workspace" } } })[0]).toBe(
      "core.variables.issue.target@type",
    )
  })
})

describe("variableContent", () => {
  it("is of the type and the value alone, whatever the order of the keys", () => {
    const { type } = DOCUMENT
    const one = variableContent({ type, value: [{ login: "ada", lead: true }] })
    expect(variableContent({ type, value: [{ lead: true, login: "ada" }] })).toBe(one)
    expect(variableContent({ type, value: [{ login: "eve", lead: true }] })).not.toBe(one)
  })
})
