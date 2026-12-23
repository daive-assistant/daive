# The sandbox

`pnpm sandbox:github` (in this repository) or `daive sandbox --seed ready` (in a project that lists the plugin) runs the plugin against a **fake GitHub**: a server on `127.0.0.1` that speaks the part of GitHub's GraphQL and REST APIs the plugin uses, and takes the writes it sends, on a made-up world. Nothing leaves the machine, and no real GitHub or token is involved.

## Seeds

- `ready`: the plugin is connected to the fake, with a made-up token in the vault and writing allowed (each write still asks me). The core's workspace `acme-api` has the fake's `acme/api` as its remote, so what is in it finds where to work. The world holds Camille (me), Alice, Bob, Dana, who works from a fork, and a bot, two repositories (`acme/api`, private, and `acme/web`, public), pull requests at every stage and issues at each of theirs.
- `empty`: the fake is served all the same, but the plugin is left to be connected.

The fake's world is kept in the sandbox's home, so it survives a restart on the same home. Each write it takes changes its world and is listed in the Devtools.

## Cues

A cue moves the fake's world and has the plugin read again at once, from the Devtools or with `daive happen <cue>` from the project. Most take a `reference`; without one they move `acme/api#42`.

| Cue | What happens |
|---|---|
| `checks-fail`, `checks-pass`, `checks-run` | The checks of a pull request end or start again. `checks-fail` takes the `check` that fails (`e2e`). |
| `optional-check-fails` | A check that is not required fails: it shows, and holds nothing back. |
| `approved`, `changes-requested` | Alice (`by`, for an approval) reviews it. |
| `threads-added`, `thread-replied` | Bob opens threads; Bob replies in one of `acme/api#36`. |
| `commits-pushed` | Bob pushes (`author`, `count`). |
| `conflicts` | It conflicts with its target branch. |
| `merged` | It is merged, and the issues it closes are closed. |
| `review-requested` | A colleague opens `acme/api#57` and asks for my review. |
| `issue-assigned`, `issue-closed` | An issue is assigned to me; `acme/api#47` is closed. |
| `limit-near`, `limit-hit` | GitHub's hourly points are nearly used, then used. |
| `github-down`, `github-up` | GitHub stops answering, then answers again. |
| `empty`, `many`, `change` | Nothing is left, `count` pull requests are left, or a colleague's text is in one (`text`). |

For example, from `examples/github`, `daive happen checks-fail` brings a failed check on `acme/api#42` and a notice that opens its page.

In a session of the sandbox, `/conversation sleeps-on-checks` has Claude sleep until the checks of `acme/api#42` fail: `checks-fail` wakes it.

## In tests

`SandboxTestApp({ project, seed: "ready" })` of `@daive/sandbox/testing` runs the same sandbox in the test's process, on a temporary home: `plugins/github/test/sandbox.test.ts` does it on `examples/github`. `plugins/github/test/conformance.test.ts` runs the proof of a remote plugin on the fake (`remoteConformance`).
