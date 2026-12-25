import { readFile } from "node:fs/promises";

export const DEFAULT_CONFIG = {
  title: "Daily Briefing",
  hours: 48,
  threshold: 4,
  maxItems: 20,
  quotas: {},
  profile: { interests: [], block: [], sourceWeights: {} },
  sources: [],
};

export function validateConfig(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("config must be a JSON object");
  }
  const config = { ...DEFAULT_CONFIG, ...raw, profile: { ...DEFAULT_CONFIG.profile, ...(raw.profile ?? {}) } };
  if (!Array.isArray(config.sources)) throw new Error("config.sources must be an array");
  for (const source of config.sources) {
    if (!source?.url || !/^https?:\/\//.test(source.url)) {
      throw new Error(`each source needs an http(s) url, got: ${JSON.stringify(source)}`);
    }
    source.name = source.name || new URL(source.url).hostname;
  }
  for (const key of ["hours", "threshold", "maxItems"]) {
    if (typeof config[key] !== "number" || Number.isNaN(config[key]) || config[key] < 0) {
      throw new Error(`config.${key} must be a non-negative number`);
    }
  }
  if (!Array.isArray(config.profile.interests) || !Array.isArray(config.profile.block)) {
    throw new Error("profile.interests and profile.block must be arrays");
  }
  return config;
}

export async function loadConfig(path) {
  let text;
  try {
    text = await readFile(path, "utf8");
  } catch {
    throw new Error(`config not found: ${path} (run "nr7 init" to create one)`);
  }
  try {
    return validateConfig(JSON.parse(text));
  } catch (error) {
    throw new Error(`invalid config ${path}: ${error.message}`);
  }
}
