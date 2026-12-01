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
  // One or more whisper-servers, comma-separated. With two, one stuck clip does not block everyone.
  whisperUrls: (process.env.WHISPER_URL ?? "http://127.0.0.1:8178")
    .split(",")
    .map((u) => u.trim().replace(/\/$/, ""))
    .filter(Boolean),
  llmUrl: (process.env.LLM_URL ?? "http://127.0.0.1:8179/v1").replace(/\/$/, ""),
  llmModel: process.env.LLM_MODEL ?? "local",
  llmApiKey: process.env.LLM_API_KEY || undefined,
  silenceMs: num("SILENCE_MS", 700),
  maxPhraseS: num("MAX_PHRASE_S", 12),
  dataDir: process.env.DATA_DIR ?? "data",
};
