import { describe, expect, it } from "vitest";
import { rms, toWhisperPcm, wav } from "../src/audio.js";
import { LineSink, Ordered, Pool, Serial } from "../src/queue.js";
import { isLoop, isNoise, pickLanguage } from "../src/stt.js";
import { clean, notesFor, passThrough, tooLong } from "../src/translate.js";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("audio", () => {
  it("downmixes 48 kHz stereo to 16 kHz mono", () => {
    const frames = 4800; // 0.1 s
    const b = Buffer.alloc(frames * 4);
    for (let i = 0; i < frames; i++) {
      b.writeInt16LE(1000, i * 4);
      b.writeInt16LE(3000, i * 4 + 2);
    }
    const out = toWhisperPcm(b);
    expect(out.length).toBe(1600);
    expect(out.every((s) => s === 2000)).toBe(true);
  });

  it("writes a valid WAV header", () => {
    const w = wav(new Int16Array(16000));
    expect(w.length).toBe(44 + 32000);
    expect(w.toString("ascii", 0, 4)).toBe("RIFF");
    expect(w.readUInt32LE(24)).toBe(16000);
    expect(w.readUInt32LE(40)).toBe(32000);
  });

  it("measures level", () => {
    expect(rms(new Int16Array(100))).toBe(0);
    expect(rms(new Int16Array(100).fill(16384))).toBeCloseTo(0.5);
  });
});

describe("noise filter", () => {
  it.each(["", "  ", "[Music]", "(risas)", "♪♪", "Thank you for watching!", "Subtítulos realizados por la comunidad de Amara.org", "..."])(
    "drops %j",
    (t) => expect(isNoise(t)).toBe(true),
  );
  it.each(["Vamos al punto B", "thank you", "push mid now"])("keeps %j", (t) => expect(isNoise(t)).toBe(false));
});

describe("translation cleanup", () => {
  it("removes wrappers small models add", () => {
    expect(clean('"Let\'s go to B"')).toBe("Let's go to B");
    expect(clean("Translation: hello")).toBe("hello");
    expect(clean("<think>hmm</think>\nhello")).toBe("hello");
  });
});

describe("LineSink", () => {
  it("joins lines that arrive while a send is in flight", async () => {
    const sent: string[] = [];
    let release!: () => void;
    const sink = new LineSink((m) => {
      sent.push(m);
      return sent.length === 1 ? new Promise<void>((r) => (release = r)) : Promise.resolve();
    });
    sink.push("a");
    sink.push("b");
    sink.push("c");
    await tick();
    expect(sent).toEqual(["a"]);
    release();
    await tick();
    await tick();
    expect(sent).toEqual(["a", "b\nc"]);
  });

  it("respects the length limit", async () => {
    const sent: string[] = [];
    let release!: () => void;
    const sink = new LineSink((m) => {
      sent.push(m);
      return sent.length === 1 ? new Promise<void>((r) => (release = r)) : Promise.resolve();
    }, undefined, 10);
    sink.push("first");
    sink.push("12345");
    sink.push("67890");
    sink.push("x".repeat(50));
    release();
    for (let i = 0; i < 5; i++) await tick();
    expect(sent).toEqual(["first", "12345", "67890", "x".repeat(9) + "…"]);
  });

  it("keeps going after a failed send", async () => {
    const sent: string[] = [];
    const errors: unknown[] = [];
    const sink = new LineSink(async (m) => {
      if (m === "bad") throw new Error("boom");
      sent.push(m);
    }, (e) => errors.push(e));
    sink.push("bad");
    sink.push("good");
    for (let i = 0; i < 5; i++) await tick();
    expect(sent).toEqual(["good"]);
    expect(errors).toHaveLength(1);
  });
});

