# Settings

Settings › Plugins › GitLab. The page of merge requests asks for the address and the token until both are set.

| Setting | What it is | Default |
|---|---|---|
| Instance address | The address of my GitLab, with no path (`https://gitlab.example.com`). | none |
| Token | A personal access token with the `read_api` scope. It goes to the vault, is never shown again (only whether it is set and its last four characters), and never reaches the environment, a log, an event or a notification. | none |
| Read every | How often Daive reads GitLab while one of its pages is shown, in seconds, between 15 and 3600. It reads less often when no page is shown. | 60 |
| Review label | The label that says a merge request waits for its review. | `RFR` |
| Service accounts | How the names of service accounts (review bots) start: their threads do not count as a review. | `sa_` |

**Test connection** reads who the token belongs to, the version of the instance, the token's scopes and its expiry, and tells me when the token can write: a token that only reads is the one to use.

A project may fix any of these values for its team in `daive.config.ts` with `["@daive/plugin-gitlab", { readyLabel: "ready" }]`. A fixed value wins over the saved one and is shown read only. The token is never fixed there: the file is committed.
