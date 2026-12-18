# Settings

Settings › Plugins › GitLab. The page of merge requests asks for the address and the token until both are set.

| Setting | What it is | Default |
|---|---|---|
| Instance address | The address of my GitLab, with no path (`https://gitlab.example.com`). | none |
| Token | A personal access token with the `read_api` scope, or `api` to write on GitLab. It goes to the vault, is never shown again (only whether it is set and its last four characters), and never reaches the environment, a log, an event or a notification. | none |
| Read every | How often Daive reads GitLab while one of its pages is shown, in seconds, between 15 and 3600. It reads less often when no page is shown. | 60 |
| Merge requests to sync | The queries that say which open merge requests Daive reads, one per item of the list (Enter adds one). | `author:@me`, `assignee:@me`, `reviewer:@me` |
| Review label | The label that says a merge request waits for its review. | `RFR` |
| Service accounts | How the names of service accounts (review bots) start: their threads do not count as a review. | `sa_` |
| Allow Daive to write on GitLab | Off, Daive only reads. On, an agent may post a review and my scripts may write through the [functions](functions.md), each write waiting for my yes, showing what leaves, unless a script I approved declares it. The token then needs the `api` scope. | off |

## Allow Daive to write on GitLab {#allow-writes}

`allowWrites` is the switch of every write the plugin has: a review an agent posts, and the writes of the [functions](functions.md) (labels, reviewers, a comment, a draft review, a thread resolved, a description, a manual job started, an approval). See [Writing on GitLab](index.md#writing-on-gitlab). It is off until I turn it on, and the token's scope follows it:

- **Off**: Daive only reads, with `read_api`. A write is refused with that reason before any card is shown, and one approved beforehand is refused all the same.
- **On**: an agent or a script may write, which needs a token with `api`. Each write still shows exactly what leaves and waits for my yes, whatever the permission mode and whatever launched it, an automation acting alone included. An agent in a run a plugin launched by itself is refused before any card; a script there waits for my yes. Only a write that a script I approved declares in its `writes` leaves without the card (see [Writing on GitLab](index.md#writing-on-gitlab)).

A team that wants it on for everyone fixes it in `daive.config.ts`: `["@daive/plugin-gitlab", { allowWrites: true }]`. Fixing it only lifts the switch: each write still asks, as above.

## Merge requests to sync

Each query is a filter, in the language of the views: `project:team/api AND label:backend`, `reviewer:@me AND NOT draft`, `author:alice OR author:bob` (`me` and `@me` are my account). Daive syncs the open merge requests any of them keeps, each once; every view, the two fixed ones included, filters those.

- Each query is one list read from GitLab, which narrows it by what it can: a project or a group (`project:`), a person (`author:`, `reviewer:`, `assignee:`, one each), labels, drafts, a branch with no `*`. What it cannot narrow (a stage, `OR`, a title) Daive checks once the merge request is read: such a query reads more of GitLab, so I narrow it by a project or a person when I can.
- A query reads 500 merge requests at most, the most recently updated first. When GitLab holds more, the list says so.
- A query that is not a filter is refused when I save, with why.
- Changing the queries reads GitLab again at once, telling nothing of what was already there. An empty list syncs nothing.

**Test connection** reads who the token belongs to, the version of the instance, the token's scopes and its expiry. While writing is off, it tells me when the token only reads; while it is on, whether the token can write (it needs `api`). A token that only reads is the one to use when Daive should never write.

A project may fix any of these values for its team in `daive.config.ts` with `["@daive/plugin-gitlab", { readyLabel: "ready" }]`. A fixed value wins over the saved one and is shown read only. The token is never fixed there: the file is committed.
