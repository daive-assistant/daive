import { setting } from "@daive/sdk/plugin"
import { KnowledgeMessages as M } from "../messages.ts"

export const NEO4J_URL = "http://localhost:7474"
export const OLLAMA_URL = "http://localhost:11434"
export const EMBEDDINGS_MODEL = "embeddinggemma"

/** Settings › Plugins › Knowledge. The password lives in the vault, which alone sends it. */
export const SETTINGS = {
  url: setting.url({
    label: M.text("settings.url"),
    help: M.text("settings.url.help"),
    default: NEO4J_URL,
    section: M.text("settings.base"),
  }),
  database: setting.text({
    label: M.text("settings.database"),
    pattern: "^[A-Za-z][A-Za-z0-9.-]{0,62}$",
    default: "neo4j",
    section: M.text("settings.base"),
  }),
  user: setting.text({
    label: M.text("settings.user"),
    default: "neo4j",
    section: M.text("settings.base"),
  }),
  password: setting.secret({
    sentTo: "url",
    label: M.text("settings.password"),
    help: M.text("settings.password.help"),
    required: true,
    section: M.text("settings.base"),
  }),
  embeddingsUrl: setting.url({
    label: M.text("settings.embeddingsUrl"),
    help: M.text("settings.embeddingsUrl.help"),
    default: OLLAMA_URL,
    section: M.text("settings.embeddings"),
  }),
  embeddingsModel: setting.text({
    label: M.text("settings.embeddingsModel"),
    help: M.text("settings.embeddingsModel.help"),
    default: EMBEDDINGS_MODEL,
    section: M.text("settings.embeddings"),
  }),
  /** The one exception to « a write asks » here: mine alone, a project cannot fix it. */
  writesAlone: setting.origins({
    label: M.text("settings.writesAlone"),
    help: M.text("settings.writesAlone.help"),
    placeholder: NEO4J_URL,
    section: M.text("settings.claude"),
  }),
  skipWorkspaces: setting.list({
    label: M.text("settings.skipWorkspaces"),
    help: M.text("settings.skipWorkspaces.help"),
    section: M.text("settings.claude"),
  }),
}
