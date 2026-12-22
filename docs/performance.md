# Performance pass — October 2, 2026

October 13 runtime update: the roster now server-renders its current player cards
instead of the static loading fallback. The measured response is 26.4 KiB gzip;
its HTML guard is 28 KiB, while the JavaScript guard remains 205 KiB. Other page
budgets remain unchanged. Native analysis is confined to the separate cron
function and is absent from page, score, status and public JSON bundles.

Baseline: production source at `5539544ec26db6d26c17da30768c76d3e094559b`.
Both versions were built with Next 16.3.7 and served by `next start` on the same
machine. Lighthouse 13.5.0 / Chrome 154 used its default simulated mobile profile.
The table reports medians of three fresh-browser runs per page per build. Image
optimization caches warm across runs. These are lab measurements, not field Core
Web Vitals or promises about every connection.

| Measurement | Before | After |
| --- | ---: | ---: |
| Homepage total transferred, including speculative requests | 673,172 B | 419,072 B (−37.7%) |
| Homepage request count | 48 | 27 |
| Film Room total transferred, including speculative requests | 577,978 B | 420,993 B (−27.2%) |
| Film Room request count | 46 | 31 |
| Homepage Lighthouse performance | 92 | 92 |
| Homepage largest contentful paint | 3.31 s | 3.24 s |
| Film Room Lighthouse performance | 95 | 96 |
| Film Room largest contentful paint | 2.86 s | 2.73 s |
| Homepage layout shift | 0 | 0 |

Transfer savings are the strongest evidence. Timing variation was larger than
the small median timing improvements; don't describe this as 38% faster loading.
A separate pre-change public-origin homepage run scored 91 with LCP 3.19 s.

## Changes

- Navigation, homepage links and the season directory warm destinations on
  hover, focus or touch. Entering the viewport no longer downloads whole sections.
  Same-page anchors don't prefetch the page again. Native Next navigation remains.
- Game studies load on their first selection, then stay mounted to retain the
  notebook. Playbook edits survive workspace switches. Direct film links wait for
  the notebook before scrolling. Default board SSR and native disclosures remain.
- Play animation reuses design validation, formation analysis, player groups,
  static field markings and the unchanged assignment ledger between frames.
- Season pages receive scores and eligible tape IDs; guides receive definitions
  and coverage metadata without unused player totals. For 2010, archive JSON
  props fall from 23,272 to 5,510 B and ranking guide props from 75,241 to 17,789 B.
- AVIF is negotiated with WebP fallback. At the audited mobile size, the same
  lead photograph falls from 43,246 B WebP to 22,974 B AVIF. AVIF has a higher
  first-encode cost; cached delivery benefits subsequent visits. Thumbnail sizes
  now match the actual two-column layout.

## Recheck

After `npm run build`, run `npm run test:performance` for gzip HTML and initial
JavaScript budgets. Both code CI and data publication enforce these limits.
These asset checks exclude images, dynamic imports and prefetch traffic; use
Lighthouse/network traces to measure total transfers.

Deep cuts adds a 24 KiB HTML / 200 KiB initial JavaScript budget. Its final
production build measured 21.0 / 186.2 KiB using this script. The two recorded
paths also render in the static fallback; the homepage receives only a compact
same-score finding. These are asset sizes, not load-time measurements.

For timing comparisons, run at least three serial Lighthouse audits of both
builds with identical settings, without browser tests or builds competing for CPU:

```sh
npx lighthouse http://127.0.0.1:3174/ --only-categories=performance \
  --output=json --output-path=/tmp/jets-home.json \
  --chrome-flags='--headless --no-first-run'
```

Existing Speed Insights remains enabled for real-user measurements. Revisit
budgets deliberately as content grows; don't silently raise a failed limit.

## Navigation restructure — October 2, 2026

The follow-up replaces the homepage’s feature disclosures with dedicated
`/game-day`, `/stories`, and `/history` routes and separates the Team overview
from `/team/roster`, `/team/stats`, and `/team/news`. Game efficiency evidence
lives on the matching published game case. Old shared section links redirect
to the content’s new location, retaining their query parameters.

Using the same build-asset gzip measurement as the budget script:

| Route | HTML before | HTML after | Initial JS before | Initial JS after |
| --- | ---: | ---: | ---: | ---: |
| Home | 44.9 KiB | 8.2 KiB | 196.6 KiB | 182.9 KiB |
| Team overview | 20.7 KiB | 6.6 KiB | 186.7 KiB | 183.5 KiB |

