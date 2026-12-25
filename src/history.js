import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { normalizeUrl } from "./radar.js";

/** Seen-story history so yesterday's briefing never repeats itself. */
export async function loadHistory(path) {
  try {
    const data = JSON.parse(await readFile(path, "utf8"));
    return new Set(Array.isArray(data.seen) ? data.seen : []);
  } catch {
    return new Set();
  }
}

export async function saveHistory(path, seen, limit = 5000) {
  const list = [...seen].slice(-limit);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify({ seen: list }, null, 2)}\n`, "utf8");
  return list.length;
}

export function markSeen(seen, items) {
  for (const item of items) seen.add(normalizeUrl(item.url));
  return seen;
}
