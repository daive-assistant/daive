import type { PageContext, PageContextValue, Sensitivity } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, EmptyState } from "@daive/sdk/ui"
import { onPageContextChange, readPageContext, usePath } from "@daive/sdk/web"
import { Check, Copy, ScanEye } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { DevtoolsWebMessages } from "../messages.ts"

/** The page context now, read again when the address changes and when a part comes or goes. */
const useLivePageContext = (): PageContext => {
  const path = usePath()
  const [context, setContext] = useState(readPageContext)
  useEffect(() => {
    void path
    setContext(readPageContext())
    return onPageContextChange(() => setContext(readPageContext()))
  }, [path])
  return context
}

/**
 * "Page context": what the page shows right now, live; each part with its fields, each field
 * with its sensitivity class told in words.
 */
export const PageContextTab = () => {
  const t = useT(DevtoolsWebMessages)
  const context = useLivePageContext()
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 text-secondary text-small">{t("pageContextIntro")}</p>
        <Button
          size="sm"
          variant="secondary"
          icon={copied ? Check : Copy}
          onClick={() => {
            void navigator.clipboard
              ?.writeText(JSON.stringify(context, null, 2))
              .then(() => setCopied(true))
          }}
        >
          {copied ? t("copied") : t("copyContext")}
        </Button>
      </div>
      <PageContextView context={context} />
    </div>
  )
}

/** A page context, its address and route, then each part and its fields. */
export const PageContextView = ({ context }: { readonly context: PageContext }) => {
  const t = useT(DevtoolsWebMessages)
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-small">
        <dt className="text-secondary">{t("pagePath")}</dt>
        <dd className="min-w-0 break-all font-mono text-mono-sm text-primary">{context.path}</dd>
        <dt className="text-secondary">{t("pageRoute")}</dt>
        <dd className="min-w-0 break-all font-mono text-mono-sm text-primary">
          {context.route ?? t("noRoute")}
        </dd>
        <dt className="text-secondary">{t("pageTitle")}</dt>
        <dd className="min-w-0 text-primary">{context.title}</dd>
      </dl>
      {context.parts.length === 0 ? (
        <EmptyState size="inline" icon={ScanEye} title={t("partsEmpty")} />
      ) : (
        <ul className="flex flex-col gap-3">
          {context.parts.map((part, index) => (
            <li key={`${part.owner}-${part.kind}-${String(index)}`}>
              <Part owner={part.owner} kind={part.kind} fields={part.fields} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const Part = ({
  owner,
  kind,
  fields,
}: {
  readonly owner: string
  readonly kind: string
  readonly fields: PageContext["parts"][number]["fields"]
}) => {
  const t = useT(DevtoolsWebMessages)
  const id = useId()
  const name = `${owner} · ${kind}`
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-2 rounded-xl border border-default bg-surface p-3"
    >
      <h3 id={id} className="font-mono text-mono-sm text-primary">
        <span className="sr-only">{t("fieldsOf", { part: name })}</span>
        <span aria-hidden>{name}</span>
      </h3>
      <dl className="flex flex-col gap-1.5">
        {Object.entries(fields).map(([field, { value, sensitivity }]) => (
          <div key={field} className="flex flex-wrap items-baseline gap-x-2 text-small">
            <dt className="font-mono text-mono-sm text-secondary">{field}</dt>
            <dd className="min-w-0 flex-1 break-words text-primary">
              <Value value={value} />
            </dd>
            <dd className="shrink-0">
              <SensitivityTag sensitivity={sensitivity} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const Value = ({ value }: { readonly value: PageContextValue }) => {
  const t = useT(DevtoolsWebMessages)
  if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) {
    return <span className="text-tertiary italic">{t("valueEmpty")}</span>
  }
  if (Array.isArray(value)) return <>{value.join(", ")}</>
  return <>{String(value)}</>
}

/** A field's class, in words: never a color alone. */
const SensitivityTag = ({ sensitivity }: { readonly sensitivity: Sensitivity }) => {
  const t = useT(DevtoolsWebMessages)
  return (
    <span className="rounded-full border border-subtle bg-sunken px-1.5 text-caption text-secondary">
      {t(`sensitivity.${sensitivity}`)}
    </span>
  )
}
