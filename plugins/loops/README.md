# @daive/plugin-loops

Claude starts over until a check I chose says it is done.

**Loops**, in the menu, lists my loops and starts new ones. A loop is one run of the action `loop:new`: a goal, and a check that Daive runs itself after each round (`pnpm test`), with the number of its output that must reach a goal (`# failed = 0`). Claude never says that it is finished: the check does. The loop stops when it is true, asks me when it stops getting better, and waits for me at its bounds (rounds, hours of work, dollars).

A loop I start often is kept in the project, in git: `loops/<name>.json`, an action of its own (`loop:<name>`) that the launch menu, workflows and schedules offer.

## License

MIT
