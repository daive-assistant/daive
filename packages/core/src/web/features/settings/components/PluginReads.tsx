import { PLUGIN_READS, type PluginRead } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { FileCode, type LucideIcon, MessagesSquare } from "lucide-react"
import { SettingsWebMessages } from "../messages.ts"

/** Each read a manifest may declare, as the settings say it. */
const READS: Readonly<
  Record<
    PluginRead,
    { readonly icon: LucideIcon; readonly text: "readsSessionEdits" | "readsConversations" }
  >
> = {
  sessionEdits: { icon: FileCode, text: "readsSessionEdits" },
  conversations: { icon: MessagesSquare, text: "readsConversations" },
}

/** What a plugin reads of my sessions, as its manifest declares it: a line each, none without. */
export const PluginReads = ({ reads }: { readonly reads: ReadonlyArray<PluginRead> }) => {
  const t = useT(SettingsWebMessages)
  return PLUGIN_READS.filter((read) => reads.includes(read)).map((read) => {
    const { icon: Icon, text } = READS[read]
    return (
      <p key={read} className="flex items-start gap-2 text-small text-secondary">
        <Icon aria-hidden className="mt-px size-3.5 shrink-0" />
        <span className="min-w-0">{t(text)}</span>
      </p>
    )
  })
}
