import { issueText } from "@daive/sdk/contracts"
import { TextView } from "@daive/sdk/i18n/react"
import type { OntologyState } from "../../shared/index.ts"

/** The file of an ontology that does not read, and why: in a sentence, so nothing but spans. */
export const FileIssues = ({ state }: { readonly state: OntologyState }) => (
  <>
    <span className="font-mono text-mono-sm break-all">{state.file}</span>
    {state.issues.map((issue, i) => (
      <span key={i} className="text-danger">
        <TextView text={issueText(issue)} />
      </span>
    ))}
  </>
)
