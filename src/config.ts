function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (!v) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number, got "${v}"`);
  return n;
}

export const config = {
  token: process.env.DISCORD_TOKEN ?? "",
  clientId: process.env.DISCORD_CLIENT_ID ?? "",
  guildId: process.env.DISCORD_GUILD_ID || undefined,
  whisperUrl: (process.env.WHISPER_URL ?? "http://127.0.0.1:8178").replace(/\/$/, ""),
  llmUrl: (process.env.LLM_URL ?? "http://127.0.0.1:8179/v1").replace(/\/$/, ""),
  llmModel: process.env.LLM_MODEL ?? "local",
  llmApiKey: process.env.LLM_API_KEY || undefined,
  // Extra context for the translator, e.g. where people are from and the slang they use.
  translationNotes: process.env.TRANSLATION_NOTES ?? "",
  silenceMs: num("SILENCE_MS", 700),
  maxPhraseS: num("MAX_PHRASE_S", 12),
  dataDir: process.env.DATA_DIR ?? "data",
};
