# Settings

Settings › Plugins › GitHub. The two pages ask for the token until it is set.

| Setting | What it is | Default |
|---|---|---|
| Address | Where my GitHub is, with no path: `https://github.com`, or my GitHub Enterprise server. | `https://github.com` |
| Token | Typed on the vault's page, which sends it to GitHub's API once I accepted the address, and never shown again. The plugin never has it. | none |
| Read every | How often Daive reads GitHub while one of its pages is shown, in seconds, between 15 and 3600. Less often otherwise. | 60 |
| Pull requests to sync | The searches that say which open pull requests Daive reads, one per item of the list. | `author:@me`, `assignee:@me`, `review-requested:@me`, `reviewed-by:@me` |
| Service accounts | How the logins of review bots start: their threads and reviews do not count. An app of GitHub never counts. | none |
| Issues to sync | The searches that say which open issues Daive reads. | `assignee:@me` |
| Allow Daive to write on GitHub | See [Writing on GitHub](index.md#writing-on-github). | off |

## Which token

| | Classic, with the `repo` scope | Fine-grained |
|---|---|---|
| Reads | Every repository I can see, every organization | The repositories of one owner |
| Checks | All of them | Those of GitHub Actions and commit statuses: the page says that some may be missing |
| Teams | Knows a review asked of a team of mine with `read:org` | Depends on its permissions |
| Rights | **Everything I can do in my repositories, private ones included** | Only what I grant |

I take the classic one for complete lists, and the fine-grained one to keep the token narrow. The setting "Allow Daive to write" protects from an accident of Daive, not from a stolen token.

An organization that uses SAML single sign-on asks me to authorize the token for it, on GitHub. Until then, the list says how many pull requests it could not read.

**Test connection** reads who the token belongs to, its scopes, when it expires, and the version of a server of its own. It says whether the token can write.

## The searches

Each is a search of GitHub: `repo:acme/api label:backend`, `org:acme review:required`. Daive adds that it is a pull request, or an issue, and that it is open.

- GitHub gives 1,000 results of a search at most. When there are more than Daive read, the list says so: a narrower search copies them all.
- Changing the searches reads GitHub again at once, telling nothing of what was already there. An empty list copies nothing.

A project may fix any of these values for its team in `daive.config.ts`: `["@daive/plugin-github", { url: "https://github.example.com" }]`. A fixed value wins over the saved one and is shown read only. The token is never fixed there: the file is committed.
