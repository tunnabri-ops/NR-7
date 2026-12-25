// NR-7 core: feed parsing, scoring, de-duplication and briefing rendering.
// Pure functions, no dependencies, runs in Node.js and in the browser.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(text = "") {
  return String(text)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-zA-Z]+);/g, (m, name) => ENTITIES[name] ?? m);
}

export function stripHtml(text = "") {
  return decodeEntities(String(text).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? stripHtml(m[1]) : "";
}

function atomLink(block) {
  const links = [...block.matchAll(/<link\b([^>]*)\/?>/gi)];
  for (const [, attrs] of links) {
    const href = attrs.match(/href\s*=\s*"([^"]+)"/i)?.[1];
    const rel = attrs.match(/rel\s*=\s*"([^"]+)"/i)?.[1];
    if (href && (!rel || rel === "alternate")) return decodeEntities(href);
  }
  return "";
}

/** Parse an RSS 2.0 or Atom feed into normalized items. */
export function parseFeed(xml, sourceName = "feed") {
  const text = String(xml ?? "");
  const items = [];
  const rssBlocks = [...text.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  const atomBlocks = rssBlocks.length ? [] : [...text.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)];

  for (const [, block] of rssBlocks) {
    const title = tag(block, "title");
    const url = tag(block, "link") || tag(block, "guid");
    if (!title || !url) continue;
    items.push({
      title,
      url,
      summary: tag(block, "description"),
      publishedAt: tag(block, "pubDate") || tag(block, "dc:date") || null,
      source: sourceName,
      categories: [...block.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi)].map((m) => stripHtml(m[1])),
    });
  }
  for (const [, block] of atomBlocks) {
    const title = tag(block, "title");
    const url = atomLink(block);
    if (!title || !url) continue;
    items.push({
      title,
      url,
      summary: tag(block, "summary") || tag(block, "content"),
      publishedAt: tag(block, "published") || tag(block, "updated") || null,
      source: sourceName,
      categories: [...block.matchAll(/<category[^>]*term\s*=\s*"([^"]+)"/gi)].map((m) => decodeEntities(m[1])),
    });
  }
  return items;
}

export function normalizeUrl(url = "") {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref$|source$)/i.test(key)) u.searchParams.delete(key);
    }
    u.hash = "";
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, "");
    return u.toString().toLowerCase();
  } catch {
    return String(url).trim().toLowerCase();
  }
}

const STOP = new Set("the a an and or of to in on for with is are was were be by at from as it its this that new says say".split(" "));

