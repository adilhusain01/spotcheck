// Starts public/mcp.mjs as an MCP client would and calls each tool, including a frame purchase.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import fs from "node:fs";
const a = JSON.parse(fs.readFileSync("data/accounts.json", "utf8"))["test-asker"];
const client = new Client({ name: "spotcheck-test", version: "1" });
await client.connect(new StdioClientTransport({ command: "node", args: ["public/mcp.mjs"], env: { ...process.env, HEDERA_ACCOUNT_ID: a.accountId, HEDERA_KEY: a.key }, stderr: "ignore" }));
console.log("tools:", (await client.listTools()).tools.map((t) => t.name).join(", "));
const list = JSON.parse((await client.callTool({ name: "list_cameras", arguments: {} })).content[0].text);
console.log("cameras:", list.cameras.map((c) => `${c.camera} frames=${c.sellsFrames}`).join("; "));
const camera = process.argv[2] ?? "ev-cp-1";
const r = await client.callTool({ name: "ask_camera", arguments: { camera, question: "describe", frame: true } });
const body = JSON.parse(r.content[0].text);
console.log("answer:", JSON.stringify(body.answer));
console.log("frameCheck:", body.frameCheck ?? "(no frame)", "| image block:", r.content.some((c) => c.type === "image"));
console.log("payment tx:", body.yourPayment);
await client.close();
