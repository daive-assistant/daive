import { NodeSocket } from "@effect/platform-node"
import { Layer, type Redacted } from "effect"
import type { HttpRouter } from "effect/http"
import type { PluginSource } from "../../project/index.ts"
import { type Attention, AttentionLive } from "../attention/index.ts"
import {
  type Catalog,
  CatalogLive,
  type Links,
  type Operations,
  type Planner,
} from "../catalog/index.ts"
import { type Alarms, AlarmsLive, type LocalZone } from "../clock/index.ts"
import {
  type CustomEventAuthor,
  type CustomEventDrafts,
  CustomEventEditingLive,
  CustomEventStore,
} from "../customEvents/index.ts"
import { CraftRegistry, CraftToolsLive, Dave } from "../dave/index.ts"
import { type EventKinds, type EventRecorder, type Events, EventsLive } from "../events/index.ts"
import {
  type NoticeKinds,
  type NotificationCenter,
  NotificationsLive,
} from "../notifications/index.ts"
import { PermissionRegistry } from "../permissions/index.ts"
import {
  AccessToken,
  Confinement,
  type Home,
  type HomeFileTooNew,
  LocalOnly,
  LoopbackGates,
  PluginGate,
  Redactor,
  ServedProcesses,
  ShellCommands,
} from "../platform/index.ts"
import { type Plugins, PluginsLive } from "../plugins/index.ts"
import { type DryMerges, type Radar, RadarLive } from "../radar/index.ts"
import {
  type Baselines,
  ReviewBaselinesLive,
  type ReviewStore,
  type Reviews,
  ReviewsLive,
} from "../reviews/index.ts"
import {
  type Launcher,
  type RunLog,
  type RunRetention,
  type RunStore,
  type Runs,
  RunsLive,
} from "../runs/index.ts"
import {
  type SchemaAuthor,
  type SchemaDrafts,
  SchemaEditingLive,
  SchemaStore,
} from "../schemas/index.ts"
import {
  type Glimpses,
  type HeldSessions,
  OfferApprovals,
  type PathCompletions,
  type PausedTurns,
  type Quota,
  type SessionCommands,
  type SessionInbox,
  type SessionSubagents,
  SessionsLive,
  type SessionTasks,
  type ToolRegistry,
} from "../sessions/index.ts"
import {
  type ClaudeSettings,
  ClaudeSettingsRedaction,
  type PluginSettingsStore,
  type PluginSettingsTabs,
  type Preferences,
  type SettingsChecks,
  SettingsLive,
} from "../settings/index.ts"
import { WouldDos } from "../shadow/index.ts"
import {
  type SpaceAuthor,
  type SpaceDrafts,
  SpaceEditingLive,
  SpaceStore,
  type Spaces,
  SpacesLive,
} from "../spaces/index.ts"
import {
  type Channels,
  type DataSources,
  StoreLive,
  type StoreReads,
  type Stores,
} from "../store/index.ts"
import { type Rules, type TriggerEngine, TriggersLive } from "../triggers/index.ts"
import { VariableStore } from "../variables/index.ts"
import { type Work, WorkLive } from "../work/index.ts"
import {
  type BusyCheckouts,
  type FolderBrowser,
  type GitReads,
  type Workspaces,
  WorkspacesLive,
  type Worktrees,
} from "../workspaces/index.ts"
import { AccessCheckRoute } from "./AccessCheckRoute.ts"
import { ActionsNowLive } from "./ActionsNowLive.ts"
import { AloneStillHolder, AloneStillLive, FillAloneStill } from "./AloneStillLive.ts"
import { AttentionInputsLive } from "./AttentionInputsLive.ts"
import { AuthorSessionsLive } from "./AuthorSessionsLive.ts"
import { AutomationNoticesLive } from "./AutomationNoticesLive.ts"
import {
  BusyCheckoutsHolder,
  BusyCheckoutsLive,
  FillBusyCheckouts,
  FillBusyRuns,
} from "./BusyCheckouts.ts"
import { CatalogSourcesLive } from "./CatalogSourcesLive.ts"
import { ChannelsWakeLive } from "./ChannelsWakeLive.ts"
import { ClaudeLimitLive } from "./ClaudeLimitLive.ts"
import { ClockStart } from "./ClockStart.ts"
import { ConditionsLive } from "./ConditionsLive.ts"
import { CoreCrafts } from "./CoreCrafts.ts"
import { CoreEventKinds } from "./CoreEventKinds.ts"
import { CorePermissions } from "./CorePermissions.ts"
import { CoreRpcServer } from "./CoreRpcServer.ts"
import { DaveTools } from "./DaveTools.ts"
import { DevReloads } from "./DevReloads.ts"
import { EventTools } from "./EventTools.ts"
import { FirstTurnLive } from "./FirstTurnLive.ts"
import { LaunchAloneLive } from "./LaunchAloneLive.ts"
import { LinkedSessionsLive } from "./LinkedSessionsLive.ts"
import { PluginEnvLive } from "./PluginEnvLive.ts"
import { PluginRpcRoute } from "./PluginRpcRoute.ts"
import type { CorePorts, PlatformServices } from "./ports.ts"
import { QuotaNoticesLive } from "./QuotaNoticesLive.ts"
import { QuotaSpendLive } from "./QuotaSpendLive.ts"
import { FillRuleOwners, RuleOwnersHolder, RuleOwnersLive } from "./RuleOwnersLive.ts"
import { RunClockLive } from "./RunClockLive.ts"
import { RunNoticesLive } from "./RunNoticesLive.ts"
import { RunStoreReadsLive } from "./RunStoreReadsLive.ts"
import { ScheduleAlarmsLive } from "./ScheduleAlarmsLive.ts"
import { SchemasNowLive } from "./SchemasNowLive.ts"
import { SecretTools } from "./SecretTools.ts"
import { SessionEventsOfCore } from "./SessionEventsOfCore.ts"
import { SessionListensLive } from "./SessionListensLive.ts"
import { SessionNoticesLive } from "./SessionNoticesLive.ts"
import { FillSessionReach, SessionReachHolder, SessionReachLive } from "./SessionReachLive.ts"
import { SessionSleepTool } from "./SessionSleepTool.ts"
import {
  SessionSubagentsDoor,
  SessionSubagentsHolder,
  SessionSubagentsLive,
} from "./SessionSubagentsLive.ts"
import { JournalCursorLive, SessionWakesLive } from "./SessionWakesLive.ts"
import { SpaceLettersLive } from "./SpaceLettersLive.ts"
import { FillWriteNotes, WriteNotesHolder, WriteNotesLive } from "./WriteNotes.ts"

