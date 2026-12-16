/**
 * Sample data of the gallery: it stands for content written by someone else (a merge request
 * description, a script), so it is not translated.
 */

export const SAMPLE_MARKDOWN = `## Fix the login redirect

The redirect after login dropped the \`next\` parameter. This change keeps it, and refuses any
address outside the app (see [the OWASP note](https://owasp.org/www-community/attacks/open_redirect)).

- [x] Keep \`next\` through the OAuth round trip
- [x] Refuse external addresses
- [ ] Add an end-to-end test

> [!warning]
> The old cookie is still read for a week.

| Check | Before | After |
| --- | --- | --- |
| Unit tests | 412 | 418 |
| Bundle size | 212 KB | 212 KB |

\`\`\`ts
const safeNext = (next: string) => (next.startsWith("/") && !next.startsWith("//") ? next : "/")
\`\`\`

Raw HTML is dropped: <script>alert("no")</script> and [a bad link](javascript:alert(1)) stays text.
Related to team/api!42.
`

export const SAMPLE_CODE = `#!/usr/bin/env bash
set -euo pipefail

branch="$(git rev-parse --abbrev-ref HEAD)"
echo "ready=$([ -z "$(git status --porcelain)" ] && echo true || echo false)" >> "$DAIVE_OUTPUT"
echo "branch=$branch" >> "$DAIVE_OUTPUT"
`

export const SAMPLE_ERROR = `RpcClientError: connect ECONNREFUSED 127.0.0.1:3190
    at WebSocket.onError (client.ts:88:13)`
