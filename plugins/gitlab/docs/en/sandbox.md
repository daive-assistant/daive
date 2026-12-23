# The sandbox

`pnpm sandbox:gitlab` (in this repository) or `daive sandbox --seed ready` (in a project that lists the plugin) runs the plugin against a **fake GitLab**: a server on `127.0.0.1` that speaks the part of GitLab's REST API the plugin reads, and takes the writes it sends (a thread, a comment, a draft note, labels, reviewers, a description, a thread resolved, an approval, a manual job started), on a made-up world. Nothing leaves the machine, and no real GitLab or token is involved.

## Seeds

- `ready`: the plugin is connected to the fake, with a made-up token in the vault, the default sync queries written in its settings and writing allowed (each write still asks me, but those a script I approved declares). The core's workspace `api` has the fake's `team/api` as its remote, so a merge request of it finds where to work. The world holds Camille (me), Alice, Bob and a review bot, two projects (`team/api`, `team/web`) and merge requests spread over every stage: six of mine, three to review, and two of others (`team/api!50`, `team/api!51`) that only a query such as `project:team/api` syncs.
- `empty`: the fake is served all the same, but the plugin is left to be connected.

`pnpm sandbox:team` runs the same fake with the agents and scripts plugins beside it, so an agent or a script can be launched on its merge requests.

The fake's world is kept in the sandbox's home, so it survives a restart on the same home. Each write it takes changes its world, is listed in the Devtools (kept under `<home>/fakes/gitlab/`), and has the plugin read again; a write it refuses changes nothing and is not listed: a token without `api`, the instance down, as GitLab would, and what the plugin checks before it sends (a label the world lacks, a user it does not know, an approval of a commit that is not the head, a job that is not manual). `team/api!38` has manual jobs to start, two of them named `smoke`.

## Cues

A cue moves the fake's world and has the plugin read again at once. Run one from the Devtools or with `daive happen <cue>` from the project, with arguments when it takes some. Without a reference, a cue moves `team/api!42` (`thread-replied`: `team/api!41`, which has threads open).

| Cue | What happens | Arguments |
|---|---|---|
| `pipeline-fails` | A new head pipeline fails on one job. I am told. | `reference`, `job` (`unit`) |
| `pipeline-passes` | A new head pipeline passes. I am told if it failed before. | `reference` |
| `pipeline-runs` | A new head pipeline runs. It is shown, not told. | `reference` |
| `approved` | Someone approves a merge request. | `reference`, `by` (a username of the world) |
| `conflicts` | The merge request now conflicts with its target branch. I am told, and an agent that listens to its conflicts hears it. | `reference` |
| `merged` | The merge request is merged. It leaves my list. | `reference` |
| `review-requested` | `team/api!57` is opened by a colleague and I am asked to review it. With arguments, a new merge request is opened as they say. | `title`, `project`, `author`, `iid`, `branch`, `description` |
| `opened` | A colleague opens a merge request and asks nobody for a review: no view of mine lists it, a space that holds what its branch names does. | `title`, `project`, `author`, `iid`, `branch`, `description` |
| `threads-added` | A colleague opens threads on a merge request (two of Bob's by default). | `reference`, `author`, `threads` |
| `thread-replied` | A colleague replies in a thread that is already there: Bob in the newest unresolved thread of `team/api!41` by default. I am told on one of mine, and on one I review when the thread is mine (`team/api!35`, `d7005`). | `reference` (`team/api!41`), `discussion`, `author`, `body` |
| `commits-pushed` | A colleague pushes commits to the merge request's branch (one of Bob's by default): its head moves and GitLab notes who pushed. I am told, unless I pushed. | `reference`, `author` (`bob`), `count` (`1`) |
| `gitlab-down` | The whole instance stops answering. The data source fails and the list keeps what was read. | none |
| `gitlab-up` | The instance answers again. | none |
| `empty` | Nothing is left to sync: my merge requests and those I review are gone. | none |
| `many` | Exactly `count` merge requests of mine are left to sync, in `team/api`. | `count` (0 to 500) |
| `change` | Bob opens a thread on `team/api!42` and its title becomes what he wrote. I am told, by reference only. | `text` |

For example, from `examples/gitlab`:

```bash
daive happen pipeline-fails
daive happen pipeline-passes
```

The first brings a failed pipeline on `team/api!42` and a notice that opens its page; the second turns it green. The Devtools can also slow the fake down or make it fail, to see the data source go failing and recover.

## In tests

`SandboxTestApp({ project, seed: "ready" })` of `@daive/sandbox/testing` runs the same sandbox in the test's process, on a temporary home. `plugins/gitlab/test/sandbox.test.ts` does it on `examples/gitlab`.

`plugins/gitlab/test/conformance.test.ts` runs the proof of a remote plugin on it, `remoteConformance` of `@daive/sandbox/testing`, with the cues `empty`, `many` and `change`: refused apart from unreachable, a limit that is not a failure, nothing to read, 200 merge requests, the rows kept across a restart with nothing told again, a change told once, and no text a colleague wrote in an event or a notice.
