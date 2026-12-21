# @daive/plugin-loops

Claude starts over until a check I chose says it is done.

A loop is one run of the action `loop:new`: a goal, and a check that Daive runs itself after each round (`pnpm test`), with the number of its output that must reach a goal (`# failed = 0`). Claude never says that it is finished: the check does. The loop stops when it is true, asks me when it stops getting better, and waits for me at its bounds (rounds, hours of work, dollars).

This plugin is private to the repository for now: it is not published.

## License

MIT
