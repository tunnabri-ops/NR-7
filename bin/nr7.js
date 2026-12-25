#!/usr/bin/env node
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFeed, buildBriefing, renderMarkdown, renderHtml, scoreItem } from "../src/radar.js";
import { loadConfig, validateConfig } from "../src/config.js";
import { loadHistory, saveHistory, markSeen } from "../src/history.js";
import { serveMcp } from "../src/mcp.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const HELP = `NR-7 — your own news radar. One ranked briefing from your feeds, no API key.

Usage:
  nr7 init [path]                 Write a starter config (default nr7.json)
  nr7 run [--config nr7.json] [--out briefing.md] [--format md|html|json]
          [--input items.json] [--hours N] [--no-history]
  nr7 explain --title "..." [--summary "..."] [--config nr7.json]
  nr7 serve [--port 4177]         Local studio (paste a feed, see the briefing)
  nr7 mcp                         MCP stdio server for AI agents

Examples:
  nr7 init && nr7 run --out today.md
  nr7 run --input examples/items.json --format html --out today.html
`;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) args[key] = true;
      else { args[key] = next; i += 1; }
    } else args._.push(arg);
  }
  return args;
}

const STARTER = {
  title: "Daily Briefing",
  hours: 48,
  threshold: 4,
  maxItems: 20,
  quotas: { AI: 8, Engineering: 8 },
  profile: {
    interests: [{ term: "open source", weight: 2 }, { term: "agent", weight: 1.5 }],
    block: ["celebrity gossip"],
    sourceWeights: {},
  },
  sources: [
    { name: "Hacker News", url: "https://hnrss.org/frontpage" },
    { name: "Simon Willison", url: "https://simonwillison.net/atom/everything/" },
  ],
};

async function fetchSource(source) {
  const response = await fetch(source.url, {
    headers: { "user-agent": "NR-7/1.0 (+https://github.com/tunnabri-ops/NR-7)" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseFeed(await response.text(), source.name);
}

async function run(args) {
  const configPath = args.config ?? "nr7.json";
  let config;
  try {
    config = await loadConfig(configPath);
  } catch (error) {
    if (!args.input) throw error;
    config = validateConfig({});
  }
  if (args.hours) config.hours = Number(args.hours);

  let items = [];
  if (args.input) {
    const data = JSON.parse(await readFile(args.input, "utf8"));
    items = Array.isArray(data) ? data : data.items;
    if (!Array.isArray(items)) throw new Error("--input must be a JSON array of items (or {items: [...]})");
  } else {
    if (!config.sources.length) throw new Error("no sources in config and no --input given");
    const results = await Promise.allSettled(config.sources.map(fetchSource));
    results.forEach((result, i) => {
      if (result.status === "fulfilled") items.push(...result.value);
      else console.error(`warning: ${config.sources[i].name} failed (${result.reason.message}) — continuing without it`);
    });
    if (!items.length) throw new Error("every source failed; nothing to brief");
  }

  const historyPath = args.history ?? ".nr7-history.json";
  const seen = args["no-history"] ? new Set() : await loadHistory(historyPath);
  const briefing = buildBriefing(items, { ...config, seen });

  const format = args.format ?? "md";
  const output = format === "html" ? renderHtml(briefing, config)
    : format === "json" ? `${JSON.stringify(briefing, null, 2)}\n`
    : renderMarkdown(briefing, config);
  if (args.out) {
    await writeFile(args.out, output, "utf8");
    console.error(`wrote ${args.out}: ${briefing.stats.selected} stories from ${briefing.stats.collected} collected`);
  } else process.stdout.write(output);

  if (!args["no-history"] && briefing.items.length) {
    await saveHistory(historyPath, markSeen(seen, briefing.items));
  }
}

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".md": "text/plain" };

function serve(args) {
  const port = Number(args.port ?? 4177);
  const server = createServer(async (req, res) => {
    const path = req.url === "/" ? "/public/index.html" : decodeURIComponent(req.url.split("?")[0]);
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT) || !(extname(file) in MIME)) {
      res.writeHead(404).end("not found");
      return;
    }
    try {
      res.writeHead(200, { "content-type": MIME[extname(file)] }).end(await readFile(file));
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  server.listen(port, "127.0.0.1", () => console.log(`NR-7 studio: http://127.0.0.1:${port}`));
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (!command || command === "help" || command === "--help") { console.log(HELP); return; }
  if (command === "init") {
    const path = args._[0] ?? "nr7.json";
    await writeFile(path, `${JSON.stringify(STARTER, null, 2)}\n`, { flag: "wx" }).catch(() => {
      throw new Error(`${path} already exists — refusing to overwrite`);
    });
    console.log(`wrote ${path} — edit sources/interests, then: nr7 run --out today.md`);
    return;
  }
  if (command === "run") return run(args);
  if (command === "explain") {
    if (!args.title) throw new Error('explain needs --title "..."');
    let profile = {};
    try { profile = (await loadConfig(args.config ?? "nr7.json")).profile; } catch { /* defaults */ }
    const result = scoreItem(
      { title: args.title, summary: args.summary ?? "", source: args.source ?? "manual", publishedAt: new Date().toISOString() },
      profile,
    );
    console.log(`score ${result.score}/10${result.blocked ? " (blocked)" : ""}`);
    for (const reason of result.reasons) console.log(`  - ${reason}`);
    return;
  }
  if (command === "serve") return serve(args);
  if (command === "mcp") return serveMcp();
  throw new Error(`unknown command: ${command}\n\n${HELP}`);
}

main().catch((error) => {
  console.error(`nr7: ${error.message}`);
  process.exitCode = 1;
});
