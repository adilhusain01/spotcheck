// Connects an existing CCTV camera to Spotcheck. Run it on any computer on the camera's network.
// It reads one frame from the recorder only when a paid question arrives, and connects out to the
// Spotcheck server, so the site router needs no open ports. Needs Node 20+ and ffmpeg.
//
//   node cctv-bridge.mjs <label> <pairing-code> <rtsp-or-snapshot-url> [server]
//
// Hikvision recorders:  rtsp://user:pass@192.168.1.64:554/Streaming/Channels/102
// Dahua and CP Plus:    rtsp://user:pass@192.168.1.108:554/cam/realmonitor?channel=1&subtype=1
// EZVIZ:                rtsp://admin:<verification code>@<camera ip>:554/H.264
import { execFile } from "node:child_process";
import WebSocket from "ws";

const [label, pair, source, server = "wss://spotcheck-api.adilhusain.dev/ws/camera"] = process.argv.slice(2);
if (!label || !pair || !source) {
  console.error("usage: node cctv-bridge.mjs <label> <pairing-code> <rtsp-or-snapshot-url> [server]");
  process.exit(1);
}

async function grab() {
  if (/^https?:/.test(source)) {
    const r = await fetch(source, { signal: AbortSignal.timeout(8_000) });
    if (!r.ok) throw new Error(`snapshot answered ${r.status}`);
    return Buffer.from(await r.arrayBuffer()).toString("base64");
  }
  const input = source.startsWith("rtsp") ? ["-rtsp_transport", "tcp", "-i", source] : ["-i", source];
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", ["-loglevel", "error", ...input, "-frames:v", "1", "-vf", "scale=768:-2", "-q:v", "5", "-f", "image2", "pipe:1"],
      { encoding: "buffer", timeout: 8_000, maxBuffer: 8 * 1024 * 1024 },
      (err, out) => (err || !out.length ? reject(new Error(err?.message ?? "empty frame")) : resolve(out.toString("base64"))));
  });
}

function connect() {
  const ws = new WebSocket(server);
  ws.on("open", () => { ws.send(JSON.stringify({ type: "hello", label, pair })); console.log(`connected as ${label}`); });
  ws.on("message", async (m) => {
    const msg = JSON.parse(m);
    if (msg.type !== "frame") return;
    try {
      ws.send(JSON.stringify({ type: "frame", id: msg.id, jpeg: await grab() }));
      console.log(new Date().toISOString(), "sent a frame");
    } catch (e) {
      console.error(new Date().toISOString(), "could not read the camera:", e.message);
    }
  });
  const ping = setInterval(() => ws.readyState === 1 && ws.ping(), 25_000);
  ws.on("close", (code, reason) => { clearInterval(ping); console.log(`disconnected (${code} ${reason}), retrying in 5 s`); setTimeout(connect, 5_000); });
  ws.on("error", (e) => console.error("connection error:", e.message));
}

console.log("checking the camera once...");
grab().then(() => console.log("camera readable"), (e) => console.error("camera not readable yet:", e.message)).finally(connect);
