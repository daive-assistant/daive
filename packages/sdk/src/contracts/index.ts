/**
 * What every side of Daive shares (the server, the web, the plugins): schemas, RPC groups, pure
 * functions and the core's message catalogs. Nothing here runs on one side only.
 */
import type { AnyCatalog } from "../i18n/index.ts"
import { ActionsCatalogs } from "./actions/messages.ts"
import { AttentionRpcs } from "./attention/AttentionRpcs.ts"
import { AttentionMessages } from "./attention/messages.ts"
import { ChecksMessages } from "./checks/messages.ts"
import { ClockRpcs } from "./clock/ClockRpcs.ts"
import { ClockMessages } from "./clock/messages.ts"
import { ConnectionMessages } from "./connections/messages.ts"
import { DaveRpcs } from "./dave/Dave.ts"
import { DaveMessages } from "./dave/messages.ts"
import { DraftMessages } from "./drafts/messages.ts"
import { CustomEventRpcs } from "./events/CustomEventRpcs.ts"
import { CustomEventsMessages } from "./events/customMessages.ts"
import { EventRpcs } from "./events/EventRpcs.ts"
import { EventsMessages } from "./events/messages.ts"
import { FiltersMessages } from "./filters/messages.ts"
import { CatalogRpcs } from "./launch/CatalogRpcs.ts"
import { LaunchMessages } from "./launch/messages.ts"
import { NotificationsMessages } from "./notifications/messages.ts"
import { NotificationRpcs } from "./notifications/NotificationRpcs.ts"
import { PermissionsMessages } from "./permissions/messages.ts"
import { PermissionRpcs } from "./permissions/Permission.ts"
import { PlatformMessages } from "./platform/messages.ts"
import { PlatformRpcs } from "./platform/PlatformRpcs.ts"
import { PluginsMessages } from "./plugins/messages.ts"
import { PluginRpcs } from "./plugins/Plugin.ts"
import { QueueMessages } from "./queue/messages.ts"
import { QueueRpcs } from "./queue/QueueRpcs.ts"
import { RadarMessages } from "./radar/messages.ts"
import { RadarRpcs } from "./radar/RadarRpcs.ts"
import { ReceiptsMessages } from "./receipts/messages.ts"
import { ReviewsMessages } from "./reviews/messages.ts"
import { ReviewRpcs } from "./reviews/ReviewRpcs.ts"
import { RunMessages } from "./runs/messages.ts"
import { RunRpcs } from "./runs/RunRpcs.ts"
import { SandboxMessages } from "./sandbox/messages.ts"
import { SchemasMessages } from "./schemas/messages.ts"
import { SchemaRpcs } from "./schemas/SchemaRpcs.ts"
import { SecretsMessages } from "./secrets/messages.ts"
import { SecretsRpcs } from "./secrets/SecretsRpcs.ts"
import { SessionsMessages } from "./sessions/messages.ts"
import { SessionRpcs } from "./sessions/SessionRpcs.ts"
import { SettingsMessages } from "./settings/messages.ts"
import { SettingsRpcs } from "./settings/SettingsRpcs.ts"
import { SpacesMessages } from "./spaces/messages.ts"
import { SpaceRpcs } from "./spaces/SpaceRpcs.ts"
import { StoreMessages } from "./store/messages.ts"
import { StoreRpcs } from "./store/StoreRpcs.ts"
import { TargetsMessages } from "./targets/messages.ts"
import { TriggersMessages } from "./triggers/messages.ts"
import { TriggerRpcs } from "./triggers/TriggerRpcs.ts"
import { ValueMessages } from "./values/messages.ts"
import { SchemaMessages } from "./values/schemaMessages.ts"
import { VariablesMessages } from "./variables/messages.ts"
import { VariableRpcs } from "./variables/VariableRpcs.ts"
import { WorkMessages } from "./work/messages.ts"
import { WorkRpcs } from "./work/WorkRpcs.ts"
import { WorkspacesMessages } from "./workspaces/messages.ts"
import { WorkspaceRpcs } from "./workspaces/WorkspaceRpcs.ts"

