/**
 * The platform context: what every other context builds on. The home and its versioned files,
 * the allow-listed child environments, what the server is, `LocalOnly`, the `Redactor` that
 * scrubs secrets out of text, the plugins' doors on `127.0.0.1` (`LoopbackGates`) and their long
 * processes (`ServedProcesses`), what a model is told (`MODEL_TEXTS`), the one way a command runs in
 * my own shell (`ShellCommands`), and the checks the real entry runs on its state root before it
 * makes anything.
 */
export {
  type AccessHeaders,
  AccessToken,
  linkOf,
  makeAccessToken,
  needsAccess,
  routedPathOf,
  sameToken,
  tokenOf,
} from "./AccessToken.ts"
export { AppInfo } from "./AppInfo.ts"
export {
  ChildEnvFromProcess,
  ChildEnvIsolated,
  type IsolatedCli,
  isolatedUserHome,
  useIsolatedUserHome,
} from "./ChildEnv.ts"
export {
  ACCESS_PIPE_FD,
  ACCESS_PIPE_FLAG,
  CORE_PACKAGE,
  DaiveConfig,
  ProjectFolder,
  takeAccessToken,
  takeHanded,
} from "./Config.ts"
export { Confinement } from "./Confinement.ts"
export {
  absolutePath,
  BASE_ALLOW,
  beyondBase,
  CLAUDE_CODE_ALLOW,
  claudeCodeEnvOf,
  FORCED_GIT_CONFIG,
  gitEnvOf,
  pick,
} from "./childEnvAllowList.ts"
export { claudeFolderOf } from "./claudeFolder.ts"
export {
  cleanOutput,
  NOTHING_PRINTED,
  OUTPUT_CUT,
  type Printed,
  printedAfter,
  printedText,
  type ShellCall,
  shellCallOf,
} from "./commandOutput.ts"
export { DevChannel } from "./DevChannel.ts"
export {
  AUTHORED_FOLDER,
  AuthoredFolderReserved,
  type FileSpec,
  Home,
  HomeFileTooNew,
  type HomeOptions,
  isReservedFolder,
  type JsonFile,
  PID_FILE,
  PLUGINS_DATA_FOLDER,
  RESERVED_PROJECT_FOLDERS,
} from "./Home.ts"
export { type Caller, isLocal, LocalOnly } from "./LocalOnly.ts"
export { LoopbackGates } from "./LoopbackGates.ts"
export { MODEL_TEXTS } from "./ModelTexts.ts"
export { type Busy, PluginGate, SETTLE_MS } from "./PluginGate.ts"
export { isWithin, realPathOf } from "./paths.ts"
export {
  REDACTED_MARK,
  REDACTED_MIN_LENGTH,
  Redactor,
  scrubPatterns,
  scrubWith,
} from "./Redactor.ts"
export { HEARTBEAT_EVERY, PlatformHandlers } from "./rpc/PlatformHandlers.ts"
export { SERVED_FILE, ServedProcesses, type ServedProcessesOptions } from "./ServedProcesses.ts"
export { type CommandRan, type Outputs, ShellCommands, type ShellRun } from "./ShellCommands.ts"
export {
  checkNotSandboxHome,
  checkStateIgnored,
  checkStateRoot,
  committedRefusal,
  SANDBOX_MARKER_FILE,
  type StateInGit,
  StateRootRefused,
  stateInGit,
} from "./StateRoot.ts"
