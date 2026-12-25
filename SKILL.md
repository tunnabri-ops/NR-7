---
name: nr-7
description: Build a ranked daily news briefing from RSS/Atom feeds with transparent scoring, de-duplication and category quotas. No API key.
---

# NR-7 — News Radar

Use this skill when the user wants a daily briefing/digest from feeds they
follow, or asks what is worth reading today.

## Run it

```sh
node bin/nr7.js init                 # starter nr7.json (edit sources + interests)
node bin/nr7.js run --out today.md    # ranked Markdown briefing
node bin/nr7.js explain --title "..." # why a story scored what it scored
```

## As an MCP server

`node bin/nr7.js mcp` speaks JSON-RPC over stdio with three tools:
`parse_feed` (RSS/Atom XML → items), `score_item` (item + profile → score
with reasons) and `build_briefing` (items + config → Markdown briefing).
The server never fetches the network itself; pass feed XML or item JSON in.

## Notes

- Scores are transparent heuristics (interests, block terms, source weights,
  recency), not editorial judgement — say so when presenting a briefing.
- Summaries are extractive from feed descriptions; never present them as
  verified facts about the story.
- History (`.nr7-history.json`) prevents repeats across days; pass
  `--no-history` for a one-off run.
