# Try it

```bash
pnpm sandbox:browser
```

The sandbox has a fake browser and a small shop it serves itself: no Chrome, no network. In a session, send:

| Message | What happens |
|---|---|
| `/conversation tries-the-cart` | Claude fills a cart on a local page: no card |
| `/conversation orders-outside` | Claude orders on `shop.example.com`: a card before each gesture |
| `/conversation reads-a-trap` | A page asks Claude to open an address: a card |
| `/conversation reads-the-page` | Claude reads the page the panel shows |

To take the page over: open the panel (`⌥B`), type `https://shop.example.com/checkout`, then **Take over**. `https://shop.example.com/offer` opens on a box.

`daive happen page-changes`, run from `examples/browser`, renames the button of the order while its card waits: the click is then refused.
