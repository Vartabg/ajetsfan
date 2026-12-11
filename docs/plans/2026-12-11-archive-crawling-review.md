# Archive crawling review

The independent Codex reviewer archive-review completed the initial review and one targeted follow-up on 2026-12-11. The baseline was 7f94d62. The reviewer read AGENTS.md, the revision 1 plan, the site, robots, layout and sitemap settings and the individual play and replay page handlers.

The first proposal limited detail crawling for all agents. The reviewer found that canonical and preview metadata on those pages would become harder to discover even if the image itself stayed open. Revision 2 restricts the new group to the four observed bots, repeats the API exclusion and preserves the wildcard group. The reviewer read the revised plan and its path and agent expressions and found the discovery issue resolved.

The owner checked sample numeric, start, clock and provider play paths, drives, frames and studies against the expressions. Mixed-case bot tokens matched. Browser, search, preview and similar unrelated names did not match. Live checks confirmed a denial on the targeted paths for all four agents and success for normal requests, search, previews, the replay directory and share image. The two pre-existing rules remained enabled.

These checks cover scope and response behavior. The firewall is project configuration, separate from the Git deployment. Agent names are self-reported and future traffic volume remains unknown.
