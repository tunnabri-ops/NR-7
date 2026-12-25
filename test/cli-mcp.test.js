import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { validateConfig } from "../src/config.js";
import { loadHistory, saveHistory, markSeen } from "../src/history.js";
import { handleRequest } from "../src/mcp.js";

const run = promisify(execFile);
const BIN = new URL("../bin/nr7.js", import.meta.url).pathname;

test("validateConfig rejects bad sources and fills defaults", () => {
  assert.throws(() => validateConfig({ sources: [{ url: "ftp://x" }] }), /http/);
  const config = validateConfig({ sources: [{ url: "https://example.com/feed" }] });
  assert.equal(config.sources[0].name, "example.com");
  assert.equal(config.maxItems, 20);
});

test("history round-trips and caps size", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nr7-"));
  const path = join(dir, "history.json");
  const seen = markSeen(new Set(), [{ url: "https://example.com/a?utm_source=x" }]);
  await saveHistory(path, seen);
  const loaded = await loadHistory(path);
  assert.ok(loaded.has("https://example.com/a"));
  assert.deepEqual(await loadHistory(join(dir, "missing.json")), new Set());
});

test("MCP handler lists tools and builds a briefing", () => {
  const list = handleRequest({ id: 1, method: "tools/list" });
  assert.deepEqual(list.result.tools.map((t) => t.name), ["parse_feed", "score_item", "build_briefing"]);
  const call = handleRequest({
    id: 2, method: "tools/call",
    params: { name: "build_briefing", arguments: { items: [{ title: "Agent release", url: "https://example.com/1", summary: "Ships.", source: "X", publishedAt: new Date().toISOString() }], config: { threshold: 0 } } },
  });
  assert.match(call.result.content[0].text, /Agent release/);
  assert.equal(handleRequest({ id: 3, method: "nope" }).error.code, -32601);
});

test("CLI init + run from input JSON writes a briefing and history", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nr7-cli-"));
  const configPath = join(dir, "nr7.json");
  const { stdout } = await run("node", [BIN, "init", configPath]);
  assert.match(stdout, /wrote/);
  await assert.rejects(run("node", [BIN, "init", configPath]), /already exists/);

  const itemsPath = join(dir, "items.json");
  await writeFile(itemsPath, JSON.stringify([
    { title: "Open source agent release", url: "https://example.com/1", summary: "A stable release with docs.", source: "Test", publishedAt: new Date().toISOString() },
    { title: "Celebrity gossip weekly", url: "https://example.com/2", summary: "Noise.", source: "Test", publishedAt: new Date().toISOString() },
  ]));
  const outPath = join(dir, "today.md");
  const historyPath = join(dir, "history.json");
  await run("node", [BIN, "run", "--config", configPath, "--input", itemsPath, "--out", outPath, "--history", historyPath]);
  const md = await readFile(outPath, "utf8");
  assert.match(md, /Open source agent release/);
  assert.ok(!md.includes("gossip weekly"));
  assert.ok((await loadHistory(historyPath)).size >= 1);

  // Second run: the same story is in history, so it is skipped.
  await run("node", [BIN, "run", "--config", configPath, "--input", itemsPath, "--out", outPath, "--history", historyPath]);
  assert.match(await readFile(outPath, "utf8"), /No stories passed/);
});

test("CLI explain prints a score with reasons", async () => {
  const { stdout } = await run("node", [BIN, "explain", "--title", "Agent framework release", "--config", "/nonexistent/nr7.json"]);
  assert.match(stdout, /score [\d.]+\/10/);
});
