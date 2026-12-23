# @daive/plugin-pages

My own pages in Daive: a form that launches one of my scripts with my answers, or a view of what a script reads.

A page joins a template of `@daive/plugin-templates` (what it shows) and a script of `@daive/plugin-scripts` (what it does), both of which it needs. I say what the page is for, Claude writes the three beside a preview, and I save. The page then has its row in the **Pages** section of the menu, or, when it is made for a kind of target, in the actions menu of each of them (a merge request, an issue), its fields filled in.

What a page shows is code Daive does not trust: it runs in a closed frame and launches nothing. Its form counts only when I send it, its answers are checked, and its script starts under the rules of Scripts: a page approves nothing and widens no right.

Each page is a file of the project, in git: `pages/<name>.json`.

## License

MIT
