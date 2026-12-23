# When Claude asks me

## Reading

Reading asks nothing. One exception: once a session has read text written by others, opening a new address that is not mine asks first, because an address can carry what the session knows. My yes holds for that site while the browser lives.

## Acting

On my machine (`localhost`, `*.localhost`, `127.*`, `[::1]`), Claude clicks and types without asking.

Anywhere else, each gesture shows a card: the page, the element as the page names it, the whole text that will be typed. It is never “always allowed”, and no permission mode skips it. The page is read again just before the gesture: if the element or the site changed, nothing is done.

In a session nobody is behind, a gesture outside is refused. In a dry run it is held: the run shows what it would have done.

## Trusted sites

Settings › Plugins › Browser › **Trusted sites** lists whole origins (`https://staging.example.com`): no path, no wildcard. Only I can add one, on that page, and Daive confirms it; a project cannot.

On a trusted site Claude clicks and types as on my machine, **even while nobody is there**. What it does there is not undone by Daive, and whatever a page of that site tells it to do, it can do without me. A dry run still holds it.
