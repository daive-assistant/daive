import { useT } from "@daive/sdk/i18n/react"
import { RelativeTime } from "@daive/sdk/ui"
import { SessionLink } from "@daive/sdk/web"
import { KnowledgeMessages } from "../../messages.ts"
import type { Proof } from "../../shared/index.ts"
import { By, OutsideBadge } from "./looks.tsx"

/** Where something comes from: who, when, the session it was learned in, the sentence that says it. */
export const ProofView = ({ proof }: { readonly proof: Proof }) => {
  const t = useT(KnowledgeMessages)
  return (
    <div className="flex min-w-0 flex-col gap-2 text-small text-secondary">
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <By by={proof.by} />
        <RelativeTime at={proof.at} />
        <OutsideBadge proof={proof} />
      </p>
      {proof.session === null && proof.source === null ? null : (
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span>{t("proof.from")}</span>
          {proof.session === null ? null : <SessionLink session={proof.session} />}
          {proof.source === null ? null : (
            <span className="min-w-0 break-words">{proof.source}</span>
          )}
        </p>
      )}
      {proof.quote === null ? null : (
        <blockquote className="border-l-2 border-strong pl-3 break-words text-primary">
          {proof.quote}
        </blockquote>
      )}
    </div>
  )
}
