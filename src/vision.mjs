// Asks a vision model one structured question about one frame. People are never identified.
import { config } from "./config.mjs";
import { ensureCredit, meter } from "./compute.mjs";

export async function lookAt(jpegBase64, question) {
  const schema = Object.entries(question.fields).map(([k, v]) => `"${k}": ${v}`).join(",\n");
  const text = `${question.prompt}
Answer only what the image shows. Never describe or identify people.
Reply with one JSON object and nothing else:
{
${schema},
"confidence": number from 0 to 1
}`;
  await ensureCredit();
  const res = await fetch(
    config.vision.url,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${config.vision.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: [
          { type: "text", text },
          { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpegBase64}` } },
        ] }],
        max_tokens: 300,
        temperature: 0,
      }),
    },
  );
  const body = await res.json();
  meter(body?.result?.usage);
  const content = body?.result?.choices?.[0]?.message?.content ?? body?.result?.response ?? "";
  const match = String(content).match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`vision gave no JSON: ${String(content).slice(0, 120)}`);
  return JSON.parse(match[0]);
}
