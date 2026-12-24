import { type Issue, issueText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, IssueList } from "@daive/sdk/ui"
import { TriangleAlert } from "lucide-react"
import { StoresMessages } from "../../messages.ts"

/** An item its schema no longer fits: what to mend, field by field. */
export const Unfit = ({ issues }: { readonly issues: ReadonlyArray<Issue> }) => {
  const t = useT(StoresMessages)
  return (
    <Banner tone="warning" icon={TriangleAlert}>
      <p className="font-medium">{t("item.unfit")}</p>
      <IssueList
        className="mt-1"
        issues={issues.map((one, at) => (
          <span key={at}>
            {one.at === undefined ? null : (
              <code className="font-mono text-mono-sm">{one.at} </code>
            )}
            <TextView text={issueText(one)} />
          </span>
        ))}
      />
    </Banner>
  )
}
