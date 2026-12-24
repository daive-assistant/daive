import { PLAIN_FILE, VAULT_FILE } from "../../keeper/index.ts"
import { ATTENTION_FILE_NAME } from "../attention/index.ts"
import { CLOCK_FILE_NAME } from "../clock/index.ts"
import { EVENTS_FOLDER } from "../events/index.ts"
import { NOTIFICATIONS_FILE_NAME } from "../notifications/index.ts"
import { PID_FILE, PLUGINS_DATA_FOLDER } from "../platform/index.ts"
import { PLUGINS_FILE_NAME } from "../plugins/index.ts"
import { RADAR_FILE_NAME } from "../radar/index.ts"
import { REVIEWS_FOLDER } from "../reviews/index.ts"
import { OFFER_APPROVALS_FILE_NAME, SESSIONS_FILE_NAME } from "../sessions/index.ts"
import { SETTINGS_FILE_NAME } from "../settings/index.ts"
import { STORE_FOLDER } from "../store/index.ts"
import { SNAPSHOTS_FOLDER, WORKSPACES_FILE } from "../workspaces/index.ts"

/**
 * The names of what a Daive keeps at the root of its home: one of them tells a home that holds
 * a Daive's state (a sandbox's own home holds them too, beside its mark).
 */
export const CORE_STATE_NAMES: ReadonlyArray<string> = [
  PID_FILE,
  PLUGINS_DATA_FOLDER,
  PLUGINS_FILE_NAME,
  SESSIONS_FILE_NAME,
  WORKSPACES_FILE,
  SETTINGS_FILE_NAME,
  VAULT_FILE,
  PLAIN_FILE,
  STORE_FOLDER,
  EVENTS_FOLDER,
  NOTIFICATIONS_FILE_NAME,
  CLOCK_FILE_NAME,
  ATTENTION_FILE_NAME,
  REVIEWS_FOLDER,
  SNAPSHOTS_FOLDER,
  RADAR_FILE_NAME,
  OFFER_APPROVALS_FILE_NAME,
]
