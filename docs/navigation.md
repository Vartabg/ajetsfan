# Navigation and page ownership

The front page is an entry point, not a container for every interactive feature.
A reader should be able to enter a subject, know where they are, and return with
their filters and place intact.

| Destination | Main job |
| --- | --- |
| `/` | One thing at a time for this week and this season: live or latest result, next game with its TV network, the Jets' injury report in one line and the opponent's absences by name, season, division, AFC playoff picture and the Jets' first-round draft picks from midseason, stat leaders, official team news, current media coverage, then every section. After the last game the finale leads for a week, then the draft picks do (`src/lib/home-order.ts`) |
| `/game-day` | Focus view: the next game and its TV network, the matchup as one plain sentence and each unit pairing as league-ranked bars, with every unit number opening in place, both teams' injury reports once they are filed, your score call, AFC East standings, all 16 AFC teams by playoff seed and the first 18 draft picks from midseason, the season in margins with the full schedule, league context. Once the Jets have no game left, the draft picks and order lead until the draft begins, then a plain note that the season is over; both hold until the next schedule is published |
| `/team` | Focus view: who leads the passing, rushing and receiving yards, the roster by position (each position opens the roster filtered to it), the newest official headlines |
| `/team/roster` | Find a player and inspect the roster |
| `/team/stats` | Recorded player production |
| `/team/news` | Official team headlines |
| `/media` | Focus view: the newest video, article, show and post, one moment each, then the searchable collection |
| `/seasons` | Focus view: every season as its record and one square per game, the 2010 playoff run, the best and worst seasons |
| `/seasons/[year]` | One selected view: games, rankings, tracking, moments or coverage |
| `/stories` | Under History: Monday Night Miracle three-part journey invitation (with browser-only save/resume) and interactive visual game timelines |
| `/stories/monday-night-miracle` | Three connected steps: the Miami comeback, Elliott’s illustrated catch, and comparison with Cleveland; explicit browser-only save and share controls |
| `/find` | The one game finder: search by opponent, season or recorded play, sort by date or by the biggest comebacks and collapses, or hide the scores and pick a replay. Then the replay studies |
| `/history` | Classic moments, rivalry records, Jets games on today’s date, comebacks and collapses, the same score with two stories, the biggest single play, and Jets legends |
| `/history/trades` | Every recorded Jets trade, each pick followed to what it became |
| `/games/[id]` | One published game report, available efficiency, and the probability curve, which steps through every play on request |
| `/film-room` | Focus view: the six recorded plays, one moment each, then the chalkboard and the sourced game record |
| `/puzzle` | The daily puzzle: guess the recorded game from its clues |

Browse sections opens the site directory from the wordmark area. On this page opens the local index on phones. The desktop index stays visible. The last section at `#more` remains directly addressable.

Keep global navigation labels stable and mark the parent destination on detail
pages. Every published route and recovery page owns `FocusShell`; the root layout mounts no legacy masthead or footer. Roster, stats and news keep Team tabs (`TeamFocusNavigation`) within that frame. Season controls sit
above the changing content; do not move them below expandable chapters.

One subject has one section. The finder is the only list of games, and it leads
the directory as a button instead of a second entry. Replays, studies and
two-minute comebacks return to it; game stories return to History. Before adding
a section, check that its games, filters and findings are not already on one of
these pages.

Pages that moved keep their addresses as permanent redirects in
`src/lib/moved-pages.ts`: `/morgue` and `/replay` open the finder, and `/discover`
opens History. Browsers carry the section link across, so `#same-score`,
`#one-percent`, `#ninety-five`, `#one-play` and `#evidence` stay on History, and
`LegacyNavigation` sends the old archive's section links to their new place.

Use ordinary routes for separate subjects. Preserve native links, keyboard
focus, browser Back, URL filters and no-JavaScript reading. Source definitions
belong on the methodology/season-guide pages or in contextual disclosures.
Avoid duplicate introductions when embedding an existing feature on its own page.

`LegacyNavigation` retains previously shared home/Team section links without
adding a history entry. New internal links should target the destination directly.
Large routes use intent prefetching; don't restore viewport-wide prefetching or
mount all of the interactive experiences on Home.
