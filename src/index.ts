#!/usr/bin/env node
// SV Number MCP server: a phone number an agent can order, read a code from, and give back.
//
//   SVN_API_KEY=... npx sv-number-mcp
//
// The key is read from the environment and never leaves this process: no tool returns it,
// and no error message quotes it.

import { readFileSync } from "node:fs";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { TOOLS } from "./tools.js";

// Версия берётся из пакета, а не вписывается сюда: вписанная разошлась с package.json
// и сервер представлялся клиентам чужим номером версии.
const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

const server = new McpServer({ name: "sv-number", version });

const text = (value: unknown) => ({
  content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
});
const failure = (error: unknown) => ({
  content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }],
  isError: true,
});

for (const def of TOOLS) {
  server.tool(def.name, def.description, def.schema, async (args) => {
    try {
      return text(await def.run(args as Record<string, unknown>));
    } catch (error) {
      return failure(error);
    }
  });
}

await server.connect(new StdioServerTransport());