export * from "./actions/Action.ts"
export * from "./actions/actionInputs.ts"
export * from "./actions/bindings.ts"
export * from "./actions/DrawnOutput.ts"
export * from "./actions/issues.ts"
export * from "./actions/messages.ts"
export * from "./actions/Operation.ts"
export * from "./actions/OperationPreview.ts"
export * from "./actions/Output.ts"
export * from "./actions/OutputForm.ts"
export * from "./actions/Specs.ts"
export * from "./actions/sessionKind.messages.ts"
export * from "./actions/specsSchema.ts"
export * from "./actions/template.ts"
export * from "./attention/Attention.ts"
export * from "./attention/AttentionRpcs.ts"
export * from "./attention/messages.ts"
export * from "./checks/Check.ts"
export * from "./checks/messages.ts"
export * from "./checks/RunChecks.ts"
export * from "./clock/ClockRpcs.ts"
export * from "./clock/look.ts"
export * from "./clock/messages.ts"
export * from "./clock/times.ts"
export * from "./clock/When.ts"
export * from "./clock/whenText.ts"
export * from "./clock/whenWords.ts"
export * from "./connections/messages.ts"
export * from "./connections/Remote.ts"
export * from "./dave/Dave.ts"
export * from "./dave/messages.ts"
export * from "./drafts/Draft.ts"
export * from "./drafts/messages.ts"
export * from "./events/CustomEventDocument.ts"
export * from "./events/CustomEventRpcs.ts"
export * from "./events/coreKinds.ts"
export * from "./events/customMessages.ts"
export * from "./events/Event.ts"
export * from "./events/EventRpcs.ts"
export * from "./events/eventGrammar.ts"
export * from "./events/messages.ts"
export * from "./events/tools.ts"
export * from "./filters/draft.ts"
export * from "./filters/filter.ts"
export * from "./filters/messages.ts"
export * from "./launch/CatalogRpcs.ts"
export * from "./launch/Grant.ts"
export * from "./launch/Launch.ts"
export * from "./launch/LaunchDraft.ts"
export * from "./launch/LaunchTools.ts"
export * from "./launch/menu.ts"
export * from "./launch/messages.ts"
export * from "./launch/NamedSchema.ts"
export * from "./launch/namedSchemas.ts"
export * from "./launch/newSession.ts"
export * from "./launch/plan.ts"
export * from "./launch/schemaIdentity.ts"
export * from "./notifications/messages.ts"
export * from "./notifications/Notification.ts"
export * from "./notifications/NotificationRpcs.ts"
export * from "./pageContext/PageContext.ts"
export * from "./pageContext/Sensitivity.ts"
export * from "./permissions/messages.ts"
export * from "./permissions/Permission.ts"
export * from "./platform/Access.ts"
export * from "./platform/messages.ts"
export * from "./platform/PlatformRpcs.ts"
export * from "./platform/Spans.ts"
export * from "./plugins/Manifest.ts"
export * from "./plugins/messages.ts"
export * from "./plugins/Plugin.ts"
export * from "./queue/admit.ts"
export * from "./queue/forecast.ts"
export * from "./queue/messages.ts"
export * from "./queue/places.ts"
export * from "./queue/Queue.ts"
export * from "./queue/QueueRpcs.ts"
export * from "./queue/quotaLimits.ts"
export * from "./queue/rank.ts"
export * from "./radar/Collision.ts"
export * from "./radar/messages.ts"
export * from "./radar/RadarRpcs.ts"
export * from "./receipts/book.ts"
export * from "./receipts/checks.ts"
export * from "./receipts/claims.ts"
export * from "./receipts/messages.ts"
export * from "./receipts/Receipt.ts"
export * from "./reviews/Annotation.ts"
export * from "./reviews/follow.ts"
export * from "./reviews/messages.ts"
export * from "./reviews/planBlocks.ts"
export * from "./reviews/Review.ts"
export * from "./reviews/ReviewMessage.ts"
export * from "./reviews/ReviewRpcs.ts"
export * from "./runs/Ask.ts"
export * from "./runs/activity.ts"
export * from "./runs/messages.ts"
export * from "./runs/Run.ts"
export * from "./runs/RunResult.ts"
export * from "./runs/RunRpcs.ts"
export * from "./runs/RunStep.ts"
export * from "./sandbox/cueArgs.ts"
export type { DevtoolsHost } from "./sandbox/DevtoolsHost.ts"
export * from "./sandbox/Faults.ts"
export * from "./sandbox/messages.ts"
export * from "./sandbox/SandboxRpcs.ts"
export * from "./schemas/messages.ts"
export * from "./schemas/SchemaDocument.ts"
export * from "./schemas/SchemaRpcs.ts"
export * from "./secrets/declaredWrites.ts"
export * from "./secrets/messages.ts"
export * from "./secrets/SecretsRpcs.ts"
export * from "./secrets/tools.ts"
export * from "./secrets/Vault.ts"
export * from "./sessions/Command.ts"
export * from "./sessions/EventLetter.ts"
export * from "./sessions/Glimpse.ts"
export * from "./sessions/Listen.ts"
export * from "./sessions/letters.ts"
export * from "./sessions/limit.ts"
export * from "./sessions/messages.ts"
export * from "./sessions/PermissionMode.ts"
export * from "./sessions/pluginMessage.ts"
export * from "./sessions/Quota.ts"
export * from "./sessions/RunReport.ts"
export * from "./sessions/Session.ts"
export * from "./sessions/SessionEdit.ts"
export * from "./sessions/SessionRpcs.ts"
export * from "./sessions/SessionTask.ts"
export * from "./sessions/SessionTaskOutput.ts"
export * from "./sessions/SessionTaskThread.ts"
export * from "./sessions/SessionTurn.ts"
export * from "./sessions/Sleep.ts"
export * from "./sessions/Subagent.ts"
export * from "./sessions/turnGate.ts"
export * from "./sessions/turns.ts"
export * from "./sessions/wakeText.ts"
export * from "./settings/ClaudeSettings.ts"
export * from "./settings/messages.ts"
export * from "./settings/Settings.ts"
export * from "./settings/SettingsRpcs.ts"
export * from "./shadow/WouldDo.ts"
export * from "./spaces/messages.ts"
export * from "./spaces/Space.ts"
export * from "./spaces/SpaceDrafts.ts"
export * from "./spaces/SpaceRpcs.ts"
export * from "./store/Channel.ts"
export * from "./store/DataSource.ts"
export * from "./store/Declared.ts"
export * from "./store/Entity.ts"
export * from "./store/messages.ts"
export * from "./store/StoreRpcs.ts"
export * from "./targets/coreKinds.ts"
export * from "./targets/Link.ts"
export * from "./targets/messages.ts"
export * from "./targets/namedTargets.ts"
export * from "./targets/Target.ts"
export * from "./triggers/Backtest.ts"
export * from "./triggers/DryRuns.ts"
export * from "./triggers/messages.ts"
export * from "./triggers/Rule.ts"
export * from "./triggers/sight.ts"
export * from "./triggers/TriggerRpcs.ts"
export * from "./values/FieldType.ts"
export * from "./values/fingerprint.ts"
export * from "./values/Issue.ts"
export * from "./values/importedNames.ts"
export * from "./values/issueWords.ts"
export * from "./values/jsonSchema.ts"
export * from "./values/jsonText.ts"
export * from "./values/KeyedChange.ts"
export * from "./values/messages.ts"
export * from "./values/modelSchema.ts"
export * from "./values/paths.ts"
export * from "./values/plainText.ts"
export * from "./values/Refused.ts"
export * from "./values/sampleValue.ts"
export * from "./values/schemaMessages.ts"
export * from "./values/Text.ts"
export * from "./values/Trust.ts"
export * from "./values/typeChanges.ts"
export * from "./values/typeGuide.ts"
export * from "./values/typeSchema.ts"
export * from "./values/Value.ts"
export * from "./variables/imports.ts"
export * from "./variables/messages.ts"
export * from "./variables/ProjectVariable.ts"
export * from "./variables/VariableDocument.ts"
export * from "./variables/VariableRpcs.ts"
export * from "./work/messages.ts"
export * from "./work/WorkNode.ts"
export * from "./work/WorkRpcs.ts"
export * from "./work/WorkState.ts"
export * from "./workspaces/messages.ts"
export * from "./workspaces/Placement.ts"
export * from "./workspaces/Recipe.ts"
export * from "./workspaces/RecipePreview.ts"
export * from "./workspaces/Workspace.ts"
export * from "./workspaces/WorkspaceHint.ts"
export * from "./workspaces/WorkspaceRpcs.ts"

