import { event, field } from "@daive/sdk/plugin"
import { NotionMessages as M } from "../messages.ts"
import { DRIFT_FIELDS } from "./model.ts"

/**
 * What happens to a page, as the plugin records it (`notion.page.<name>`, about the entity `page`):
 * a reference and names of fields only, never a title nor a text, which others write.
 */
export const EVENTS = {
  page: {
    changedUnderWork: event({
      label: M.text("event.changedUnderWork"),
      description:
        "Notion changed a page since a session that is still under way read it: what moved (text, title, status), never its words. Once, until the person reacts.",
      fields: { fields: field.list(field.choice(DRIFT_FIELDS)) },
      notice: {
        level: "attention",
        label: M.text("notice.changedUnderWork"),
        help: M.text("notice.changedUnderWork.help"),
      },
    }),
  },
}
