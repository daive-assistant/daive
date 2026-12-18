import { assert, describe, it } from "@effect/vitest"
import { type KnownChecks, readCommand, VOCABULARY_ONLY } from "./checks.ts"
import type { CheckKind } from "./Receipt.ts"

const read = (command: string, known: KnownChecks = VOCABULARY_ONLY) => readCommand(command, known)

/** Each command and the checks it runs. */
const KINDS: ReadonlyArray<readonly [string, ReadonlyArray<CheckKind>]> = [
  ["vitest run", ["test"]],
  ["npx vitest run src/billing", ["test"]],
  ["jest --watch=false", ["test"]],
  ["mocha", ["test"]],
  ["ava", ["test"]],
  ["node --test billing/invoice.test.mjs", ["test"]],
  ["bun test", ["test"]],
  ["deno test -A", ["test"]],
  ["pytest -q", ["test"]],
  ["python -m pytest tests", ["test"]],
  ["python3 -m pytest", ["test"]],
  ["go test ./...", ["test"]],
  ["cargo test", ["test"]],
  ["dotnet test", ["test"]],
  ["mvn test", ["test"]],
  ["gradle test", ["test"]],
  ["./vendor/bin/phpunit", ["test"]],
  ["rspec spec/models", ["test"]],
  ["npx playwright test", ["test"]],
  ["make test", ["test"]],
  ["npm test", ["test"]],
  ["npm test -- billing", ["test"]],
  ["npm run test", ["test"]],
  ["pnpm test:unit", ["test"]],
  ["pnpm --filter @app/api test", ["test"]],
  ["pnpm -F api run test", ["test"]],
  ["yarn test", ["test"]],
  ["pnpm -r test", ["test"]],
  ["npm --prefix api test", ["test"]],
  ["pnpm exec vitest run", ["test"]],
  ["pnpm vitest", ["test"]],
  ["CI=1 pnpm test", ["test"]],
  ["time npm test", ["test"]],
  ["timeout 60 npm test", ["test"]],
  ["tsc --noEmit", ["typecheck"]],
  ["npx tsc -p .", ["typecheck"]],
  ["vue-tsc --noEmit", ["typecheck"]],
  ["mypy src", ["typecheck"]],
  ["pyright", ["typecheck"]],
  ["cargo check", ["typecheck"]],
  ["go vet ./...", ["typecheck"]],
  ["pnpm typecheck", ["typecheck"]],
  ["npm run type-check", ["typecheck"]],
  ["npx eslint src/billing", ["lint"]],
  ["pnpm exec biome check --write src", ["lint"]],
  ["biome ci", ["lint"]],
  ["ruff check .", ["lint"]],
  ["golangci-lint run", ["lint"]],
  ["rubocop", ["lint"]],
  ["cargo clippy", ["lint"]],
  ["phpstan analyse", ["lint"]],
  ["pnpm lint", ["lint"]],
  ["npm run lint:fix", ["lint"]],
  ["vite build", ["build"]],
  ["cargo build --release", ["build"]],
  ["go build ./...", ["build"]],
  ["make", ["build"]],
  ["make build", ["build"]],
  ["pnpm build", ["build"]],
  ["pnpm lint && pnpm test", ["test", "lint"]],
  ["pnpm typecheck && pnpm build", ["typecheck", "build"]],
  // Never a check.
  ["cat test.txt", []],
  ['git commit -m "fix test"', []],
  ['echo "pnpm test"', []],
  ["ls tests/", []],
  ["grep -r vitest .", []],
  ['"pnpm" test', []],
  ["pnpm install", []],
  ["npm vitest", []],
  ["make clean", []],
  ["git status", []],
  ["", []],
]

describe("readCommand", () => {
  it("knows the checks of the vocabulary, and nothing else", () => {
    for (const [command, checks] of KINDS) {
      assert.deepStrictEqual(read(command).checks, checks, command)
    }
  })

  it("tells a pass and a failure when nothing follows the check but checks and &&", () => {
    assert.deepStrictEqual(read("npm test").tells, { pass: true, fail: true })
    assert.deepStrictEqual(read("cd api && pnpm test").tells, { pass: true, fail: true })
    assert.deepStrictEqual(read("pnpm lint && pnpm test").tells, { pass: true, fail: true })
    // The push may be what failed.
    assert.deepStrictEqual(read("pnpm test && git push").tells, { pass: true, fail: false })
    // A pipe gives the last command's code.
    assert.deepStrictEqual(read("pnpm test | tail -5").tells, { pass: false, fail: false })
    assert.deepStrictEqual(read("pnpm test 2>&1 | tail -5").tells, { pass: false, fail: false })
    assert.deepStrictEqual(read("pnpm test; echo done").tells, { pass: false, fail: false })
    assert.deepStrictEqual(read("pnpm test || true").tells, { pass: false, fail: false })
    assert.deepStrictEqual(read("pnpm build || pnpm test").tells, { pass: false, fail: false })
    assert.deepStrictEqual(read("pnpm test &").tells, { pass: false, fail: false })
    assert.deepStrictEqual(read("pnpm lint; pnpm test").tells, { pass: false, fail: false })
    assert.deepStrictEqual(read("git status").tells, { pass: false, fail: false })
  })

  it("runs again the leading cds and the checks alone", () => {
    assert.strictEqual(read("cd api && pnpm test 2>&1 | tail -20").rerun, "cd api && pnpm test")
    assert.strictEqual(
      read("cd billing && node --test | tail -5").rerun,
      "cd billing && node --test",
    )
    assert.strictEqual(read("npm test -- billing").rerun, "npm test -- billing")
    assert.strictEqual(read("pnpm lint; git add . && pnpm test").rerun, "pnpm lint && pnpm test")
    assert.strictEqual(read("git status").rerun, null)
    assert.strictEqual(read("pnpm test > out.txt").rerun, null)
    assert.strictEqual(read("pnpm test $(cat files)").rerun, null)
    assert.strictEqual(read("pnpm test `cat files`").rerun, null)
    assert.strictEqual(read(`pnpm test ${"x".repeat(1000)}`).rerun, null)
  })

  it("cuts outside quotes and parentheses only", () => {
    assert.deepStrictEqual(read('echo "a && pnpm test"').checks, [])
    assert.deepStrictEqual(read("echo 'x | y' && pnpm test").checks, ["test"])
    assert.strictEqual(read("echo 'x | y' && pnpm test").tells.pass, true)
  })

  it("reads the project's own words", () => {
    const known: KnownChecks = {
      scripts: { verify: ["test", "lint"] },
      extra: [{ prefix: "./ci.sh", checks: ["test"] }],
    }
    assert.deepStrictEqual(read("pnpm verify", known).checks, ["test", "lint"])
    assert.deepStrictEqual(read("pnpm verify").checks, [])
    assert.deepStrictEqual(read("./ci.sh --fast", known).checks, ["test"])
  })
})