export function titleTokens(title = "") {
  return new Set(
    stripHtml(title).toLowerCase().replace(/[^a-z0-9\u00c0-\u024f\u0980-\u09ff ]/g, " ").split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

export function titleSimilarity(a, b) {
  const ta = titleTokens(a);
  const tb = titleTokens(b);
  if (!ta.size || !tb.size) return 0;
  let shared = 0;
  for (const w of ta) if (tb.has(w)) shared += 1;
  return shared / Math.min(ta.size, tb.size);
}

/**
 * Remove duplicates: same normalized URL, or near-identical titles
 * (repeated coverage of one story). Keeps the earliest occurrence and
 * records how many duplicates were merged into it.
 */
export function dedupe(items, { similarity = 0.72 } = {}) {
  const kept = [];
  const seenUrls = new Map();
  for (const item of items) {
    const key = normalizeUrl(item.url);
    if (key && seenUrls.has(key)) {
      seenUrls.get(key).merged = (seenUrls.get(key).merged ?? 0) + 1;
      continue;
    }
    const twin = kept.find((k) => titleSimilarity(k.title, item.title) >= similarity);
    if (twin) {
      twin.merged = (twin.merged ?? 0) + 1;
      if (!twin.summary && item.summary) twin.summary = item.summary;
      continue;
    }
    const copy = { ...item, merged: 0 };
    kept.push(copy);
    if (key) seenUrls.set(key, copy);
  }
  return kept;
}

export const DEFAULT_CATEGORIES = [
  { name: "AI", keywords: ["ai", "llm", "model", "agent", "openai", "gemini", "claude", "machine learning", "neural"] },
  { name: "Engineering", keywords: ["release", "open source", "developer", "api", "rust", "python", "javascript", "database", "security", "bug"] },
  { name: "Business", keywords: ["market", "startup", "funding", "revenue", "stock", "company", "acquisition"] },
  { name: "Science", keywords: ["research", "study", "climate", "space", "health", "energy", "physics"] },
];

export function categorize(item, categories = DEFAULT_CATEGORIES) {
  const haystack = ` ${item.title} ${item.summary ?? ""} ${(item.categories ?? []).join(" ")} `.toLowerCase();
  let best = "General";
  let bestHits = 0;
  for (const cat of categories) {
    let hits = cat.keywords.filter((k) => haystack.includes(k.toLowerCase())).length;
    // A feed that labels its own story is a stronger signal than keywords.
    if ((item.categories ?? []).some((c) => c.toLowerCase() === cat.name.toLowerCase())) hits += 3;
    if (hits > bestHits) { best = cat.name; bestHits = hits; }
  }
  return best;
}

/**
 * Score an item 0-10 against a reader profile. Transparent and
 * explainable: every point is listed in `reasons`.
 * profile: { interests: [{term, weight}], block: [term], sourceWeights: {name: n} }
 */
export function scoreItem(item, profile = {}, now = Date.now()) {
  const reasons = [];
  let score = 3;
  const haystack = `${item.title} ${item.summary ?? ""}`.toLowerCase();
  const title = item.title.toLowerCase();

  for (const term of profile.block ?? []) {
    if (term && haystack.includes(term.toLowerCase())) {
      return { score: 0, blocked: true, reasons: [`blocked term: ${term}`] };
    }
  }
  for (const interest of profile.interests ?? []) {
    const term = typeof interest === "string" ? interest : interest.term;
    const weight = typeof interest === "string" ? 1.5 : (interest.weight ?? 1.5);
    if (!term) continue;
    if (title.includes(term.toLowerCase())) {
      score += weight;
      reasons.push(`interest in title: ${term} (+${weight})`);
    } else if (haystack.includes(term.toLowerCase())) {
      score += weight / 2;
      reasons.push(`interest mentioned: ${term} (+${weight / 2})`);
    }
  }
  const sourceWeight = profile.sourceWeights?.[item.source];
  if (typeof sourceWeight === "number" && sourceWeight !== 0) {
    score += sourceWeight;
    reasons.push(`source weight ${item.source} (${sourceWeight > 0 ? "+" : ""}${sourceWeight})`);
  }
  const published = item.publishedAt ? Date.parse(item.publishedAt) : NaN;
  if (Number.isFinite(published)) {
    const ageHours = Math.max(0, (now - published) / 3_600_000);
    const recency = ageHours <= 6 ? 1.5 : ageHours <= 24 ? 1 : ageHours <= 72 ? 0.25 : -1;
    score += recency;
    reasons.push(`age ${ageHours.toFixed(1)}h (${recency > 0 ? "+" : ""}${recency})`);
  }
  if ((item.summary ?? "").length >= 160) {
    score += 0.5;
    reasons.push("substantial summary (+0.5)");
  }
  if ((item.merged ?? 0) > 0) {
    const bonus = Math.min(1, item.merged * 0.4);
    score += bonus;
    reasons.push(`covered by ${item.merged + 1} sources (+${bonus.toFixed(1)})`);
  }
  return { score: Math.max(0, Math.min(10, Math.round(score * 10) / 10)), blocked: false, reasons };
}

/** Extractive summary: the first sentences, no model and no API key. */
export function summarize(item, maxSentences = 2, maxChars = 320) {
  const text = stripHtml(item.summary ?? "");
  if (!text) return "";
  const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*/g) ?? [text];
  let out = sentences.slice(0, maxSentences).join("").trim();
  if (out.length > maxChars) out = `${out.slice(0, maxChars - 1).trimEnd()}…`;
  return out;
}

/**
 * Full pipeline: dedupe -> score -> threshold -> category quotas ->
 * ranked briefing object. `seen` is a Set of normalized URLs from
 * earlier briefings; those items are skipped.
 */
export function buildBriefing(items, config = {}, now = Date.now()) {
  const {
    profile = {},
    categories = DEFAULT_CATEGORIES,
    threshold = 4,
    maxItems = 20,
    quotas = {},
    seen = new Set(),
    hours = null,
  } = config;

  let pool = dedupe(items);
  const stats = { collected: items.length, afterDedupe: pool.length, skippedSeen: 0, blocked: 0, belowThreshold: 0, tooOld: 0 };

  pool = pool.filter((item) => {
    if (seen.has(normalizeUrl(item.url))) { stats.skippedSeen += 1; return false; }
    if (hours && item.publishedAt) {
      const t = Date.parse(item.publishedAt);
      if (Number.isFinite(t) && now - t > hours * 3_600_000) { stats.tooOld += 1; return false; }
    }
    return true;
  });

  const scored = pool.map((item) => {
    const { score, blocked, reasons } = scoreItem(item, profile, now);
    return { ...item, score, blocked, reasons, category: categorize(item, categories), brief: summarize(item) };
  }).filter((item) => {
    if (item.blocked) { stats.blocked += 1; return false; }
    if (item.score < threshold) { stats.belowThreshold += 1; return false; }
    return true;
  }).sort((a, b) => b.score - a.score || String(b.publishedAt).localeCompare(String(a.publishedAt)));

  const perCategory = new Map();
  const selected = [];
  for (const item of scored) {
    if (selected.length >= maxItems) break;
    const quota = quotas[item.category];
    const used = perCategory.get(item.category) ?? 0;
    if (typeof quota === "number" && used >= quota) continue;
    perCategory.set(item.category, used + 1);
    selected.push(item);
  }
  stats.selected = selected.length;

  const groups = [];
  for (const item of selected) {
    let group = groups.find((g) => g.category === item.category);
    if (!group) { group = { category: item.category, items: [] }; groups.push(group); }
    group.items.push(item);
  }
  return { generatedAt: new Date(now).toISOString(), stats, groups, items: selected };
}

function escapeMd(text = "") {
  return String(text).replace(/([\\`*_{}[\]()#+\-.!|])/g, "\\$1");
}

export function renderMarkdown(briefing, { title = "Daily Briefing" } = {}) {
  const date = briefing.generatedAt.slice(0, 10);
  const lines = [`# ${title} — ${date}`, ""];
  const s = briefing.stats;
  lines.push(`_${s.selected} stories selected from ${s.collected} collected (${s.afterDedupe} after de-duplication)._`, "");
  if (!briefing.items.length) lines.push("No stories passed your filters today.", "");
  for (const group of briefing.groups) {
    lines.push(`## ${group.category}`, "");
    for (const item of group.items) {
      lines.push(`### [${escapeMd(item.title)}](${item.url})`);
      lines.push(`Score ${item.score}/10 · ${item.source}${item.merged ? ` · +${item.merged} duplicate coverage merged` : ""}`);
      if (item.brief) lines.push("", item.brief);
      lines.push("");
    }
  }
  lines.push("---", "Generated by NR-7. Scores are transparent heuristics, not editorial judgement.");
  return `${lines.join("\n")}\n`;
}

function escapeHtml(text = "") {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function renderHtml(briefing, { title = "Daily Briefing" } = {}) {
  const date = briefing.generatedAt.slice(0, 10);
  const sections = briefing.groups.map((group) => `
    <section><h2>${escapeHtml(group.category)}</h2>${group.items.map((item) => `
      <article>
        <h3><a href="${escapeHtml(item.url)}" rel="noopener noreferrer">${escapeHtml(item.title)}</a></h3>
        <p class="meta">Score ${item.score}/10 · ${escapeHtml(item.source)}${item.merged ? ` · +${item.merged} merged` : ""}</p>
        ${item.brief ? `<p>${escapeHtml(item.brief)}</p>` : ""}
      </article>`).join("")}
    </section>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — ${date}</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.55;color:#17202a;background:#fdfdfb}h2{border-bottom:2px solid #17202a;padding-bottom:.25rem}article{margin:1.25rem 0}.meta{color:#5d6d7e;font-size:.9rem}a{color:#1a5276}</style>
</head><body><h1>${escapeHtml(title)} — ${date}</h1>
<p>${briefing.stats.selected} stories selected from ${briefing.stats.collected} collected.</p>
${sections || "<p>No stories passed your filters today.</p>"}
<footer><hr><p>Generated by NR-7. Scores are transparent heuristics, not editorial judgement.</p></footer>
</body></html>
`;
}