/**
 * Every RPC of the core, served on one WebSocket at `CORE_RPC_PATH`. `SandboxRpcs` is not in it:
 * only the sandbox serves it, at `SANDBOX_RPC_PATH`.
 */
export const CoreRpcs = PlatformRpcs.merge(
  PluginRpcs,
  SessionRpcs,
  WorkspaceRpcs,
  SettingsRpcs,
  SecretsRpcs,
  StoreRpcs,
  EventRpcs,
  CustomEventRpcs,
  NotificationRpcs,
  CatalogRpcs,
  RunRpcs,
  QueueRpcs,
  TriggerRpcs,
  ClockRpcs,
  AttentionRpcs,
  WorkRpcs,
  ReviewRpcs,
  RadarRpcs,
  SchemaRpcs,
  VariableRpcs,
  SpaceRpcs,
  DaveRpcs,
  PermissionRpcs,
)

/** The core's message catalogs, to register in the web's and the server's `CatalogRegistry`. */
export const coreCatalogs: ReadonlyArray<AnyCatalog> = [
  ValueMessages,
  SchemaMessages,
  WorkspacesMessages,
  SettingsMessages,
  SecretsMessages,
  SessionsMessages,
  PluginsMessages,
  PlatformMessages,
  SandboxMessages,
  StoreMessages,
  EventsMessages,
  CustomEventsMessages,
  NotificationsMessages,
  ConnectionMessages,
  FiltersMessages,
  TargetsMessages,
  ...ActionsCatalogs,
  LaunchMessages,
  RunMessages,
  QueueMessages,
  DraftMessages,
  TriggersMessages,
  ClockMessages,
  AttentionMessages,
  ReceiptsMessages,
  ChecksMessages,
  WorkMessages,
  ReviewsMessages,
  RadarMessages,
  SchemasMessages,
  VariablesMessages,
  SpacesMessages,
  DaveMessages,
  PermissionsMessages,
]