describe("Ordered", () => {
  it("delivers in start order even when later jobs finish first", async () => {
    const got: number[] = [];
    const o = new Ordered<number>((v) => got.push(v));
    const wait = (ms: number, v: number) => () => new Promise<number>((r) => setTimeout(() => r(v), ms));
    o.run(wait(30, 1));
    o.run(wait(5, 2));
    o.run(async () => undefined); // skipped (nothing heard)
    await o.run(wait(1, 3));
    expect(got).toEqual([1, 2, 3]);
  });

  it("a failed job does not block the next ones", async () => {
    const got: number[] = [];
    const errs: unknown[] = [];
    const o = new Ordered<number>((v) => got.push(v), (e) => errs.push(e));
    o.run(async () => {
      throw new Error("x");
    });
    await o.run(async () => 2);
    expect(got).toEqual([2]);
    expect(errs).toHaveLength(1);
  });
});

describe("Serial", () => {
  it("never runs two jobs at once", async () => {
    const s = new Serial();
    let running = 0;
    let max = 0;
    const job = async () => {
      running++;
      max = Math.max(max, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
    };
    await Promise.all([s.run(job), s.run(job), s.run(async () => { throw new Error("x"); }).catch(() => {}), s.run(job)]);
    expect(max).toBe(1);
  });
});

describe("pickLanguage", () => {
  it("takes the detected language when someone in the call uses it", () => {
    expect(pickLanguage({ es: 0.6, en: 0.3 }, ["en", "es"])).toBe("es");
  });
  it("prefers a call language over an unsure close language (Galician vs Spanish)", () => {
    expect(pickLanguage({ gl: 0.5, es: 0.4, en: 0.05 }, ["en", "es"])).toBe("es");
  });
  it("trusts a very confident detection even if nobody reads that language", () => {
    expect(pickLanguage({ fr: 0.95, en: 0.03 }, ["en", "es"])).toBe("fr");
  });
  it("works with no expected languages or no probabilities", () => {
    expect(pickLanguage({ de: 0.4 }, [])).toBe("de");
    expect(pickLanguage({}, ["en"])).toBe("en");
  });
});

describe("translation guards", () => {
  it("passes laughter through untranslated", () => {
    for (const t of ["jaja", "jajaja", "JAJAJ", "jeje", "haha", "lol", "xD", "lmao"]) expect(passThrough(t)).toBe(true);
    for (const t of ["eso", "no", "jalo", "hola"]) expect(passThrough(t)).toBe(false);
  });
  it("rejects translations far longer than the source", () => {
    expect(tooLong("eso", "No mames, wey, ¿qué pedo? Estaba jugando y nos cayeron esos mancos.")).toBe(true);
    expect(tooLong("No mames wey", "No way dude")).toBe(false);
  });
  it("uses source notes only from that language and style notes only into it", () => {
    const env = { NOTES_FROM_ES: "glossary", NOTES_TO_ES: "Mexican Spanish" };
    expect(notesFor("es", "en", env)).toEqual(["About the speaker: glossary"]);
    expect(notesFor("en", "es", env)).toEqual(["How to write the translation: Mexican Spanish"]);
    expect(notesFor("en", "fr", env)).toEqual([]);
  });
});

describe("Pool", () => {
  it("runs one job per resource and lets the others continue past a stuck one", async () => {
    const pool = new Pool(["a", "b"]);
    const used: string[] = [];
    let release!: () => void;
    const stuck = pool.run((r) => { used.push(r); return new Promise<void>((res) => (release = res)); });
    const quick = [1, 2, 3].map(() => pool.run(async (r) => { used.push(r); }));
    await Promise.all(quick);
    expect(used).toEqual(["a", "b", "b", "b"]);
    release();
    await stuck;
  });
});

describe("whisper loops", () => {
  it.each([
    "no no no no no no no",
    "I'm going to go. I'm going to go. I'm going to go. I'm going to go.",
    "vamos vamos vamos vamos vamos vamos vamos",
  ])("drops %j", (t) => {
    expect(isLoop(t)).toBe(true);
    expect(isNoise(t)).toBe(true);
  });
  it.each(["no no no, wait", "Okay guys, I'm going to push mid, cover me from the left side", "sí sí, ya voy"])(
    "keeps %j",
    (t) => expect(isLoop(t)).toBe(false),
  );
});
