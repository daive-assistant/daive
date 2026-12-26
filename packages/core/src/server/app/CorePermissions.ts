import {
  AUTO,
  askOrAuto,
  type CatalogSnapshot,
  CORE_SOURCE,
  fingerprint,
  launchableIn,
  literal,
  type Permission,
  type PermissionHolder,
  PermissionsMessages,
  parseSubjectKey,
  type Subject,
  subjectKey,
  type Text,
} from "@daive/sdk/contracts"
import type { PermissionChange } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { Catalog } from "../catalog/index.ts"
import { PermissionRegistry } from "../permissions/index.ts"
import { CheckApprovals } from "../runs/index.ts"
import { OfferApprovals } from "../sessions/index.ts"
import { SpaceStore } from "../spaces/index.ts"
import { Workspaces } from "../workspaces/index.ts"

const t = PermissionsMessages.text

/** What I call the action `subject`; its name once the catalog no longer has it. */
const labelIn = (snapshot: CatalogSnapshot, subject: Subject): Text =>
  launchableIn(snapshot, subject)?.label ?? literal(subject.name)

const holderOf = (
  one: Pick<PermissionHolder, "id" | "label" | "route"> & {
    readonly permissions: ReadonlyArray<Permission>
  },
): PermissionHolder => ({ ...one, digest: fingerprint(one.permissions.map(({ id }) => id)) })

/** The permissions of `change` that ask me again. */
const asking = ({ values }: PermissionChange): ReadonlyArray<string> =>
  Object.entries(values).flatMap(([id, value]) => (value === AUTO ? [] : [id]))

/**
 * What I let the core do alone, each yes given where I saw what it covers: the commands of my
 * checks, the agents a session starts by a subscription, what a Buddy starts. A yes is only taken
 * back here, and what I took back leaves the list. The rules that start alone are followed by the
 * page itself (`WatchAutomations`): their yes needs their sight.
 */
export const CorePermissions = Layer.effectDiscard(
  Effect.gen(function* () {
    const permissions = yield* PermissionRegistry
    const catalog = yield* Catalog
    const checks = yield* CheckApprovals
    const offers = yield* OfferApprovals
    const spaces = yield* SpaceStore
    const workspaces = yield* Workspaces

    yield* permissions.register(CORE_SOURCE, {
      name: "checks",
      label: t("book.checks"),
      help: t("book.checks.help"),
      holders: Stream.zipLatestWith(checks.changes, workspaces.changes, (approved, all) =>
        Object.entries(approved).flatMap(([id, commands]) =>
          commands.length === 0
            ? []
            : [
                holderOf({
                  id,
                  label: literal(all.find((one) => one.id === id)?.name ?? id),
                  permissions: commands.map((command) =>
                    askOrAuto({ id: command, label: literal(command), auto: true }),
                  ),
                }),
              ],
        ),
      ),
      set: (change) => checks.forget(change.holder.id, asking(change)),
    })

    const offered = Stream.concat(Stream.make(undefined), offers.changes).pipe(
      Stream.mapEffect(() => offers.list),
    )
    yield* permissions.register(CORE_SOURCE, {
      name: "offers",
      label: t("book.offers"),
      help: t("book.offers.help"),
      holders: Stream.zipLatestWith(offered, catalog.snapshot, (all, snapshot) =>
        [...new Set(all.map((one) => one.listener))].map((listener) => {
          const yeses = all.filter((one) => one.listener === listener)
          return holderOf({
            id: listener,
            label: labelIn(snapshot, yeses[0]?.saw.listener ?? { kind: "", name: listener }),
            permissions: yeses.map(({ id, saw }) =>
              askOrAuto({
                id,
                label: labelIn(snapshot, saw.offered),
                detail: saw.on,
                auto: true,
              }),
            ),
          })
        }),
      ),
      set: (change) => {
        const listener = parseSubjectKey(change.holder.id)
        return listener === null
          ? Effect.void
          : Effect.forEach(asking(change), (id) => offers.askFirst(listener, id), {
              discard: true,
            })
      },
    })

    yield* permissions.register(CORE_SOURCE, {
      name: "spaces",
      label: t("book.spaces"),
      help: t("book.spaces.help"),
      holders: Stream.zipLatestWith(spaces.changes, catalog.snapshot, (all, snapshot) =>
        all.flatMap((space) =>
          space.alone.length === 0
            ? []
            : [
                holderOf({
                  id: space.id,
                  label: literal(space.name),
                  route: `/focus/${encodeURIComponent(space.id)}`,
                  permissions: space.alone.map(({ subject }) =>
                    askOrAuto({
                      id: subjectKey(subject),
                      label: labelIn(snapshot, subject),
                      detail: subjectKey(subject),
                      auto: true,
                    }),
                  ),
                }),
              ],
        ),
      ),
      set: (change) =>
        Effect.gen(function* () {
          const { alone } = yield* spaces.get(change.holder.id)
          const gone = new Set(asking(change))
          yield* spaces.change(change.holder.id, {
            alone: alone.filter(({ subject }) => !gone.has(subjectKey(subject))),
          })
        }),
    })
  }),
)
