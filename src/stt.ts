import { config } from "./config.js";

// Phrases Whisper invents on silence or noise (subtitle credits, outros).
// Matched after lowercasing and stripping punctuation.
const HALLUCINATIONS = [
  "thank you for watching",
  "thanks for watching",
  "please subscribe",
  "subtitles by the amaraorg community",
  "subtítulos realizados por la comunidad de amaraorg",
  "subtítulos por la comunidad de amaraorg",
  "gracias por ver el video",
  "gracias por ver",
  "suscríbete",
  "you",
  "bye",
];

function normalize(s: string): string {
  return s.toLowerCase().replace(/[\p{P}\p{S}]/gu, "").replace(/\s+/g, " ").trim();
}

/**
 * True if the text is the same few words over and over: Whisper sometimes loops like this
 * on unclear audio ("no no no no no no..." or a phrase repeated until the limit).
 */
export function isLoop(text: string): boolean {
  const w = normalize(text).split(" ").filter(Boolean);
  for (let n = 1; n <= 4; n++) {
    for (let i = 0; i + n * 4 <= w.length; i++) {
      const gram = w.slice(i, i + n).join(" ");
      let k = 1;
      while (w.slice(i + k * n, i + (k + 1) * n).join(" ") === gram) k++;
      if (k >= (n === 1 ? 6 : 4)) return true;
    }
  }
  return w.length >= 12 && new Set(w).size / w.length < 0.3;
}

/** True if the text is empty, a bracketed sound tag like "[music]", a known hallucination or a loop. */
export function isNoise(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (isLoop(t)) return true;
  if (/^[\[(（*♪].*[\])）*♪]$/.test(t)) return true;
  const n = normalize(t);
  if (!n) return true;
  return HALLUCINATIONS.includes(n);
}

/** Above this confidence, a detected language is trusted even if nobody in the call reads it. */
const SURE = 0.8;

/**
 * Picks the language of a phrase from Whisper's detection. Short clips are often
 * misdetected as a close language (Spanish as Galician), so the languages people in
 * the call use win unless Whisper is very sure of another one.
 */
export function pickLanguage(probs: Record<string, number>, expected: string[]): string | undefined {
  const ranked = Object.entries(probs).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return expected[0];
  const [top, p] = ranked[0];
  if (expected.includes(top) || p >= SURE || !expected.length) return top;
  return ranked.find(([l]) => expected.includes(l))?.[0] ?? expected[0];
}

async function inference(url: string, wavFile: Buffer, language: string) {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(wavFile)], { type: "audio/wav" }), "audio.wav");
  form.append("language", language);
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  const res = await fetch(`${url}/inference`, { method: "POST", body: form });
  if (!res.ok) throw new Error(`whisper-server ${res.status}: ${await res.text()}`);
  const body = (await res.json()) as { text?: string; language_probabilities?: Record<string, number> };
  return { text: (body.text ?? "").replace(/\s+/g, " ").trim(), probs: body.language_probabilities ?? {} };
}

/**
 * Sends a WAV to whisper.cpp's whisper-server, detecting the spoken language.
 * `expected` are the languages people in the call use. Returns text "" if nothing useful was said.
 */
export async function transcribe(
  wavFile: Buffer,
  expected: string[],
  url = config.whisperUrls[0],
): Promise<{ text: string; lang: string }> {
  let { text, probs } = await inference(url, wavFile, "auto");
  const detected = Object.entries(probs).sort((a, b) => b[1] - a[1])[0]?.[0];
  const lang = pickLanguage(probs, expected) ?? "en";
  if (detected && lang !== detected) ({ text } = await inference(url, wavFile, lang)); // rare: redo in the right language
  return { text: isNoise(text) ? "" : text, lang };
}