These are page-weight changes, not new Lighthouse timing measurements. Budgets
now protect the smaller landing pages and include all six new destinations.

## Budget change — October 2, 2026

The front page now prints the latest game's win-probability curve as a static
SVG beside its featured play, and the archive door carries the analyzed-game
ledger. The curve's path data (about 1.4 KiB raw per path for a 156-play game)
appears in both the markup and the React server payload, so the `/` build
artifact measures 12.2 KiB gzip against the previous 12 KiB budget; the live
page served 8.0 KiB gzip before this change. The budget moves to 14 KiB
deliberately. Initial JavaScript is unchanged (182.7 KiB gzip, no new client
bundle) and the chart line draws itself with CSS only. Keep the print static: a
client-side chart would cost far more than the markup it replaces.

The automatic media edition keeps six recent links per publisher alongside the
archive. The Media Room renders eight cards per format initially and reveals more
on request; filtering and totals still cover every item. This bounds mobile DOM
growth without increasing the existing 30 KiB HTML / 205 KiB JavaScript budgets.


## Inline playback and artwork — October 10, 2026

Players and publisher SDKs load only after a media request. The initial scripts
contain no YouTube iframe/API or X widget loader; the deferred player chunk is
2.45 KiB gzip. Shared trigger, recording validation and asset-version controls
add a small initial cost. The measured build is 201.2 KiB initial home JS and
215.6 KiB for the 2010 archive; those budgets move deliberately to 203 and 217
KiB. The Media Room remains at 201.0 / 205 KiB initial JS.

The 88-item edition now includes measured publisher artwork, local versioned
asset identities and pictures in each playable card. The complete collection
stays available for client filtering; eight cards per format still render first.
Media HTML measures 32.9 KiB gzip, so its budget moves from 30 to 34 KiB. The
image proxy resolves only validated item/version pairs and avoids a per-picture
remote-pattern list that would eventually exceed Next's 50-pattern limit. This
is an explicit artwork/interaction cost, not a claim of faster field loading.

The fan-source expansion adds 24 automatic sources and a separate rant archive,
with the complete Media Room capped at 60 automatic entries plus the curated
collection. With 96 items, its HTML measures 35.3 KiB gzip and initial JavaScript
remains 201.0 KiB. The expanded collection's HTML budget is 38 KiB; the first
render still shows eight entries per format. The new `/media/rants` route has
an 18 KiB HTML / 200 KiB initial JavaScript budget. Its nine-clip archive and
fresh podcast selection measure 10.3 / 195.2 KiB. Players remain
deferred. Neither source expansion nor smaller visual typography adds a new
publisher SDK to the initial page.

## Playoff picture — December 22, 2026

From the Jets' eighth final, the front page names the seven teams holding an AFC
playoff spot. The first version drew all 16 teams with a toggle and measured
14.7 KiB HTML, over the 14 KiB budget, so the full table moved to `/game-day`.
What stays costs 0.5 KiB and measures 13.9 KiB. The `/` HTML budget moves from
14 to 14.5 KiB because data publication enforces the same limit: 0.1 KiB of room
would let an ordinary headline or result block a data update. Initial JavaScript
measures 201.1 KiB against the unchanged 203 KiB budget.

## Draft order — December 22, 2026

The same standings give the first 18 draft picks. The front page lists only the
picks the Jets hold, rendered on the server without new JavaScript; the full
order and the terms of each trade are on `/game-day`. The moment costs 0.8 KiB
because server-rendered content travels as markup and again in the page data.
Nothing already sent was unused, so the `/` HTML budget moves from 14.5 to
15.25 KiB against a measured 14.7, the same room as before for daily headlines
and results. Initial JavaScript is unchanged at 201.1 KiB of 203. `/game-day`
measures 25.4 KiB of its unchanged 28.

## One game finder — December 22, 2026

The game archive, the replay list and Deep cuts are no longer pages. The archive
sent every ranked game to the browser and measured up to 90 KiB of HTML; the
finder that replaces it renders 20 games at a time on the server and measures
11.0 KiB. History carries the Deep cuts now, including two recorded paths
that print without scripts, so it moves from a 14 KiB budget to 31 against a
measured 28.1; the two pages allowed 38 together. The interactive win-chance
chart sits on each game's report and loads its code and plays when the reader
asks for them. A report's initial JavaScript measures 196.1 KiB.
