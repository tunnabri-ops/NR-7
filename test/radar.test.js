import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  parseFeed, dedupe, scoreItem, categorize, summarize,
  buildBriefing, renderMarkdown, renderHtml, normalizeUrl, titleSimilarity,
} from "../src/radar.js";

const NOW = Date.parse("2026-12-26T00:00:00Z");
const sampleXml = await readFile(new URL("../examples/sample-feed.xml", import.meta.url), "utf8");

test("parses RSS items with title, url, summary, date, categories", () => {
  const items = parseFeed(sampleXml, "Example");
  assert.equal(items.length, 5);
  assert.equal(items[0].source, "Example");
  assert.match(items[0].title, /agent toolkit/);
  assert.deepEqual(items[0].categories, ["AI"]);
});

test("parses Atom entries and picks the alternate link", () => {
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom">
    <entry><title>Hello &amp; welcome</title>
    <link rel="self" href="https://example.com/feed"/>
    <link rel="alternate" href="https://example.com/post"/>
    <summary>First post.</summary><published>2026-12-25T10:00:00Z</published>
    <category term="meta"/></entry></feed>`;
  const [item] = parseFeed(atom, "Atom");
  assert.equal(item.title, "Hello & welcome");
  assert.equal(item.url, "https://example.com/post");
  assert.deepEqual(item.categories, ["meta"]);
});

test("normalizeUrl strips tracking parameters", () => {
  assert.equal(
    normalizeUrl("https://Example.com/a/?utm_source=x&id=3#top"),
    "https://example.com/a?id=3",
  );
});

test("dedupe merges same-URL and near-identical titles", () => {
  const items = parseFeed(sampleXml, "Example");
  const kept = dedupe(items);
  assert.equal(kept.length, 4);
  assert.equal(kept[0].merged, 1);
  assert.ok(titleSimilarity("Open source agent toolkit reaches 1.0 release", "Open source agent toolkit hits 1.0") >= 0.72);
});

test("scoreItem rewards interests and recency, explains itself", () => {
  const item = { title: "Open source agent release", summary: "x".repeat(200), source: "HN", publishedAt: "2026-12-25T23:00:00Z" };
  const { score, reasons } = scoreItem(item, { interests: [{ term: "agent", weight: 2 }] }, NOW);
  assert.ok(score >= 7, `score ${score}`);
  assert.ok(reasons.some((r) => r.includes("agent")));
});

test("scoreItem blocks blocklisted terms outright", () => {
  const item = { title: "Celebrity gossip special", summary: "", source: "X", publishedAt: null };
  const result = scoreItem(item, { block: ["celebrity gossip"] }, NOW);
  assert.equal(result.blocked, true);
  assert.equal(result.score, 0);
});

test("categorize picks the best-matching category", () => {
  assert.equal(categorize({ title: "New LLM model release", summary: "agent benchmarks", categories: [] }), "AI");
  assert.equal(categorize({ title: "Local bakery opens", summary: "bread", categories: [] }), "General");
});

test("summarize is extractive and bounded", () => {
  const brief = summarize({ summary: "One. Two. Three. Four." }, 2);
  assert.equal(brief, "One. Two.");
  assert.ok(summarize({ summary: "word ".repeat(200) }).length <= 320);
});

test("buildBriefing filters, quotas and ranks", () => {
  const items = parseFeed(sampleXml, "Example");
  const briefing = buildBriefing(items, {
    threshold: 0,
    quotas: { AI: 1 },
    profile: { interests: ["open source", "agent"], block: ["celebrity gossip"] },
  }, NOW);
  assert.equal(briefing.stats.collected, 5);
  assert.equal(briefing.stats.blocked, 1);
  assert.ok(!briefing.items.some((i) => i.title.includes("gossip")));
  assert.equal(briefing.items[0].category, "AI");
  const scores = briefing.items.map((i) => i.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
});

test("buildBriefing skips seen URLs and old items", () => {
  const items = parseFeed(sampleXml, "Example");
  const seen = new Set([normalizeUrl(items[0].url)]);
  const briefing = buildBriefing(items, { threshold: 0, seen, hours: 12 }, NOW);
  assert.equal(briefing.stats.skippedSeen, 1);
  assert.ok(briefing.stats.tooOld >= 1);
});

test("renderMarkdown and renderHtml produce complete documents", () => {
  const briefing = buildBriefing(parseFeed(sampleXml, "Example"), { threshold: 0 }, NOW);
  const md = renderMarkdown(briefing);
  assert.match(md, /^# Daily Briefing — 2026-12-26/);
  assert.match(md, /Score [\d.]+\/10/);
  const html = renderHtml(briefing);
  assert.match(html, /<!doctype html>/);
  assert.ok(!html.includes("<script"));
});
