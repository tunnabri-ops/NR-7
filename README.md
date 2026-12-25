# NR-7 — News Radar

Your own news radar: point it at the RSS/Atom feeds you follow, tell it what
you care about, and get **one ranked daily briefing** instead of forty open
tabs. No API key, no account, no dependencies — Node.js 18+ is all it needs.

Inspired by [Thysrael/Horizon](https://github.com/Thysrael/Horizon), the
AI-powered news radar trending on GitHub. NR-7 takes the same idea in a
deliberately smaller direction: transparent heuristics instead of an LLM, so
every score can be explained and nothing leaves your machine.

## What it does

- **Collects** any RSS 2.0 or Atom feed (blogs, Hacker News via hnrss,
  Google News RSS, GitHub releases, newsletters with feeds…).
- **De-duplicates** repeated coverage: same story from five outlets becomes
  one entry — and the extra coverage counts as a signal, not noise.
- **Scores every story 0–10** against your profile: interest terms (weighted,
  title matches count double), block terms, per-source weights and recency.
  Every point is listed in the item's `reasons` — run `nr7 explain` to see why.
- **Balances the digest** with a score threshold, an age window, a total cap
  and per-category quotas, so one noisy topic cannot crowd out the rest.
- **Remembers** what it already showed you (`.nr7-history.json`), so
  yesterday's briefing never repeats itself.
- **Writes** the briefing as Markdown, a standalone HTML page, or JSON.
  Summaries are extractive (the story's own first sentences) — honest about
  being a preview, never invented text.

## Quick start

```sh
git clone https://github.com/tunnabri-ops/NR-7.git
cd NR-7
node bin/nr7.js init          # writes nr7.json with starter sources
node bin/nr7.js run --out today.md
```

Edit `nr7.json` to add your feeds and interests, then re-run. A failing feed
is reported as a warning and skipped; the briefing still builds from the rest.

Try it offline with the bundled sample:

```sh
node bin/nr7.js run --config examples/nr7.json --input examples/items.json --no-history
```

## Commands

| Command | What it does |
|---|---|
| `nr7 init [path]` | Write a starter config (refuses to overwrite) |
| `nr7 run [--config nr7.json] [--out today.md] [--format md\|html\|json] [--input items.json] [--hours N] [--no-history]` | Build today's briefing |
| `nr7 explain --title "..." [--summary "..."]` | Show the score and reasons for one story |
| `nr7 serve [--port 4177]` | Local studio: paste feed XML, tune interests, see the ranked briefing in your browser |
| `nr7 mcp` | MCP stdio server so an AI agent can parse feeds, score items and build briefings |

## Configuration

```json
{
  "title": "Daily Briefing",
  "hours": 48,
  "threshold": 4,
  "maxItems": 20,
  "quotas": { "AI": 8, "Engineering": 8 },
  "profile": {
    "interests": [{ "term": "open source", "weight": 2 }, { "term": "agent", "weight": 1.5 }],
    "block": ["celebrity gossip"],
    "sourceWeights": { "Hacker News": 0.5 }
  },
  "sources": [
    { "name": "Hacker News", "url": "https://hnrss.org/frontpage" },
    { "name": "Simon Willison", "url": "https://simonwillison.net/atom/everything/" }
  ]
}
```

Full reference: [docs/configuration.md](docs/configuration.md).

## Scheduling

NR-7 is a plain CLI, so cron, Task Scheduler or GitHub Actions can run it
every morning and commit or mail the Markdown. It needs no secrets.

## Honest limits

- Scoring is keyword heuristics, not understanding. It ranks what *mentions*
  your interests; it cannot judge quality or truth. Reasons are shown so you
  can tune the profile instead of trusting a black box.
- Summaries come from the feed's own description. Feeds that publish only a
  headline produce headline-only entries.
- Only RSS/Atom sources. Sites without feeds need a feed bridge first.
- The studio runs entirely in your browser; pasted feed XML never leaves it.
  Browsers block most cross-site feed fetches (CORS), which is why the studio
  takes pasted XML and the CLI does the fetching.

## Development

```sh
npm test   # 16 tests, zero dependencies, Node's built-in runner
```

## License

MIT — see [LICENSE](LICENSE).
