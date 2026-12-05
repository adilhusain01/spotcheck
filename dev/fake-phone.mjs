// Stands in for a phone during local tests: answers frame requests with a test image.
import fs from "node:fs";
import WebSocket from "ws";
const [label, pair, file = "dev/test.jpg", url = "ws://localhost:8787/ws/camera"] = process.argv.slice(2);
const jpeg = fs.readFileSync(file).toString("base64");
const ws = new WebSocket(url);
ws.on("open", () => ws.send(JSON.stringify({ type: "hello", label, pair })));
ws.on("message", (m) => { const msg = JSON.parse(m); console.log("phone got", msg.type); if (msg.type === "frame") ws.send(JSON.stringify({ type: "frame", id: msg.id, jpeg })); });
ws.on("close", (c, r) => console.log("closed", c, String(r)));
