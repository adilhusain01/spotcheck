// Starts public/mcp.mjs as an MCP client would and calls each tool.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import fs from "node:fs";
const a = JSON.parse(fs.readFileSync("data/accounts.json", "utf8"))["test-asker"];
const client = new Client({ name: "spotcheck-test", version: "1" });
await client.connect(new StdioClientTransport({ command: "node", args: ["public/mcp.mjs"], env: { ...process.env, HEDERA_ACCOUNT_ID: a.accountId, HEDERA_KEY: a.key }, stderr: "ignore" }));
console.log("tools:", (await client.listTools()).tools.map((t) => t.name).join(", "));
const list = JSON.parse((await client.callTool({ name: "list_cameras", arguments: {} })).content[0].text);
console.log("cameras:", list.cameras.map((c) => `${c.camera} (${c.kind}, ${c.status})`).join("; "));
const ask = await client.callTool({ name: "ask_camera", arguments: { camera: "ev-cyberhub-1" } });
console.log("ask_camera:", ask.isError ? "ERROR " : "", ask.content[0].text.slice(0, 400));
await client.close();
