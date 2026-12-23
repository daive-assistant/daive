/**
 * What a composition root outside this package is written with: the sandbox's (`@daive/sandbox`),
 * which serves the real app on a home of its own, with a scripted Claude Code, as `main.ts` serves
 * it on the person's. Nothing here hands on what only the real entry composes (`main.ts` and its
 * `RealAdapters`, the one root that reads the person's environment for its children and runs the
 * real Claude Code), and this entry is for that package alone.
 */

export {
  loadProject,
  type PluginSource,
  PROJECT_CONFIG_FILE,
  type ProjectDescriptor,
  ProjectRefused,
} from "../project/index.ts"
export {
  CORE_STATE_NAMES,
  type CorePorts,
  type CoreServices,
  devAdaptersOf,
  type IsolatedAppOptions,
  isolatedApp,
  type MakeAppOptions,
  makeApp,
  type PlatformServices,
  WebDist,
  webFrom,
} from "./app/index.ts"
export { Catalog, Planner } from "./catalog/index.ts"
// What a sandbox writes before the clock opens it (`ready`'s presence): the file's name and shape.
export {
  Alarms,
  CLOCK_FILE_NAME,
  CLOCK_FILE_VERSION,
  ClockFile,
  LocalZone,
  SystemZone,
} from "./clock/index.ts"
export { NotificationCenter } from "./notifications/index.ts"
export {
  ACCESS_PIPE_FLAG,
  AccessToken,
  AppInfo,
  AUTHORED_FOLDER,
  ChildEnvIsolated,
  checkNotSandboxHome,
  Home,
  type HomeFileTooNew,
  isolatedUserHome,
  isWithin,
  linkOf,
  makeAccessToken,
  PID_FILE,
  PLUGINS_DATA_FOLDER,
  ProjectFolder,
  realPathOf,
  SANDBOX_MARKER_FILE,
  takeAccessToken,
  useIsolatedUserHome,
} from "./platform/index.ts"
export { DynamicImportLoader, loadOrder, PluginLoader, Plugins } from "./plugins/index.ts"
// What a sandbox writes before the app opens it (`heavy`'s long past): the files' names and shapes.
// What its cues launch and write while it runs (`SandboxControl.launch`, `addPastRuns`).
export {
  Launcher,
  RUNS_FOLDER,
  RUNS_INDEX_FILE,
  RunStore,
  runNoticeKey,
} from "./runs/index.ts"
export { Keeper } from "./secrets/index.ts"
export {
  HANG_CUE,
  HeldSessions,
  PLAYED_FILE_NAME,
  PlayedFile,
  Quota,
  SCRIPTED_MODEL,
  ScriptedClaudeCode,
  ScriptedHub,
  type ScriptedOptions,
  SESSIONS_FILE_NAME,
  SessionsFile,
} from "./sessions/index.ts"
export {
  PluginSettingsStore,
  Preferences,
} from "./settings/index.ts"
export { DataSources } from "./store/index.ts"
export { BY_ME, NodeGit, Workspaces } from "./workspaces/index.ts"
