import { draftLabelOf, isUnderWay, type SpaceSummary, spaceRoute } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Card,
  EmptyState,
  GroupLabel,
  Page,
  PageHeader,
  Skeleton,
  StatusDot,
  toast,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  DraftsSection,
  failureTextOf,
  heldSessionsAtom,
  hrefOf,
  loadableOf,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Focus, Plus, Sparkles } from "lucide-react"
import { SpaceMenu } from "../components/SpaceMenu.tsx"
import { isSpaceAuthor } from "../components/useSpaceDock.ts"
import { useFocusKey, useNextWaiting } from "../components/useSpaceStage.ts"
import {
  discardSpaceDraftAtom,
  spaceDraftsAtom,
  spacesAtom,
  waitingInAtom,
} from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { draftRoute, NEW, NEW_WITH_CLAUDE } from "../model/mode.ts"

/** One space at a glance: what waits, what works, what it holds. */
const SpaceCard = ({ summary }: { readonly summary: SpaceSummary }) => {
  const t = useT(SpacesWebMessages)
  const { space, runs, targets } = summary
  const waiting = useAtomValue(waitingInAtom(space.id)).length
  return (
    <Card className="relative flex flex-col gap-3 p-4 transition-shadow duration-fast hover:shadow-md">
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 text-body font-semibold text-primary">
          <a
            href={hrefOf(spaceRoute(space.id))}
            className="block truncate after:absolute after:inset-0 after:rounded-xl focus-visible:outline-hidden focus-visible:after:outline-2 focus-visible:after:outline-focus"
          >
            {space.name}
          </a>
        </h2>
        <span className="relative z-10 -mt-1 -mr-1">
          <SpaceMenu space={space} leaves={false} />
        </span>
      </div>
      <p className="line-clamp-2 min-h-10 text-small text-secondary">
        {space.note === "" ? space.follows.map((one) => one.label).join(" · ") : space.note}
      </p>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-secondary">
        {waiting > 0 ? (
          <span className="flex items-center gap-1.5 font-medium text-waiting">
            <StatusDot tone="waiting" size={6} label="" />
            {t("card.waiting", { count: waiting })}
          </span>
        ) : null}
        {runs.length > 0 ? (
          <span className="flex items-center gap-1.5">
            <StatusDot tone="working" size={6} pulse label="" />
            {t("card.runs", { count: runs.length })}
          </span>
        ) : null}
        {waiting === 0 && runs.length === 0 ? (
          <span className="text-tertiary">{t("card.quiet")}</span>
        ) : null}
        {space.parked ? null : (
          <span className="ml-auto text-tertiary">{t("card.targets", { count: targets })}</span>
        )}
      </p>
    </Card>
  )
}

const Grid = ({ spaces }: { readonly spaces: ReadonlyArray<SpaceSummary> }) => (
  <ul className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
    {spaces.map((summary) => (
      <li key={summary.space.id}>
        <SpaceCard summary={summary} />
      </li>
    ))}
  </ul>
)

/** The spaces I started and did not create, with those Claude writes in now. */
const Drafts = () => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const drafts = useAtomValue(spaceDraftsAtom)
  const sessions = useAtomValue(heldSessionsAtom)
  const discard = useAtomSet(discardSpaceDraftAtom, { mode: "promiseExit" })
  const authors = AsyncResult.isSuccess(sessions)
    ? sessions.value.filter((one) => isSpaceAuthor(one) && isUnderWay(one.status))
    : []
  return (
    <DraftsSection
      drafts={AsyncResult.isSuccess(drafts) ? drafts.value : []}
      failure={
        AsyncResult.isFailure(drafts) ? <TextView text={causeTextOf(drafts.cause)} /> : undefined
      }
      routeOf={(id) => draftRoute(id)}
      icon={Focus}
      writing={(id) => authors.some((one) => one.origin?.label === draftLabelOf(id))}
      onDiscard={async (id) => {
        const failure = failureTextOf(await discard({ payload: { id } }))
        if (failure !== null) {
          toast({ tone: "danger", title: t("drafts.discardFailed", { reason: text(failure) }) })
        }
      }}
    />
  )
}

/** Every space, then those I put aside. */
const SpacesPage = () => {
  const t = useT(SpacesWebMessages)
  const spaces = useAtomValue(spacesAtom)
  const refresh = useAtomRefresh(spacesAtom)
  const next = useNextWaiting(null)
  useFocusKey("next", ["."], SpacesWebMessages.text("keys.next"), next)
  const create = (
    <Button variant="primary" icon={Plus} href={hrefOf(NEW)}>
      {t("newSpace")}
    </Button>
  )
  const withClaude = (
    <Button icon={Sparkles} href={hrefOf(NEW_WITH_CLAUDE)}>
      {t("withClaude")}
    </Button>
  )
  return (
    <Page
      header={
        <PageHeader
          title={t("spaces")}
          documentTitle={t("title")}
          description={t("description")}
          actions={
            <>
              {withClaude}
              {create}
            </>
          }
        />
      }
    >
      <Drafts />
      <AsyncContent
        state={loadableOf(spaces)}
        errorTitle={t("failed")}
        onRetry={refresh}
        skeleton={
          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
            {[0, 1, 2].map((one) => (
              <Skeleton key={one} className="h-36 rounded-xl" />
            ))}
          </div>
        }
        isEmpty={(all) => all.length === 0}
        empty={
          <EmptyState
            size="hero"
            icon={Focus}
            title={t("emptyTitle")}
            description={t("emptyHelp")}
            primary={create}
            secondary={withClaude}
          />
        }
      >
        {(all) => {
          const parked = all.filter(({ space }) => space.parked)
          return (
            <div className="flex flex-col gap-8">
              <Grid spaces={all.filter(({ space }) => !space.parked)} />
              {parked.length === 0 ? null : (
                <section className="flex flex-col gap-3">
                  <GroupLabel as="h2" count={parked.length} hint={t("parkedHelp")}>
                    {t("parked")}
                  </GroupLabel>
                  <Grid spaces={parked} />
                </section>
              )}
            </div>
          )
        }}
      </AsyncContent>
    </Page>
  )
}

export default SpacesPage
