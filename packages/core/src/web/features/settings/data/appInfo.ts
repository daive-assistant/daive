import { DaiveClient } from "@daive/sdk/web"

/** What the server is: its mode, version, project and home (`ListAppInfo`). */
export const appInfoAtom = DaiveClient.query("ListAppInfo", undefined)
