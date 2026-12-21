import { assert, describe, it } from "@effect/vitest"
import { DEFAULT_WORKTREE_RECIPE, isSecretName, takenByDefault, takes } from "./Recipe.ts"

describe("what a new worktree gets", () => {
  it("takes the environment files and node_modules by default, nothing else", () => {
    for (const name of [".env", ".env.local", ".env.test", ".envrc", "node_modules"]) {
      assert.isTrue(takenByDefault(name), name)
    }
    for (const name of [
      ".venv",
      "vendor",
      "target",
      "dist",
      ".environment",
      "settings.local.json",
    ]) {
      assert.isFalse(takenByDefault(name), name)
    }
  })

  it("follows my choice over the default", () => {
    const recipe = {
      ...DEFAULT_WORKTREE_RECIPE,
      choices: [
        { name: "node_modules", take: false },
        { name: "dist", take: true },
      ],
    }
    assert.isFalse(takes(recipe, "node_modules"))
    assert.isTrue(takes(recipe, "dist"))
    assert.isTrue(takes(recipe, ".env"))
  })

  it("knows the names that may hold a secret", () => {
    for (const name of [
      ".env",
      ".env.local",
      ".envrc",
      ".npmrc",
      ".netrc",
      "server.pem",
      "id.key",
      "cert.p12",
      "credentials.json",
      "secrets.yaml",
      "settings.local.json",
    ]) {
      assert.isTrue(isSecretName(name), name)
    }
    for (const name of ["node_modules", "dist", ".venv", "keys", "README.md"]) {
      assert.isFalse(isSecretName(name), name)
    }
  })
})
