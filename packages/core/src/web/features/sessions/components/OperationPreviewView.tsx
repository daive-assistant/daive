import type { OperationPreview } from "@daive/sdk/contracts"
import { TextView, useText } from "@daive/sdk/i18n/react"
import { Markdown } from "@daive/sdk/ui/content"

/**
 * What a yes to a write does, drawn from its preview: what it acts on, the text that will leave as
 * it will leave (to the letter when it is `plain`), and its other effects. The confirm card of a session draws it.
 */
export const OperationPreviewView = ({ preview }: { readonly preview: OperationPreview }) => {
  const text = useText()
  return (
    <>
      {preview.target === null ? null : (
        <p className="min-w-0 truncate font-medium text-primary">{preview.target.label}</p>
      )}
      {preview.text === null ? null : (
        <div className="rounded-lg border border-subtle bg-surface px-3 py-2">
          {preview.plain === true ? (
            <p className="whitespace-pre-wrap break-words text-primary">{preview.text}</p>
          ) : (
            <Markdown source={preview.text} variant="conversation" />
          )}
        </div>
      )}
      {preview.facts.length === 0 ? null : (
        <ul className="flex flex-col gap-1">
          {preview.facts.map((fact) => (
            <li key={`${text(fact.label)}:${fact.value}`} className="flex gap-2">
              <span className="text-secondary">
                <TextView text={fact.label} />
              </span>
              <span className="text-primary">{fact.value}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
