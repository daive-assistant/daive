# @daive/plugin-stores

My own data in Daive: contacts, books, servers, whatever I keep a list of.

A store is a collection of items, all shaped by one of my schemas (**Tooling › Schemas**). I pick the schema, I name the store, and it has its row in the **Stores** section of the menu: a list I search, filter by the fields I index and sort, a form to add and edit an item, and a page for each item. Each of the three follows the schema by itself until I arrange it, beside a live preview.

Its items are targets like any other: my agents, my scripts and my workflows run on them. My scripts read and write them with functions typed by the schema (`daive:stores`), and Claude finds, adds, changes and deletes some in a session, asking me before each write.

How a store is set is a file of the project, in git: `stores/<name>.json`. Its items stay on this machine.

## License

MIT
