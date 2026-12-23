/**
 * The variables context: the constants of the project, typed, one file each
 * (`variables/<name>.json`, in git), and which of them I approved on this machine. The catalog
 * lists them for what may use them (`CatalogSources.variables`, given by the app).
 */
export { VARIABLE_APPROVALS_FILE_NAME, VariableStore } from "./application/VariableStore.ts"
export { SchemasNow } from "./ports/SchemasNow.ts"
export { VariableHandlers } from "./rpc/handlers.ts"