/**
 * The gate the plugins' code is called through while one is swapped (`PluginGate`): each action
 * kind owned by the plugin whose manifest lists it.
 */
const gateOf = (plugins: ReadonlyArray<PluginSource>) =>
  PluginGate.layer(
    new Map(
      plugins.flatMap(({ id, manifest }) => (manifest.actionKinds ?? []).map((kind) => [kind, id])),
    ),
  )

/** Every core service a composition root gets, beside the HTTP routes. */
export type CoreServices =
  | CorePorts
  | AccessToken
  | Home
  | Redactor
  | ShellCommands
  | Confinement
  | PluginGate
  | Plugins
  | HeldSessions
  | Glimpses
  | ToolRegistry
  | Quota
  | PathCompletions
  | PausedTurns
  | SessionInbox
  | SessionCommands
  | SessionTasks
  | SessionSubagents
  | OfferApprovals
  | Preferences
  | PluginSettingsStore
  | PluginSettingsTabs
  | SettingsChecks
  | ClaudeSettings
  | Workspaces
  | GitReads
  | Worktrees
  | FolderBrowser
  | BusyCheckouts
  | Stores
  | StoreReads
  | DataSources
  | Channels
  | Events
  | EventKinds
  | EventRecorder
  | Alarms
  | LocalZone
  | NotificationCenter
  | NoticeKinds
  | Catalog
  | Links
  | Operations
  | Planner
  | Launcher
  | Runs
  | RunStore
  | RunLog
  | RunRetention
  | Rules
  | TriggerEngine
  | Attention
  | Work
  | Reviews
  | ReviewStore
  | Baselines
  | Radar
  | DryMerges
  | SchemaStore
  | VariableStore
  | SchemaDrafts
  | SchemaAuthor
  | CustomEventStore
  | CustomEventDrafts
  | CustomEventAuthor
  | SpaceStore
  | Spaces
  | SpaceDrafts
  | SpaceAuthor
  | CraftRegistry
  | PermissionRegistry
  | Dave

