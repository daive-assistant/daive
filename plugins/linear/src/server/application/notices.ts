import type { Applied } from "@daive/sdk/server"
import { Journal, Notifications, Store } from "@daive/sdk/server"
import { Effect, Option } from "effect"
import { LinearMessages as M } from "../../messages.ts"
import {
  type DriftField,
  type Issue,
  issueRoute,
  LinearPlugin,
  type SyncedParams,
} from "../../shared/index.ts"
import { issueOfRow } from "../domain/issue.ts"
import {
  capped,
  changeNews,
  driftNews,
  type LinearNotification,
  type News,
  notificationNews,
  tells,
} from "../domain/news.ts"

/**
 * What a live read of the copy tells: the events it records (`linear.issue.<name>`, always on the
 * issue, references and states only) and, for five of them, the notice that tells me. Nothing is
 * told for a first read, a read that was not a pass of the live phase, or a change that is Daive's
 * own (`Applied.mine`): that one is recorded, which the core marks `byDaive`, and told to nobody.
 * One read tells five notices at most, then one more for the issues left. Daive marks nothing read
 * in Linear.
 */

/** The line of the notice that tells `news`: the issue by its key, never by its title. */
const titleOf = (news: News) => {
  const params = { key: news.issue.key }
  switch (news.name) {
    case "assigned":
      return M.text("notice.assigned.title", params)
    case "unblocked":
      return M.text("notice.unblocked.title", params)
    case "mentioned":
      return M.text("notice.mentioned.title", params)
    case "commented":
      return M.text("notice.commented.title", params)
    default:
      return M.text("notice.changedUnderWork.title", params)
  }
}

/** What a live read found, for the notices to tell. */
export interface Found {
  /** The batch that was written. */
  readonly applied: Applied<SyncedParams>
  /** Linear's notifications read in the same pass. */
  readonly notifications: ReadonlyArray<LinearNotification>
  /** Where the notifications start (epoch milliseconds): those made before were told already. */
  readonly since: number
  /** The issues that changed under an agent, with the fields that moved. */
  readonly drifted: ReadonlyArray<{
    readonly after: Issue
    readonly fields: ReadonlyArray<DriftField>
  }>
}

export interface Notices {
  /** Records what the read found and tells me what is news. Never fails: a refusal is logged. */
  readonly tell: (found: Found) => Effect.Effect<void>
}

export const makeNotices: Effect.Effect<Notices, never, Store | Journal | Notifications> =
  Effect.gen(function* () {
    const store = yield* Store
    const journal = yield* Journal
    const notifications = yield* Notifications

    /** The issue `id` of the copy, as it is now. */
    const issueOf = (id: string) =>
      Effect.map(store.get("issue", id), (row) =>
        Option.isSome(row) ? issueOfRow(row.value) : null,
      )

    /** Records `one`, and says whether it was new. */
    const record = (one: News) =>
      journal.append(LinearPlugin.events.issue.byName(one.name), {
        id: one.issue.id,
        data: one.data as never,
        key: one.key,
      })

    const notify = (one: News) =>
      notifications
        .notify(LinearPlugin.events.issue.byName(one.name), {
          title: titleOf(one),
          href: issueRoute(one.issue.key),
          key: one.noticeKey,
          id: one.issue.id,
        })
        .pipe(
          Effect.catch((refused) =>
            Effect.logWarning("linear: a notification was refused", refused.message),
          ),
        )

    const tell = Effect.fn("linear.Notices.tell")(function* (found: Found) {
      const { applied } = found
      const changes = applied.kinds.issue
      const read = new Map<string, string>()
      const news: Array<News> = []
      for (const row of [
        ...(changes?.added ?? []),
        ...(changes?.changed ?? []).map((one) => one.after),
      ]) {
        const issue = issueOfRow(row)
        if (issue !== null) read.set(issue.id, issue.updatedAt)
      }
      for (const row of changes?.added ?? []) {
        const issue = issueOfRow(row)
        if (issue !== null) news.push(...changeNews(null, issue, (id) => read.get(id) ?? null))
      }
      for (const { before, after } of changes?.changed ?? []) {
        const was = issueOfRow(before)
        const now = issueOfRow(after)
        if (was !== null && now !== null) {
          news.push(...changeNews(was, now, (id) => read.get(id) ?? null))
        }
      }
      for (const one of found.drifted) news.push(driftNews(one.after, one.fields))
      const held = new Map<string, Issue | null>()
      for (const one of found.notifications) {
        const id = one.issue?.id
        if (id !== undefined && !held.has(id)) held.set(id, yield* issueOf(id))
      }
      news.push(...notificationNews(found.notifications, found.since, (id) => held.get(id) ?? null))

      // Every one is recorded; only those that were new, not Daive's own, and that tell, tell.
      const told: Array<News> = []
      for (const one of news) {
        const recorded = yield* record(one)
        if (recorded && tells(one.name) && !applied.mine("issue", one.issue.id)) told.push(one)
      }
      const { now, more } = capped(told)
      yield* Effect.forEach(now, notify, { discard: true })
      if (more > 0) {
        yield* notifications
          .notify(LinearPlugin.notices.more, {
            title: M.text("notice.more.title", { count: more }),
            key: "more",
          })
          .pipe(
            Effect.catch((refused) =>
              Effect.logWarning("linear: a notification was refused", refused.message),
            ),
          )
      }
    })

    return { tell }
  })
