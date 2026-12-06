# The Living Olive

My GitHub contributions make a mythical olive tree flourish in a Lebanese,
Mediterranean village, rendered live in the browser. The tree grows with my
work, and the oil it gives is stored beside it.

[![Today's olive tree](https://jadghant.github.io/JadGhant-living-olive-tree/tree.jpg)](https://jadghant.github.io/JadGhant-living-olive-tree/)

**Open the tree:** https://jadghant.github.io/JadGhant-living-olive-tree/

Drag to look around, right-drag to move. Tap the tree to see its sap rise from
the roots. Tap the oil to see it glow.

## Why an olive tree

Hi, I am Jad Ghantous, an engineer with an M.Sc. in Environmental and Land
Engineering from the Politecnico di Torino. I work as a geospatial AI engineer,
and before that I was a researcher in geomatics engineering at the same
university. I come from Amioun, in the Koura district of North Lebanon, a land
of olive groves, and I have loved olive trees and olive oil for as long as I
can remember.

This project turns my contributions into something living. Each commit helps a
mythical olive tree flourish in a Mediterranean village, inspired by the
ancient olive trees of Lebanon and its mountain villages. Lebanon is home to
some of the oldest olive trees in the world, such as the "Sisters of Noah" of
Bechealeh, believed to be thousands of years old.

## The scene

The old olive stands in a ring of stones on the bare earth of a village
piazza, held by a dry-stone retaining wall, the way olives have been grown on
the terraces (*jall*) of Mount Lebanon for thousands of years. An elder sits
on his stool beside it, next to his small stone oil store and his house.
Beyond the wall a small village climbs the hill: stone houses with red-tiled
roofs and a chapel, on terraces joined by cobbled lanes and stone stairs. The
olive is the only tree in the scene, so nothing takes the eye from it.

While the scene loads, a small olive tree draws its trunk and opens its leaves
one by one.

## How it lives

| My work on GitHub | What it does in the scene |
|---|---|
| Total contributions | The tree's size: girth, height and crown |
| The last 30 days | Its health: leaf colour and density, how much sap flows |
| All my contributions together | Olives on the branches, from green to black |
| Releases | Blossoms, with extra bloom in spring |
| Each past month of this year | A glass bottle of oil on the bench, filled by that month's work |
| Each past year | A large clay jar, sealed and oil-stained when the year was worked |
| This month | The demijohn at the elder's side, filling as work comes in |
| A live streak | A small clay lamp burning at the end of the bench |
| Citations of my research ([ORCID](https://orcid.org/0009-0001-3817-3578)) | Oil soaking into a sealed clay jar at the elder's left |

Fresh oil is green and turns golden with age. Nothing in the scene is written
in words or numbers: the tree and the oil are the record.

## GitHub contributions, step by step

Think of GitHub as a village notebook. Each time you do a piece of work there,
GitHub writes one line in your page of the notebook. That line is a
*contribution*, and it is one green square on your profile.

1. **What counts as one contribution.** Any of these adds one:
   - a commit (a saved change to code) that lands on a repository's main
     branch;
   - opening an issue (a question, bug or idea);
   - opening a pull request (asking to merge your changes);
   - reviewing someone's pull request;
   - opening a discussion;
   - creating a new repository.
2. **What does not count.** Commits sitting only on a side branch until they
   are merged, commits made with an email that is not linked to your account,
   work inside a fork, stars, and simply reading code.
3. **Private work.** Work in private repositories counts too, if the owner
   turns on "Private contributions" in the profile settings. Others then see
   that a square is green, but never which repository it came from or what was
   done.
4. **The calendar.** Each day is a square. The more contributions that day,
   the darker the green. A day can take up to a day to show up.
5. **How this olive reads it.** Once a day the workflow in this repository
   asks GitHub for the same public numbers anyone can see on my profile:
   contributions per day, per month and per year, merged pull requests and
   releases. It changes nothing on GitHub and reads no code.
6. **How the numbers become the scene.** The table above: all contributions
   become olives, the last 30 days decide how green and full the leaves are,
   each month fills a bottle of oil, each year a clay jar.
7. **Research citations.** Citations of my research articles are not GitHub
   contributions, so the workflow also reads my public ORCID record to find my
   articles, then asks Crossref how many times each one has been cited. Every
   citation adds a little oil to the scholar's jar beside the elder.

So every green square on my profile is, in the end, a little more oil in the
elder's store.

## How it updates

Once a day a GitHub Action reads my public profile with the built-in
`GITHUB_TOKEN` (no secrets), refreshes the data and redeploys the page, with a
new snapshot for my profile. Private contributions are counted only because
the profile shows them; no private repository names or contents are read.
The same workflow also reads my public ORCID record and the Crossref citation
counts for my articles; both are public and need no keys.

This repository holds the page as it runs (`site/`), the stats fetcher and the
workflow. The tools that produced the models and textures are kept private.

Ground, wall and road textures are photo-scanned CC0 assets from
[Poly Haven](https://polyhaven.com). Rendering uses
[three.js](https://threejs.org) (MIT).

---

Built by Eng. Jad Ghantous
