import { fingerprint, issueOf } from "@daive/sdk/contracts"
import { Result, Schema } from "effect"
import { KnowledgeMessages as M } from "../../../messages.ts"
import { Ontology, type OntologyState, ontologyIssues } from "../../../shared/index.ts"

/** The text of an ontology's file. Pure. */

const encode = Schema.encodeSync(Ontology)
const decode = Schema.decodeUnknownResult(Schema.fromJsonString(Ontology))

export const ontologyText = (document: Ontology): string =>
  `${JSON.stringify(encode(document), null, 2)}\n`

/** What the `text` of `file` says, or why it does not read. */
export const readOntology = (text: string, file: string): OntologyState => {
  const read = decode(text)
  const digest = fingerprint(text)
  return Result.isFailure(read)
    ? {
        document: null,
        issues: [issueOf(M.text("ontology.unreadable", { reason: read.failure.message }))],
        digest,
        file,
      }
    : { document: read.success, issues: ontologyIssues(read.success), digest, file }
}
