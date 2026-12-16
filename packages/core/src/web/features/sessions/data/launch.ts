import { DaiveClient } from "@daive/sdk/web"

/** Makes a session in a workspace's folder (the new session dialog); it starts with its first message. */
export const createSessionAtom = DaiveClient.mutation("CreateSession")
