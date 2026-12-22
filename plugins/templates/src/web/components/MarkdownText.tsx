import { useT } from "@daive/sdk/i18n/react"
import { CopyButton, EmptyState, SegmentedControl } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import { FileText } from "lucide-react"
import { useState } from "react"
import { TemplatesMessages } from "../../messages.ts"

/** The text a Markdown template gives: as it reads, or its Markdown, which I copy. */
export const MarkdownText = ({ text }: { readonly text: string }) => {
  const t = useT(TemplatesMessages)
  const [shown, setShown] = useState<"rendered" | "source">("rendered")
  return (
    <div className="flex min-h-0 flex-col" data-testid="template-markdown">
      <div className="flex items-center gap-2 px-4 pt-3">
        <SegmentedControl
          size="sm"
          aria-label={t("markdown.shown")}
          value={shown}
          onChange={setShown}
          options={[
            { value: "rendered", label: t("markdown.rendered") },
            { value: "source", label: t("markdown.source") },
          ]}
        />
        <span className="ml-auto">
          <CopyButton value={text} label={t("markdown.copy")} showSaid />
        </span>
      </div>
      {text.trim() === "" ? (
        <EmptyState
          size="section"
          framed={false}
          icon={FileText}
          title={t("markdown.empty")}
          description={t("markdown.emptyHelp")}
        />
      ) : shown === "rendered" ? (
        <Markdown source={text} className="min-w-0 px-4 py-3" />
      ) : (
        <pre className="min-w-0 px-4 py-3 font-mono text-mono-sm break-words whitespace-pre-wrap text-primary">
          {text}
        </pre>
      )}
    </div>
  )
}
