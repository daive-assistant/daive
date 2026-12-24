/**
 * The project context: what a project is written with (`defineConfig`), and how a process reads
 * one (`loadProject`) into the list of its plugins, each read from where it lies (`PluginSource`).
 * It runs no server: the server, the web build and the command line all start from it.
 */
export {
  type Batch,
  batchOf,
  type Change,
  changeOf,
  isServerSource,
  type LocalPlugin,
} from "./changes.ts"
export {
  RELOAD_ANSWER_MS,
  type ReloadAsked,
  type Reloaded,
  type ReloadPlugins,
  type RestartAsked,
  type SwapOutcome,
  toCommandOf,
  toServerOf,
} from "./devMessages.ts"
export { isInstalled, ownPluginsOf } from "./localPlugins.ts"
export {
  bridgesOf,
  DuplicatePluginId,
  distinctSources,
  entriesOf,
  exportedEntries,
  PLUGIN_ENTRY_NAMES,
  type PluginEntries,
  PluginEntriesRefused,
  type PluginEntryName,
  PluginManifestRefused,
  type PluginOrigin,
  type PluginSource,
  sourceAt,
} from "./PluginSource.ts"
export {
  decodeProjectConfig,
  defineConfig,
  loadProject,
  PluginEntry,
  PluginOptions,
  PROJECT_CONFIG_FILE,
  PROJECT_STATE_FOLDER,
  ProjectConfig,
  type ProjectDescriptor,
  type ProjectProblem,
  ProjectRefused,
  SHARED_MODULES,
} from "./Project.ts"
export { type PluginQuestions, type Question, questionsOf } from "./questions.ts"
