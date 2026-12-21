import { Chip } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { MessagesSquare } from "lucide-react"
import { sessionAtom } from "../data/sessions.ts"

/**
 * A session as a chip: its name, a link to its page (the host's `SessionLink`). It reads its one
 * session, never the list: another session that changes does not draw it again.
 */
export const SessionLink = ({ session }: { readonly session: string }) => {
  const found = useAtomValue(sessionAtom(session))
  return (
    <Chip icon={MessagesSquare} href={hrefOf(`/sessions/${session}`)}>
      {found?.title ?? session}
    </Chip>
  )
}
