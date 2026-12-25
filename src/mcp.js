import { createInterface } from "node:readline";
import { buildBriefing, renderMarkdown, scoreItem, parseFeed } from "./radar.js";

// Minimal MCP-style stdio server (JSON-RPC 2.0, newline-delimited).
// Tools: parse_feed, score_item, build_briefing. No network access:
// callers pass feed XML or item JSON, so nothing is fetched implicitly.

const TOOLS = [
  {
    name: "parse_feed",
    description: "Parse RSS 2.0 or Atom XML into normalized news items.",
    inputSchema: { type: "object", properties: { xml: { type: "string" }, source: { type: "string" } }, required: ["xml"] },
  },
  {
    name: "score_item",
    description: "Score one news item 0-10 against an interest profile, with reasons.",
    inputSchema: { type: "object", properties: { item: { type: "object" }, profile: { type: "object" } }, required: ["item"] },
  },
  {
    name: "build_briefing",
    description: "Dedupe, score and rank items into a Markdown daily briefing.",
    inputSchema: { type: "object", properties: { items: { type: "array" }, config: { type: "object" } }, required: ["items"] },
  },
];

export function handleRequest(request) {
  const { id, method, params = {} } = request ?? {};
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  const fail = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
  try {
    if (method === "initialize") {
      return reply({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "nr7", version: "1.0.0" } });
    }
    if (method === "tools/list") return reply({ tools: TOOLS });
    if (method === "tools/call") {
      const { name, arguments: args = {} } = params;
      let text;
      if (name === "parse_feed") text = JSON.stringify(parseFeed(args.xml, args.source ?? "feed"), null, 2);
      else if (name === "score_item") text = JSON.stringify(scoreItem(args.item, args.profile ?? {}), null, 2);
      else if (name === "build_briefing") text = renderMarkdown(buildBriefing(args.items, args.config ?? {}));
      else return fail(-32602, `unknown tool: ${name}`);
      return reply({ content: [{ type: "text", text }] });
    }
    if (method === "ping") return reply({});
    return fail(-32601, `unknown method: ${method}`);
  } catch (error) {
    return fail(-32603, error.message);
  }
}

export function serveMcp(input = process.stdin, output = process.stdout) {
  const rl = createInterface({ input });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let request;
    try { request = JSON.parse(line); } catch { return; }
    if (request.id === undefined) return; // notification
    output.write(`${JSON.stringify(handleRequest(request))}\n`);
  });
}
