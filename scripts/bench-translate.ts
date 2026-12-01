// Compares translation models on slang. Start a llama-server with the model to test, then:
//   LLM_URL=http://127.0.0.1:8180/v1 npx tsx --env-file-if-exists=.env scripts/bench-translate.ts [label]
// Uses the NOTES_FROM_* / NOTES_TO_* settings from .env. Prints each translation with its time.
// Test on a second server, not the one a live bot uses: the runs slow each other down.
import { translate } from "../src/translate.js";
import { config } from "../src/config.js";

const CASES: [string, string, string][] = [
  ["es", "en", "No mames wey, ya nos cayeron por atrás"],
  ["es", "en", "Neta está bien chido este mapa"],
  ["es", "en", "¿Qué pedo, ya te vas a conectar o qué?"],
  ["es", "en", "Ahorita voy, deja me echo un taco"],
  ["es", "en", "Ese wey está bien manco, no le atina a nada"],
  ["es", "en", "Aguas, viene uno por la izquierda"],
  ["es", "en", "Me vale madre, yo voy a rushear B"],
  ["es", "en", "Está cañón ganar esta ronda"],
  ["es", "en", "Órale, va, a la de tres"],
  ["es", "en", "Qué oso, me morí bien pendejamente"],
  ["es", "en", "eso"],
  ["es", "en", "jaja"],
  ["en", "es", "Okay guys, let's push mid, cover me"],
  ["en", "es", "Watch out, there's a guy camping behind the box"],
  ["en", "es", "yeah"],
];

console.log(`=== ${process.argv[2] ?? config.llmModel}`);
await translate("hola", "es", "en"); // warm-up
let total = 0;
for (const [from, to, text] of CASES) {
  const t0 = Date.now();
  const out = await translate(text, from, to);
  const ms = Date.now() - t0;
  total += ms;
  console.log(`${String(ms).padStart(5)} ms  ${text}  →  ${out || "(dropped)"}`);
}
console.log(`average ${Math.round(total / CASES.length)} ms`);
