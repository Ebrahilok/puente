import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.js";

// Per-user language, keyed "guildId:userId". Setting a language is also the
// user's opt-in: the bot only transcribes people who have one.
type Prefs = Record<string, string>;

const file = () => join(config.dataDir, "languages.json");
let prefs: Prefs | null = null;

function load(): Prefs {
  if (prefs) return prefs;
  try {
    prefs = JSON.parse(readFileSync(file(), "utf8")) as Prefs;
  } catch {
    prefs = {};
  }
  return prefs;
}

function save(): void {
  mkdirSync(config.dataDir, { recursive: true });
  const tmp = file() + ".tmp";
  writeFileSync(tmp, JSON.stringify(prefs, null, 2));
  renameSync(tmp, file());
}

export function getLanguage(guildId: string, userId: string): string | undefined {
  return load()[`${guildId}:${userId}`];
}

export function setLanguage(guildId: string, userId: string, lang: string | null): void {
  const p = load();
  if (lang) p[`${guildId}:${userId}`] = lang;
  else delete p[`${guildId}:${userId}`];
  save();
}

// Active calls, so a restarted bot can rejoin them: guildId -> channel ids.
type Calls = Record<string, { voice: string; text: string }>;
const callsFile = () => join(config.dataDir, "calls.json");

export function getCalls(): Calls {
  try {
    return JSON.parse(readFileSync(callsFile(), "utf8")) as Calls;
  } catch {
    return {};
  }
}

export function setCall(guildId: string, call: { voice: string; text: string } | null): void {
  const c = getCalls();
  if (call) c[guildId] = call;
  else delete c[guildId];
  mkdirSync(config.dataDir, { recursive: true });
  writeFileSync(callsFile() + ".tmp", JSON.stringify(c, null, 2));
  renameSync(callsFile() + ".tmp", callsFile());
}
