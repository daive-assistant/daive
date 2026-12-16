import type { GitFile } from "@daive/sdk/contracts"
import { Chip, MiddleTruncate } from "@daive/sdk/ui"
import { codeLabelOf, codeToneOf } from "../model/workspacesModel.ts"

/** Changed files with their porcelain code (`M`, `A`, `??`…), mono, paths middle-truncated. */
export const GitFiles = ({
  files,
  label,
}: {
  readonly files: ReadonlyArray<GitFile>
  readonly label: string
}) => (
  <ul aria-label={label} className="flex flex-col gap-1">
    {files.map((file) => (
      <li key={file.path} className="flex min-w-0 items-center gap-2">
        <Chip tone={codeToneOf(file)} mono className="w-9 shrink-0 justify-center">
          {codeLabelOf(file)}
        </Chip>
        <MiddleTruncate text={file.path} className="min-w-0 text-mono-sm text-secondary" />
      </li>
    ))}
  </ul>
)
