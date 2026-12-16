import { TextView } from "@daive/sdk/i18n/react"
import type { ToastInput } from "@daive/sdk/ui"
import type { HostToast } from "@daive/sdk/web"

/** A plugin's toast as the components' toaster draws it: its texts in the reader's language. */
export const toastOf = ({ title, body, tone, action }: HostToast): ToastInput => ({
  tone,
  title: (
    <>
      <TextView text={title} />
      {body === undefined ? null : (
        <span className="block text-small text-secondary">
          <TextView text={body} />
        </span>
      )}
    </>
  ),
  ...(action === undefined
    ? {}
    : { action: { label: <TextView text={action.label} />, onClick: action.onClick } }),
})