export interface MakeAppOptions<E1, E2> {
  readonly home: Layer.Layer<Home, E1, PlatformServices>
  readonly adapters: Layer.Layer<CorePorts, E2, Home | PlatformServices>
  /** The plugins of the project, in the order it lists them: each is loaded when the app starts. */
  readonly plugins: ReadonlyArray<PluginSource>
  /**
   * This run's access token (`AccessToken`, `makeAccessToken`): every RPC asks for it. Its
   * composition root hands it to the web interface alone (the link it prints, a test's client).
   */
  readonly access: Redacted.Redacted<string>
  /**
   * The port Vite serves the interface on when this server does not serve it itself: its pages
   * may call this server (`LocalOnly`). `null` or missing otherwise.
   */
  readonly webPort?: number | null
  /**
   * Routes only this composition root serves (the sandbox's), given every core service and the
   * platform's.
   */
  readonly extraRoutes?: Layer.Layer<
    never,
    never,
    HttpRouter.HttpRouter | CoreServices | PlatformServices
  >
}

/**
 * Every core service and every HTTP route but the web interface: the one wiring, used by
 * `main.ts`, the sandbox and the tests. Each context comes from its `index.ts`, built after those
 * it depends on: the redactor, the settings, then the store,
 * the events (with the core's own kinds and the clock) and the notifications, the workspaces, the sessions, the
 * catalog, the runs, and the plugins last, when every facet exists; the clock starts after them. The core's RPCs at `/rpc`, each plugin's at `pluginRpcPath(id)`, every route
 * behind `LocalOnly`, which asks every RPC for the run's access token (`AccessToken`).
 *
 * What only the app can wire, since it sees every context, sits beside the sessions and the runs:
 * they tell the person through the notifications (`SessionNoticesLive`, `RunNoticesLive`), a
 * notice that a session or a run waits is read once it no longer does (`ConditionsLive`), the limit
 * of Claude reached is told once (`QuotaNoticesLive`), who spent it is kept (`QuotaSpendLive`), what waits for me is ranked from the sessions,
 * the runs and the notifications (`AttentionInputsLive`), and
 * what happens in the sessions is recorded as the core's events, scoped to the run that opened
 * them (`SessionEventsOfCore`). Claude's sleep is wired here too: its tool (`SessionSleepTool`),
 * what it reads of the journal (`JournalCursorLive`), and what wakes it, the alarms of the clock and
 * the events (`SessionWakesLive`); what a session listens to becomes a letter for Claude
 * (`SessionListensLive`); a rule that starts at a time, by an alarm whose ring records
 * `core.clock.due`, which the firing engine reads as any event (`ScheduleAlarmsLive`). The catalog reads the rows of a target kind
 * "of the store", the stores declared and the kinds of event of each target kind through
 * `CatalogSourcesLive`, so that it knows neither the store nor the events; the body of a run reads
 * the stores through `RunStoreReadsLive`, and waits for a time on the clock through `RunClockLive`;
 * a rule's run that leaves alone is judged again on the rules of now through `AloneStillLive`;
 * whether a rule's plugin is here, through `RuleOwnersLive`. The channels of the plugins open again
 * when the machine wakes, which the clock records (`ChannelsWakeLive`).
 */
export const makeApp = <E1, E2>(
  options: MakeAppOptions<E1, E2>,
): Layer.Layer<
  CoreServices,
  E1 | E2 | HomeFileTooNew,
  HttpRouter.HttpRouter | PlatformServices
