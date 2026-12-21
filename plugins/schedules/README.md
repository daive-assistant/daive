# @daive/plugin-schedules

What runs at a time in Daive: every few minutes, every day, every week.

A schedule is a file of the project, `schedules/<name>.json`, kept in git: what runs (an agent, a script, a new session with its message) and when. Whether it runs on this machine is not in the file: it is turned on here, and only here. A schedule that arrives with a `git pull` is off here until I turn it on.

Daive keeps each schedule turned on here as a rule of its automations: the core's clock rings it while Daive runs, and a time Daive could not keep runs once, late, or not at all, as the schedule says. The plugin has no clock of its own.

This plugin is private to the repository for now: it is not published.

## License

MIT
