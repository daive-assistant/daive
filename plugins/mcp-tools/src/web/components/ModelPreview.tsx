import type { MyScript } from "@daive/plugin-scripts/shared"
import type { InputSpec } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { CodeBlock, CopyButton, SegmentedControl } from "@daive/sdk/ui"
import { useTypeWords } from "@daive/sdk/web"
import { Bot, Clock, FileClock, Globe, Hand, Lock, Play, Quote, Send, Users } from "lucide-react"
import { type ReactNode, useState } from "react"
import { ToolsMessages } from "../../messages.ts"
import { describedParameter, modelViewOf, mustGive } from "../../shared/modelView.ts"
import { declaredOf, type ToolDocument } from "../../shared/tool.ts"

const Fact = ({
  icon: Icon,
  children,
}: {
  readonly icon: typeof Bot
  readonly children: ReactNode
}) => (
  <li className="flex items-start gap-2 text-small text-secondary">
    <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
    <span className="min-w-0">{children}</span>
  </li>
)

const Heading = ({ children }: { readonly children: ReactNode }) => (
  <h3 className="text-caption font-medium tracking-wide text-tertiary uppercase">{children}</h3>
)

/**
 * « What Claude sees »: the tool as Claude Code receives it (its name, its description, the JSON
 * Schema of its parameters), readable or as JSON, and what Daive does around each call. It follows
 * the form as I type.
 */
export const ModelPreview = ({
  name,
  document,
  parameters,
  script,
  className,
}: {
  readonly name: string
  readonly document: ToolDocument
  readonly parameters: ReadonlyArray<InputSpec>
  readonly script: MyScript | null
  readonly className?: string | undefined
}) => {
  const t = useT(ToolsMessages)
  const typeWords = useTypeWords()
  const [mode, setMode] = useState<"readable" | "json">("readable")
  const view = modelViewOf(name === "" ? "…" : name, document, parameters)
  const declared = declaredOf(document)
  const writes = declared.writes || (script?.writes.length ?? 0) > 0
  return (
    <section
      aria-label={t("preview.title")}
      data-testid="tools-model-preview"
      className={`flex min-w-0 flex-col overflow-hidden rounded-xl border border-subtle bg-surface shadow-xs ${className ?? ""}`}
    >
      <header className="flex items-center gap-2 border-b border-subtle bg-sunken px-3.5 py-2">
        <span className="flex size-6 items-center justify-center rounded-md bg-tint-violet text-tint-violet-fg">
          <Bot aria-hidden className="size-3.5" />
        </span>
        <h2
          className="min-w-0 flex-1 truncate text-small font-medium text-primary"
          title={t("preview.help")}
        >
          {t("preview.title")}
        </h2>
        <SegmentedControl
          size="sm"
          aria-label={t("preview.title")}
          value={mode}
          onChange={setMode}
          options={[
            { value: "readable", label: t("preview.readable") },
            { value: "json", label: t("preview.json") },
          ]}
        />
      </header>
      {mode === "json" ? (
        <CodeBlock
          code={JSON.stringify(view, null, 2)}
          language="json"
          maxLines={40}
          wrap
          className="m-3"
        />
      ) : (
        <div className="flex flex-col gap-3 p-3.5">
          <div className="flex min-w-0 items-center gap-2 rounded-lg bg-sunken px-2.5 py-1.5">
            <code className="min-w-0 flex-1 font-mono text-mono-sm break-all text-accent">
              {view.name}
            </code>
            <CopyButton value={view.name} size="sm" />
          </div>
          <div className="flex flex-col gap-1">
            <Heading>{t("preview.description")}</Heading>
            {document.description.trim() === "" ? (
              <p className="text-small text-waiting">{t("preview.descriptionEmpty")}</p>
            ) : (
              <p className="text-small break-words whitespace-pre-wrap text-primary">
                {document.description}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Heading>{t("preview.parameters")}</Heading>
            {parameters.length === 0 ? (
              <p className="text-small text-tertiary">{t("preview.noParameters")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-subtle overflow-hidden rounded-lg border border-subtle">
                {parameters.map((parameter) => (
                  <li key={parameter.name} className="flex flex-col gap-0.5 px-2.5 py-1.5">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                      <code className="font-mono text-mono-sm text-primary">{parameter.name}</code>
                      <span className="min-w-0 truncate text-caption text-secondary">
                        {typeWords(parameter.type)}
                      </span>
                      {mustGive(parameter) ? (
                        <span className="text-caption font-medium text-accent">
                          {t("preview.required")}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-caption break-words text-secondary">
                      {describedParameter(parameter)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      <footer className="flex flex-col gap-1.5 border-t border-subtle px-3.5 py-2.5">
        <Heading>{t("preview.guard")}</Heading>
        <ul className="flex flex-col gap-1">
          <Fact icon={declared.everywhere ? Globe : Users}>
            {declared.everywhere ? t("preview.who.everywhere") : t("preview.who.actions")}
          </Fact>
          {writes ? (
            <Fact icon={Send}>{t("preview.guard.writes")}</Fact>
          ) : declared.confirm ? (
            <Fact icon={Hand}>{t("preview.guard.confirm")}</Fact>
          ) : script?.approved === false ? (
            <Fact icon={FileClock}>{t("preview.guard.unapproved")}</Fact>
          ) : (
            <Fact icon={Lock}>{t("preview.guard.free")}</Fact>
          )}
          {declared.outside ? <Fact icon={Quote}>{t("preview.guard.outside")}</Fact> : null}
          <Fact icon={Play}>{t("preview.guard.run")}</Fact>
          <Fact icon={Clock}>{t("preview.guard.timeout", { seconds: declared.timeout })}</Fact>
        </ul>
      </footer>
    </section>
  )
}
