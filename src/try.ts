// Tests the speech + translation servers without Discord:
//   npm run try -- <file.wav> <lang1> <lang2>   (the spoken language is detected; it is translated into the other)
// The WAV can be any format ffmpeg reads; it is converted to 16 kHz mono first.
import { execFileSync } from "node:child_process";
import { transcribe } from "./stt.js";
import { translate } from "./translate.js";

const [file, from = "es", to = "en"] = process.argv.slice(2);
if (!file) {
  console.error("usage: npm run try -- <audio file> <from> <to>");
  process.exit(1);
}
const audio = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-ar", "16000", "-ac", "1", "-f", "wav", "-"], {
  maxBuffer: 1 << 28,
});
const t0 = Date.now();
const { text, lang } = await transcribe(audio, [from, to]);
const t1 = Date.now();
console.log(`[${lang}] ${text}   (stt ${t1 - t0} ms)`);
if (text) {
  const target = lang === to ? from : to;
  const out = await translate(text, lang, target);
  console.log(`[${target}] ${out}   (translate ${Date.now() - t1} ms)`);
}
