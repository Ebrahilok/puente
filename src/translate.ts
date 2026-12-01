import { config } from "./config.js";
import { ENGLISH_NAMES } from "./languages.js";

export function prompt(from: string, to: string, notes = config.translationNotes): string {
  const f = ENGLISH_NAMES[from] ?? from;
  const t = ENGLISH_NAMES[to] ?? to;
  return (
    `You translate live voice chat between friends from ${f} to ${t}. ` +
    `The text is an automatic transcript of casual speech, so it may have small errors, slang or gaming terms. ` +
    `Translate the meaning naturally, keeping the tone, slang and swearing. Keep names as they are. ` +
    `Reply with the ${t} translation only: no quotes, notes or explanations.` +
    (notes ? ` About the speakers: ${notes}` : "")
  );
}

/** Strips things small models sometimes add around a translation. */
export function clean(out: string): string {
  let s = out.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  s = s.replace(/^(translation|traducción)\s*:\s*/i, "");
  if (/^".*"$/s.test(s) || /^“.*”$/s.test(s)) s = s.slice(1, -1);
  return s.trim();
}

/** Translates with any OpenAI-compatible chat endpoint (llama.cpp server, Ollama, LM Studio...). */
export async function translate(text: string, from: string, to: string): Promise<string> {
  if (from === to) return text;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (config.llmApiKey) headers.authorization = `Bearer ${config.llmApiKey}`;
  const res = await fetch(`${config.llmUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: config.llmModel,
      temperature: 0.2,
      max_tokens: 400,
      messages: [
        { role: "system", content: prompt(from, to) },
        { role: "user", content: text },
      ],
    }),
  });
  if (!res.ok) throw new Error(`translation server ${res.status}: ${await res.text()}`);
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return clean(body.choices?.[0]?.message?.content ?? "");
}
