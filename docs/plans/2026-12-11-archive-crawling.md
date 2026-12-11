# Bound archive crawling

Revision 2, source 7f94d62. The maintenance owner is codex-vercel-costs-1211. Reviewer is archive-review.

Production traffic is dominated by requests claiming ClaudeBot. Other frequent agents include meta-externalagent, Amazonbot and AhrefsBot. Almost all sampled function requests were play and replay URLs. Each play links to other plays, game and drive views, comparisons and studies. The dynamic layout loads live editions on every render. Crawling every combination repeatedly consumes compute and origin transfer. Existing Meta and Claude rules match individual plays and game replays with optional /read, missing studies. Preserve live scores, schedules, publishers, caches and billing settings.

* In src/app/robots.ts retain preview exclusion and production sitemap and API policy. Keep the wildcard group unchanged so search and share clients can fetch canonical and shared URLs. Give only ClaudeBot, meta-externalagent, Amazonbot and AhrefsBot a separate group that repeats /api/ and excludes /plays/*/, /replay/ (including study states), /plays?, /replay? and /find?. Preserve the bare /plays, /replay and /find directories and the shared /plays/opengraph-image. Readers can still open every URL.
* Add one project firewall deny rule matching only the four observed crawler tokens bounded at token separators AND the expensive play, replay, drive, frame and study paths. Exclude archive indexes, other routes and shared images. Preserve both live rules. Check for pending edits before staging and inspect the exact draft diff before publishing. Stop on drift. No persistent action or paid rate limiting. If the firewall is unavailable the app stays accessible and the crawl guidance stands alone. Disable only the added rule if it misclassifies readers.
* Test policy generation for production and preview with example matches and exclusions. Run project checks, scan and release through the normal PR path. Read back active rules and probe the same production URLs with normal, search, preview and crawler agents. Check public robots.txt, sitemap, share image, site health and post-change traffic. A short sample can verify filtering, while savings require a later billing window.

The firewall requires both of these expressions to match, in path and user agent order.

```text
^/(plays/[0-9]{4}_[^/]+/[^/]+|replay/([0-9]{4}_[^/]+(/(read|frames))?|studies/[^/]+))/?$
(^|[ (;])([Cc][Ll][Aa][Uu][Dd][Ee][Bb][Oo][Tt]|[Mm][Ee][Tt][Aa]-[Ee][Xx][Tt][Ee][Rr][Nn][Aa][Ll][Aa][Gg][Ee][Nn][Tt]|[Aa][Mm][Aa][Zz][Oo][Nn][Bb][Oo][Tt]|[Aa][Hh][Rr][Ee][Ff][Ss][Bb][Oo][Tt])([/ ;)]|$)
```
