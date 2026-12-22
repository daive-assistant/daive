import { describe, expect, it } from "vitest"
import { variableImportsOf, variableOfRef, variablesReferenced } from "./imports.ts"

describe("variableImportsOf", () => {
  it("finds what is imported by name", () => {
    const code = `
// import everything we need
import { log } from "daive:core"
import {
  backendDevs, // who reviews
  frontDevs as front,
} from "daive:variables"
import { type Dev, team } from 'daive:variables'
export { team as other } from "daive:variables"
const url = "https://example.com"
`
    expect(variableImportsOf(code)).toEqual({
      names: ["backendDevs", "frontDevs", "Dev", "team"],
      otherwise: false,
    })
    expect(variableImportsOf(`import { log } from "daive:core"`)).toEqual({
      names: [],
      otherwise: false,
    })
    expect(variableImportsOf(`// import * as all from "daive:variables"`).otherwise).toBe(false)
  })

  it("says when it cannot tell which", () => {
    for (const code of [
      `import * as vars from "daive:variables"`,
      `import vars from "daive:variables"`,
      `import vars, { team } from "daive:variables"`,
      `export * from "daive:variables"`,
      `const { team } = await import("daive:variables")`,
      `const { team } = require('daive:variables')`,
    ]) {
      expect(variableImportsOf(code).otherwise, code).toBe(true)
    }
  })
})

describe("variablesReferenced", () => {
  it("names each variable once, whatever the path after it", () => {
    expect(
      variablesReferenced("{{ vars.team }} {{vars.team.lead}} {{ input.vars }} {{ vars.other }}"),
    ).toEqual(["team", "other"])
    expect(["vars.team", "vars.team.lead", "vars", "team"].map(variableOfRef)).toEqual([
      "team",
      null,
      null,
      null,
    ])
  })
})
