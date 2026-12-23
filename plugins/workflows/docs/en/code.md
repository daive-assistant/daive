# Code in a step

A **Code** step holds a small program, written in the step and run for it alone. It is not one of my scripts: it is in no list, no menu and no search, nothing else can launch it, and it leaves with its workflow. It needs the plugin Scripts, whose engine runs it.

```json
{
  "id": "parse",
  "kind": "code",
  "code": [
    "export default (input) => ({",
    "  ticket: input.description.match(/[A-Z]+-[0-9]+/)?.[0] ?? \"\",",
    "})"
  ],
  "inputs": { "description": "{{ target.description }}" },
  "outputs": [
    { "name": "ticket", "type": "string", "label": { "literal": "Ticket" }, "description": "Its key." }
  ]
}
```

- **Its code** is a TypeScript module, a line per item of the file so that a diff reads. Its default export takes what the step gets and returns what it gives. It imports what a script does: `daive:core`, `daive:gitlab`, `daive:variables`, the packages of the project.
- **What it gets** is by name (`input.description`). A reference is read there only: `{{ … }}` inside the code is plain text, so that nothing written by others ever becomes code.
- **What it gives** is declared, and checked when it returns. The next steps read it as they read any step (`{{ parse.ticket }}`), and an error it throws is the step's.
- It stops after two minutes, or the seconds I give, an hour at most. To follow something slow, it reads, sleeps and reads again.

## What guards it

It is my code, run with my rights, not an operating system sandbox: what [a script may and may not do](../../../scripts/docs/en/limits.md) holds for it. My own launch runs it, and approves it as it is on this machine. When a rule, a schedule or Claude launches the workflow, code that is not as I approved it waits on a card that shows it whole.

It declares no write: each one it makes through Daive (a comment, a label, a job) asks me. A write that should leave without asking belongs in a script that declares it and that I approved.

A dry run holds back what goes through Daive, but the code itself runs for real: what it sends on its own with `fetch` leaves. A result obtained in a dry run is not kept for the next try.

An address with a secret in it, such as a Slack webhook, would be in clear in the workflow's file, which is in git. For a repository others read, keep it in a file git ignores and read it from there. A step's code uses no secret of the vault: call [a script that does](../../../scripts/docs/en/secrets.md).
