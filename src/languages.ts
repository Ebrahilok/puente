// Languages offered in /puente language. Whisper and the translation model
// support many more; add them here (ISO 639-1 code -> label).
export const LANGUAGES: Record<string, { name: string; flag: string }> = {
  en: { name: "English", flag: "🇬🇧" },
  es: { name: "Español", flag: "🇪🇸" },
  pt: { name: "Português", flag: "🇧🇷" },
  fr: { name: "Français", flag: "🇫🇷" },
  de: { name: "Deutsch", flag: "🇩🇪" },
  it: { name: "Italiano", flag: "🇮🇹" },
  ru: { name: "Русский", flag: "🇷🇺" },
  tr: { name: "Türkçe", flag: "🇹🇷" },
  pl: { name: "Polski", flag: "🇵🇱" },
  ar: { name: "العربية", flag: "🇸🇦" },
  ja: { name: "日本語", flag: "🇯🇵" },
  ko: { name: "한국어", flag: "🇰🇷" },
  zh: { name: "中文", flag: "🇨🇳" },
  hi: { name: "हिन्दी", flag: "🇮🇳" },
};

// English names, used in the translation prompt.
export const ENGLISH_NAMES: Record<string, string> = {
  en: "English", es: "Spanish", pt: "Portuguese", fr: "French", de: "German",
  it: "Italian", ru: "Russian", tr: "Turkish", pl: "Polish", ar: "Arabic",
  ja: "Japanese", ko: "Korean", zh: "Chinese", hi: "Hindi",
};

export function label(code: string): string {
  const l = LANGUAGES[code];
  return l ? `${l.flag} ${l.name}` : code;
}
