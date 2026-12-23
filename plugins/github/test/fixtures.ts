import { serveFake } from "@daive/sandbox/testing"
import { Effect, Schema, SubscriptionRef } from "effect"
import { answer } from "../src/sandbox/fake.ts"
import github from "../src/sandbox/index.ts"
import { FakeWorld, WORLD_KEY } from "../src/sandbox/state.ts"
import { FAKE_TOKEN, initialWorld, ME } from "../src/sandbox/world.ts"
import { ItemByReferenceAnswer } from "../src/server/domain/answers.ts"
import { itemByReferenceQuery } from "../src/server/domain/queries.ts"
import {
  type IssueRead,
  issueRead,
  type PullRequestRead,
  pullRequestRead,
} from "../src/server/domain/read.ts"
import { type IssueRow, issueRowOfRead } from "../src/server/domain/rows.ts"
import { parseReference } from "../src/shared/reference.ts"

/** A time every world of these tests starts at. */
export const NOW = Date.parse("2026-12-21T12:00:00Z")
export const HOST = "127.0.0.1:4100"
export const AS = { me: ME, serviceAccounts: [], origin: `http://${HOST}` }

/** A new sandbox's world, at `NOW`. */
export const WORLD = initialWorld(NOW)

/** What the fake answers `method` `url` in `world`, with its token. */
export const ask = (world: FakeWorld, method: string, url: string, body: unknown = null) =>
  answer(world, { method, url, token: FAKE_TOKEN, host: HOST, body, now: NOW })

/** What GitHub says of `reference` in `world`, decoded as the plugin does. */
const answered = (world: FakeWorld, reference: string) => {
  const ref = parseReference(reference)
  if (ref === null) throw new Error(`Not a reference: ${reference}`)
  const { operation, query, variables } = itemByReferenceQuery(ref, false)
  const { body } = ask(world, "POST", "/api/graphql", {
    operationName: operation,
    query,
    variables,
  })
  const { data } = body as { readonly data: unknown }
  const item = Schema.decodeUnknownSync(ItemByReferenceAnswer)(data).repository?.issueOrPullRequest
  if (item === undefined || item === null || !("id" in item)) {
    throw new Error(`${reference} does not read whole`)
  }
  return item
}

/** The pull request `reference` of `world`, read as the plugin reads it. */
export const pullIn = (
  world: FakeWorld,
  reference: string,
  more: Parameters<typeof pullRequestRead>[2] & { readonly accounts?: ReadonlyArray<string> } = {},
): PullRequestRead => {
  const item = answered(world, reference)
  if (item.__typename !== "PullRequest") throw new Error(`${reference} is an issue`)
  return pullRequestRead(item, { ...AS, serviceAccounts: more.accounts ?? [] }, more)
}

export const issueIn = (world: FakeWorld, reference: string): IssueRead => {
  const item = answered(world, reference)
  if (item.__typename !== "Issue") throw new Error(`${reference} is a pull request`)
  return issueRead(item, AS)
}

export const issueRowIn = (world: FakeWorld, reference: string): IssueRow =>
  issueRowOfRead(issueIn(world, reference), ME)

/** The sandbox's fake GitHub as the tests serve it (`serveFake`), with its world at hand. */
export const fakeGitHub = Effect.gen(function* () {
  const fake = yield* serveFake(github)
  const world = yield* fake.store.ref(WORLD_KEY, FakeWorld, () => initialWorld(Date.now()))
  return {
    ...fake,
    world,
    /** Moves the world: what GitHub says from the next request on. */
    change: (f: (held: FakeWorld, now: number) => FakeWorld) =>
      SubscriptionRef.update(world, (held) => f(held, Date.now())),
  }
})
export type FakeGitHub = Effect.Success<typeof fakeGitHub>
