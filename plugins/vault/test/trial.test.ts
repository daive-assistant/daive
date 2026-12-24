import { assert, it } from "@effect/vitest"

it("always fails, and is not formatted", () => { const n: string = 1; assert.strictEqual(n, 2) })
