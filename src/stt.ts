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

/** True if the text is empty, a bracketed sound tag like "[music]", or a known hallucination. */
export function isNoise(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (/^[\[(（*♪].*[\])）*♪]$/.test(t)) return true;
  const n = normalize(t);
  if (!n) return true;
  return HALLUCINATIONS.includes(n);
}

/** Sends a WAV to whisper.cpp's whisper-server and returns the text ("" if nothing useful). */
export async function transcribe(wavFile: Buffer, language: string): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(wavFile)], { type: "audio/wav" }), "audio.wav");
  form.append("language", language);
  form.append("response_format", "json");
  form.append("temperature", "0");
  const res = await fetch(`${config.whisperUrl}/inference`, { method: "POST", body: form });
  if (!res.ok) throw new Error(`whisper-server ${res.status}: ${await res.text()}`);
  const body = (await res.json()) as { text?: string };
  const text = (body.text ?? "").replace(/\s+/g, " ").trim();
  return isNoise(text) ? "" : text;
}