> => {
  const busy = new BusyCheckoutsHolder()
  const writes = new WriteNotesHolder()
  const alone = new AloneStillHolder()
  const owners = new RuleOwnersHolder()
  const subagents = new SessionSubagentsHolder()
  const reach = new SessionReachHolder()
  // The clock opens last, once every owner of an alarm has set it again.
  const Services = ClockStart.pipe(
    // The sleeps' alarms are set again once the plugins declared their kinds of event; the alarms
    // of the rules that start at a time, once the plugins saved theirs.
    Layer.provideMerge(
      Layer.mergeAll(
        DevReloads,
        FillWriteNotes(writes),
        FillBusyRuns(busy),
        SessionWakesLive,
        SessionListensLive,
        ScheduleAlarmsLive,
        FillRuleOwners(owners),
        FillSessionReach(reach),
      ),
    ),
    Layer.provideMerge(PluginsLive(options.plugins)),
    Layer.provideMerge(PluginEnvLive.pipe(Layer.provide(NodeSocket.layerWebSocketConstructor))),
    Layer.provideMerge(
      Layer.mergeAll(
        ConditionsLive,
        QuotaNoticesLive,
        QuotaSpendLive,
        SessionEventsOfCore,
        SessionSleepTool,
        SecretTools,
        ChannelsWakeLive,
        EventTools,
        CoreCrafts,
        CorePermissions,
        CraftToolsLive,
        Dave.layer,
        // Dave prepares a space in the drafts of the assistant.
        DaveTools.pipe(
          Layer.provideMerge(
            Layer.mergeAll(SchemaEditingLive, CustomEventEditingLive, SpaceEditingLive).pipe(
              Layer.provide(AuthorSessionsLive),
            ),
          ),
        ),
      ),
    ),
    // What each space of mine holds, and its Buddy: from the catalog, the runs and the sessions.
    Layer.provideMerge(
      Layer.merge(
        AttentionLive.pipe(Layer.provide(AttentionInputsLive)),
        SpaceLettersLive.pipe(Layer.provideMerge(SpacesLive)),
      ),
    ),
    // The tree of the work reads the sessions and the runs; the subagents of a session, the
    // catalog, the planner, the runs and the workspaces.
    Layer.provideMerge(Layer.merge(WorkLive, SessionSubagentsLive(subagents))),
    Layer.provideMerge(
      FillAloneStill(alone).pipe(
        Layer.provideMerge(TriggersLive),
        Layer.provideMerge(
          Layer.mergeAll(AutomationNoticesLive, ActionsNowLive, RuleOwnersLive(owners)),
        ),
      ),
    ),
    Layer.provideMerge(
      RunsLive.pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            RunNoticesLive,
            RunStoreReadsLive,
            LinkedSessionsLive,
            ClaudeLimitLive,
            RunClockLive,
            LaunchAloneLive,
            AloneStillLive(alone),
          ),
        ),
      ),
    ),
    Layer.provideMerge(
      CatalogLive.pipe(
        Layer.provideMerge(CatalogSourcesLive),
        // The catalog lists the schemas I wrote and the variables of the project.
        Layer.provideMerge(
          VariableStore.layer.pipe(
            Layer.provide(SchemasNowLive),
            // The events I write are declared before anything reads the kinds of event.
            Layer.provideMerge(CustomEventStore.layer),
            Layer.provideMerge(SchemaStore.layer),
          ),
        ),
      ),
    ),
    // My reviews of the sessions read them whole, and git; so does the radar of collisions. My
    // spaces are below the runs: Buddy launches alone what they say (`LaunchAloneLive`).
    Layer.provideMerge(Layer.mergeAll(ReviewsLive, RadarLive, SpaceStore.layer)),
    Layer.provideMerge(
      FillBusyCheckouts(busy).pipe(
        Layer.provideMerge(SessionsLive),
        // My yeses to an offer of a subscription starting alone (`offer-approvals.json`).
        Layer.provideMerge(OfferApprovals.layer),
        Layer.provideMerge(
          Layer.mergeAll(
            SessionNoticesLive,
            WriteNotesLive(writes, options.plugins),
            JournalCursorLive,
            FirstTurnLive,
            SessionSubagentsDoor(subagents),
            SessionReachLive(reach),
          ),
        ),
        // A session's first turn takes the start of its changes, for the review.
        Layer.provideMerge(ReviewBaselinesLive),
      ),
    ),
    Layer.provideMerge(WorkspacesLive.pipe(Layer.provideMerge(BusyCheckoutsLive(busy)))),
    // What is kept goes through the redactor: built once it knows every secret.
    Layer.provideMerge(
      Layer.mergeAll(
        StoreLive,
        WouldDos.layer,
        AlarmsLive.pipe(Layer.provideMerge(CoreEventKinds.pipe(Layer.provideMerge(EventsLive)))),
        NotificationsLive,
      ),
    ),
    // The redactor knows Claude Code's own secrets before anything is served; the vault's never
    // reach this process.
    Layer.provideMerge(ClaudeSettingsRedaction),
    Layer.provideMerge(SettingsLive),
    // The long processes of the plugins: those a Daive that died left behind are stopped first.
    Layer.provideMerge(ServedProcesses.layer),
    // The redactor knows the access token too: nothing the app keeps ever holds it.
    Layer.provideMerge(AccessToken.layer(options.access)),
    Layer.provideMerge(
      Layer.mergeAll(
        Redactor.layer,
        LoopbackGates.layer,
        // What I make with each plugin: the sessions read it (`SessionReachLive`), the plugins fill it.
        CraftRegistry.layer,
        PermissionRegistry.layer,
        Confinement.layer,
        ShellCommands.layer,
        gateOf(options.plugins),
      ),
    ),
    Layer.provideMerge(options.adapters),
    Layer.provideMerge(options.home),
  )
  const Routes = Layer.mergeAll(
    AccessCheckRoute,
    CoreRpcServer,
    PluginRpcRoute,
    LocalOnly(options.webPort ?? null),
    options.extraRoutes ?? Layer.empty,
  )
  return Routes.pipe(Layer.provideMerge(Services))
}
