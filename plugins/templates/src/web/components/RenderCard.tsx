import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, Skeleton } from "@daive/sdk/ui"
import { causeTextOf, hrefOf, type ToolCardProps } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, History, LayoutTemplate, Play } from "lucide-react"
import { TemplatesMessages } from "../../messages.ts"
import { renderAtom } from "../data/atoms.ts"
import { templateRoute } from "../routes.ts"
import { MarkdownText } from "./MarkdownText.tsx"
import { TemplateFrame } from "./TemplateFrame.tsx"

/** What `templates_render` answers when it showed a view: its number. */
const Shown = Schema.Struct({ shown: Schema.Literal(true), view: Schema.String })
const decodeShown = Schema.decodeUnknownOption(Schema.fromJsonString(Shown))

/** The render `id`, as Claude showed it: a view with the data and the code of then, or a text. */
const View = ({ id }: { readonly id: string }) => {
  const t = useT(TemplatesMessages)
  const read = useAtomValue(renderAtom(id))
  if (AsyncResult.isFailure(read)) {
    return (
      <Banner tone="neutral">
        <TextView text={causeTextOf(read.cause)} />
      </Banner>
    )
  }
  if (!AsyncResult.isSuccess(read)) return <Skeleton className="h-60 w-full rounded-xl" />
  const { template, title, inputs, data, run, now, content } = read.value
  const markdown = content._tag === "Markdown"
  return (
    <article
      className="overflow-hidden rounded-xl border border-default bg-raised"
      data-testid="template-view"
    >
      <header className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 border-b border-subtle bg-surface px-3 py-1">
        <LayoutTemplate aria-hidden className="size-4 shrink-0 text-tertiary" />
        <h3 className="min-w-0 truncate text-small font-medium text-primary">{title}</h3>
        <span className="ml-auto flex items-center gap-1">
          {run === null ? null : (
            <Button variant="ghost" size="sm" icon={Play} href={hrefOf(`/runs/${run}`)}>
              {t("render.openRun")}
            </Button>
          )}
          {now === "gone" ? null : (
            <Button
              variant="ghost"
              size="sm"
              icon={ArrowUpRight}
              href={hrefOf(templateRoute(template))}
            >
              {t("render.openTemplate")}
            </Button>
          )}
        </span>
      </header>
      {now === "same" ? null : (
        <p className="flex items-center gap-1.5 border-b border-subtle px-3 py-1.5 text-small text-secondary">
          <History aria-hidden className="size-3.5 shrink-0" />
          {t(
            now === "changed"
              ? markdown
                ? "render.changedMarkdown"
                : "render.changed"
              : markdown
                ? "render.goneMarkdown"
                : "render.gone",
          )}
        </p>
      )}
      {markdown ? (
        <MarkdownText text={content.text} />
      ) : (
        <TemplateFrame
          code={content.code}
          title={title}
          inputs={inputs}
          data={data}
          fit="content"
        />
      )}
    </article>
  )
}

/** A template shown in a conversation, under the call of `templates_render` that showed it. */
export const RenderCard = ({ result }: ToolCardProps) => {
  const t = useT(TemplatesMessages)
  if (result === null) return <Skeleton className="h-60 w-full rounded-xl" />
  const shown = result.isError ? null : Option.getOrNull(decodeShown(result.text))
  if (shown !== null) return <View id={shown.view} />
  return (
    <div className="flex flex-col gap-1">
      <p className="text-small text-secondary">{t("render.notShown")}</p>
      <p className="font-mono text-mono-sm break-words whitespace-pre-wrap text-tertiary">
        {result.text}
      </p>
    </div>
  )
}
