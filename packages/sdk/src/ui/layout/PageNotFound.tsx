import { SearchX } from "lucide-react"
import type { ReactNode } from "react"
import { Button } from "../primitives/Button.tsx"
import type { LucideIcon } from "../types.ts"
import { EmptyState } from "./EmptyState.tsx"
import { Page, PageHeader, type PageHeaderProps } from "./Page.tsx"

export interface PageNotFoundProps {
  /** "Workspace not found": the page's `h1` and the window's title. */
  readonly title: string
  /** Why, in one sentence: "Daive does not know this workspace: it may have been removed." */
  readonly description: ReactNode
  /** Where it would sit ("Workspaces /"). */
  readonly breadcrumb?: PageHeaderProps["breadcrumb"]
  /** The one way back: "See the workspaces". */
  readonly back: { readonly label: ReactNode; readonly href: string }
  readonly icon?: LucideIcon | undefined
  /** A `HelpLink`. */
  readonly help?: ReactNode
}

/**
 * The page of a thing that is not there (a session, a run, a workspace, a script, a plugin's
 * page): the header with its breadcrumb and an `h1` "… not found", then, centred in the panel,
 * why and one way back. Every detail page says "not found" this one way.
 */
export const PageNotFound = ({
  title,
  description,
  breadcrumb,
  back,
  icon = SearchX,
  help,
}: PageNotFoundProps) => (
  <Page
    width="full"
    header={
      <PageHeader
        size="detail"
        title={title}
        documentTitle={title}
        {...(breadcrumb === undefined ? {} : { breadcrumb })}
        {...(help === undefined ? {} : { help })}
      />
    }
  >
    <EmptyState
      icon={icon}
      size="hero"
      description={description}
      primary={
        <Button variant="primary" href={back.href}>
          {back.label}
        </Button>
      }
    />
  </Page>
)
