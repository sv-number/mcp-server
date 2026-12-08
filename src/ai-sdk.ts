// The same tools as the MCP server, shaped for the Vercel AI SDK instead.
// Importing this module does not start any server; it only builds a ToolSet.
//
//   import { svNumberTools } from "sv-number-mcp/ai-sdk";
//
// The key comes from `options.apiKey`, or from SVN_API_KEY in the environment when the
// option is absent. Each execute returns the plain value; an API failure comes back as
// `{ error: message }` instead of an exception, so the model can read and act on it.

import { tool, type ToolSet } from "ai";
import { z } from "zod";

import { TOOLS } from "./tools.js";

export interface SvNumberToolsOptions {
  apiKey?: string;
}

export function svNumberTools(options: SvNumberToolsOptions = {}): ToolSet {
  const set: ToolSet = {};
  for (const def of TOOLS) {
    set[def.name] = tool({
      description: def.description,
      inputSchema: z.object(def.schema),
      execute: async (args) => {
        try {
          return await def.run(args as Record<string, unknown>, options.apiKey);
        } catch (error) {
          return { error: error instanceof Error ? error.message : String(error) };
        }
      },
    }) as never;
  }
  return set;
}
