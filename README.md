# JadGhant Living Olive Tree

A 3D olive tree at dusk that grows with my GitHub contributions, public and private.

[![Today's olive tree](https://jadghant.github.io/JadGhant-living-olive-tree/tree.jpg)](https://jadghant.github.io/JadGhant-living-olive-tree/)

**Open the tree:** https://jadghant.github.io/JadGhant-living-olive-tree/

Drag to look around. Tap the tree to see its sap rise from the roots.

## How it lives

| Activity | What it does to the tree |
|---|---|
| Total contributions | Trunk girth, height and crown spread, on a log scale |
| Each public repository, and each month of private work | Its own visible limb, older ones lower, longer and thicker with more commits |
| Commits | Greener, fuller foliage |
| Last 30 days | Health: leaf colour and density, how much it sways, how much sap flows |
| Longest streak | Gnarl and twist in the trunk |
| Years on GitHub | How far the roots spread |
| Merged pull requests | Olives, ripening with the real season |
| Releases | Blossoms, with extra bloom in spring |

## How it updates

Once a day a GitHub Action reads my public profile with the built-in
`GITHUB_TOKEN` (no secrets), writes `site/data/stats.json` and deploys `site/`
to GitHub Pages, with a fresh snapshot (`tree.jpg`) for my profile. Private contributions are counted because the profile shows
them; no private repository names or contents are ever read. Nothing is
committed back, so updating the tree never grows the tree.

Everything is generated in the browser with three.js (vendored in
`site/vendor`, MIT licence in `site/vendor/THREE_LICENSE`).

---

Built by Eng. Jad Ghantous
