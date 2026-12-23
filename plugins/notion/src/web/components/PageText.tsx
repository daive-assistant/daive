import { useT } from "@daive/sdk/i18n/react"
import { Avatar, Banner, Button, RelativeTime } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import { ExternalLink, FileX, Scissors } from "lucide-react"
import { useMemo } from "react"
import { NotionMessages } from "../../messages.ts"
import type { NotionPage, PageComment, PageText as Text } from "../../shared/index.ts"
import { notionHref } from "../model/page.ts"
import { shownText } from "../model/text.ts"

/**
 * The text of a page as it was last read here, to read and not to edit. Images are links and
 * nothing here calls Notion; what Markdown cannot say is a link to the page there.
 */
export const PageText = ({ page, text }: { readonly page: NotionPage; readonly text: Text }) => {
  const t = useT(NotionMessages)
  const url = notionHref(page)
  const shown = useMemo(
    () =>
      shownText(text.markdown, url, {
        notShown: t("page.notShown"),
        image: t("page.image"),
        untitled: t("page.untitled"),
        mention: (name) => t("page.mention", { name }),
        range: (start, end) => t("value.range", { start, end }),
      }),
    [text.markdown, url, t],
  )
  const openThere = (
    <Button size="sm" variant="secondary" icon={ExternalLink} href={url} target="_blank">
      {t("page.openInNotion")}
    </Button>
  )
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {text.truncated ? (
        <Banner tone="info" icon={Scissors} actions={openThere}>
          {t("page.truncated")}
        </Banner>
      ) : null}
      {shown.markdown === "" ? (
        <p className="text-body text-tertiary">{t("page.empty")}</p>
      ) : (
        <Markdown variant="compact" source={shown.markdown} />
      )}
      {shown.notShown === 0 ? null : (
        <p className="flex items-center gap-1.5 text-small text-secondary">
          <FileX aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="rounded-sm underline-offset-2 hover:text-primary hover:underline"
          >
            {t("page.notShown.count", { count: shown.notShown })}
          </a>
        </p>
      )}
    </div>
  )
}

/** The open comments of a page, each as plain text: who, when, what. */
export const PageComments = ({ comments }: { readonly comments: ReadonlyArray<PageComment> }) => {
  const t = useT(NotionMessages)
  if (comments.length === 0) {
    return <p className="text-body text-tertiary">{t("page.comments.none")}</p>
  }
  return (
    <ol className="flex flex-col gap-3">
      {comments.map((comment) => {
        const at = Date.parse(comment.at)
        return (
          <li key={comment.id} className="flex gap-2">
            <Avatar
              name={comment.author === "" ? "?" : comment.author}
              size="sm"
              labelled={false}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="flex flex-wrap items-center gap-x-2 text-small text-secondary">
                <span className="font-medium text-primary">
                  {comment.author || t("page.someone")}
                </span>
                {Number.isNaN(at) ? null : <RelativeTime at={at} />}
              </p>
              <p className="whitespace-pre-wrap break-words text-body text-primary">
                {comment.text}
              </p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
