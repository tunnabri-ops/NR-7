# NR-7 configuration reference

`nr7.json` is a single JSON object. Every field is optional except that a
real run needs `sources` (or `--input items.json`).

| Field | Default | Meaning |
|---|---|---|
| `title` | `"Daily Briefing"` | Heading used in Markdown/HTML output |
| `hours` | `48` | Ignore stories older than this many hours |
| `threshold` | `4` | Minimum score (0–10) to enter the briefing |
| `maxItems` | `20` | Hard cap on briefing length |
| `quotas` | `{}` | Per-category caps, e.g. `{ "AI": 8 }` |
| `categories` | built-in | Replace the category rules: `[{ "name": "AI", "keywords": ["llm", "agent"] }]` |
| `profile.interests` | `[]` | Terms you care about: `"agent"` or `{ "term": "agent", "weight": 2 }`. Title matches earn the full weight, summary mentions half |
| `profile.block` | `[]` | Terms that remove a story outright, whatever else it matches |
| `profile.sourceWeights` | `{}` | Per-source bonus/penalty by source name, e.g. `{ "Hacker News": 0.5 }` |
| `sources` | `[]` | `[{ "name": "Hacker News", "url": "https://hnrss.org/frontpage" }]` — name defaults to the hostname |

## How a score is built

Base 3, then: interest matches, source weight, recency (+1.5 under 6h, +1
under 24h, +0.25 under 72h, −1 older), +0.5 for a substantial feed summary,
and up to +1 when other outlets covered the same story (merged duplicates).
The result is clamped to 0–10 and every component is listed in the item's
`reasons` (visible in JSON output, the studio, and `nr7 explain`).

## History

Selected story URLs are appended to `.nr7-history.json` (capped at 5,000) and
skipped on later runs. Delete the file to start fresh, or pass
`--no-history` / `--history path` per run.
