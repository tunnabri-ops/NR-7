# Changelog

## 1.0.0 — 2026-12-26

- RSS 2.0 and Atom parsing with normalized items.
- Transparent 0–10 scoring from interests, block terms, source weights and recency, with per-item reasons.
- De-duplication by normalized URL and near-identical titles (repeated coverage merges, and counts as a signal).
- Category grouping with per-category quotas, score threshold, age window and seen-story history.
- Markdown, HTML and JSON briefing output; extractive summaries (no model, no API key).
- CLI (`init`, `run`, `explain`, `serve`, `mcp`), local browser studio, and an MCP stdio server for AI agents.
