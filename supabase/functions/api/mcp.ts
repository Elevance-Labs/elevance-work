// The api function as an MCP server (streamable HTTP, JSON responses): the
// JSON-RPC around the tools (tools.ts). The same tools are plain HTTP at
// /v1/<tool>. Pure: the browser tests read it too.
import { ApiError } from "./base.ts";
import { INSTRUCTIONS, type ToolDef } from "./tools.ts";

export const SERVER_INFO = { name: "el-work", title: "Elevance Work", version: "2.0.0" };
export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

type Call = (tool: string, args: Record<string, unknown>) => Promise<unknown>;

interface RpcMessage {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
}

const reply = (id: RpcMessage["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const failure = (id: RpcMessage["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function one(message: RpcMessage, tools: ToolDef[], call: Call): Promise<object | null> {
  if (!message || typeof message !== "object" || typeof message.method !== "string") {
    return failure(message?.id, -32600, "Invalid request");
  }
  // A notification (no id) is acknowledged with nothing.
  if (message.id === undefined || message.method.startsWith("notifications/")) return null;
  const params = message.params ?? {};
  switch (message.method) {
    case "initialize": {
      const asked = String(params.protocolVersion ?? "");
      return reply(message.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return reply(message.id, {});
    case "tools/list":
      return reply(message.id, {
        tools: tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
      });
    case "tools/call": {
      const name = String(params.name ?? "");
      if (!tools.some((t) => t.name === name)) return failure(message.id, -32602, `Unknown tool: ${name}`);
      const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>;
      try {
        const result = await call(name, args);
        return reply(message.id, { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: false });
      } catch (e) {
        // A refusal is the tool's answer, for the model to read and act on.
        if (e instanceof ApiError) return reply(message.id, { content: [{ type: "text", text: e.message }], isError: true });
        throw e;
      }
    }
    default:
      return failure(message.id, -32601, `Method not found: ${message.method}`);
  }
}

/** The response body for an MCP POST, with the tools this caller may use: a reply, a batch of replies, or null (202, nothing to say). */
export async function handleMcp(body: unknown, tools: ToolDef[], call: Call): Promise<object | object[] | null> {
  if (Array.isArray(body)) {
    const replies = (await Promise.all(body.map((m) => one(m as RpcMessage, tools, call)))).filter((r): r is object => r !== null);
    return replies.length ? replies : null;
  }
  return one(body as RpcMessage, tools, call);
}
