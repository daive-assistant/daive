import type { DrawnOutput, Run } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  CopyButton,
  downloadText,
  JsonTree,
  Menu,
  Section,
  SegmentedControl,
} from "@daive/sdk/ui"
import { jsonOfOutput, markdownOfOutput, OutputView, outputFileNameOf } from "@daive/sdk/web"
import { ChevronDown, Download } from "lucide-react"
import { useState } from "react"
import { RunsWebMessages } from "../messages.ts"
import { ReadOutsideBadge } from "./RunBadges.tsx"

/**
 * "Output": what the run gave back as its action declares it, drawn as fields or a text; copied
 * as Markdown, exported as JSON or Markdown, or read as JSON.
 */
export const OutputCard = ({ run, drawn }: { readonly run: Run; readonly drawn: DrawnOutput }) => {
  const t = useT(RunsWebMessages)
  const show = useText()
  const [shown, setShown] = useState<"drawn" | "json">("drawn")
  const markdown = () => markdownOfOutput(drawn, run.outputs, (spec) => show(spec.label))
  return (
    <Section
      title={t("output.title")}
      actions={
        <div className="flex items-center gap-1.5">
          {run.readOutside ? <ReadOutsideBadge /> : null}
          <SegmentedControl
            size="sm"
            aria-label={t("output.showJsonHint")}
            value={shown}
            onChange={setShown}
            options={[
              { value: "drawn", label: t("output.title") },
              { value: "json", label: t("output.showJson") },
            ]}
          />
          <CopyButton value={markdown} label={t("output.copy")} />
          <Menu
            align="end"
            trigger={
              <Button variant="secondary" size="sm" icon={Download} iconEnd={ChevronDown}>
                {t("output.export")}
              </Button>
            }
            items={[
              {
                key: "json",
                label: t("output.exportJson"),
                onSelect: () =>
                  downloadText(
                    outputFileNameOf(run, "json"),
                    "application/json",
                    jsonOfOutput(drawn, run.outputs),
                  ),
              },
              {
                key: "md",
                label: t("output.exportMarkdown"),
                onSelect: () =>
                  downloadText(outputFileNameOf(run, "md"), "text/markdown", markdown()),
              },
            ]}
          />
        </div>
      }
    >
      <div
        data-testid="run-output"
        className="rounded-xl border border-default bg-raised px-4 py-3 shadow-xs"
      >
        {shown === "json" ? (
          <JsonTree
            value={JSON.parse(jsonOfOutput(drawn, run.outputs))}
            label={t("output.showJson")}
          />
        ) : (
          <OutputView drawn={drawn} outputs={run.outputs} />
        )}
      </div>
    </Section>
  )
}
