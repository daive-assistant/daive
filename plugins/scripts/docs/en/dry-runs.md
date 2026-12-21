# Dry runs

**Dry run**, beside **Launch** in the launch dialog, runs a script and keeps what it would have written through Daive, instead of sending it. The run goes to its end, and its page lists what was held. When I have read it, **Run for real** opens the launch dialog again.

## What a dry run holds

Daive holds what passes through it:

- **Every write to a plugin's function** (adding a label, posting a review): its card is made as a real run would show it, kept on the run's page under **Would have**, and a line `[daive] write … dry run, not sent` goes in the log. The call answers as if it was sent, with no outputs.
- **The writes of what the script launches**: an agent or another script it starts as a step is a dry run too, and holds the same way.
- **What a session asks permission for** in an agent the script launches, or in a question it asks Claude: Daive says no and keeps the request.

A write the script declares in `script.json` and that I approved does not leave either: in a dry run, nothing leaves through Daive, approved beforehand or not.

## What a dry run does not hold

**The script's own code is not held.** A command it runs (`exec`, `$`, `git`), a file it writes, a request it makes over the network leaves for real: a `git push` in an `exec` is pushed. A dry run is not a sandbox of the system, and Daive cannot tell what a program does by itself. The launch dialog says so before the launch, and the run's page says so after it.

A script that must not act in a dry run holds itself back. `daive:core` tells it:

```ts
import { $, dryRun } from "daive:core"

export default async function () {
  if (dryRun) return { pushed: false }
  await $`git push`
  return { pushed: true }
}
```

`daive.dryRun` says the same on the second argument of the default export. It is a promise of the script's author, not a guard.

## What a dry run keeps of me

- **Its state is a copy.** A dry run reads the script's state as it is when the run starts and keeps what it changes for that run alone: the state of the script, and the cursor of a script that reads "what is new since last time", do not move.
- **It approves nothing.** My launch of a script whose folder is not yet approved normally approves it; a dry run does not. The script that starts again for real asks as it would have. A script I have not approved that declares writes still asks me before its code starts, since its code does act: my yes lets this run start, and approves nothing.
- **A dry run starts no automation**: the events of its run are marked, and no rule reacts to them.

A body that reads what a held write would have given back (an id it created) diverges from a real run: the page shows what was held, it does not correct the rest.

See [What a script may and may not do](limits.md) for the guards that apply to every run, and [Try it before saving](test.md) for **Test**, which runs what the editor shows with every write asking.
