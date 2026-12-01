import {
  EndBehaviorType,
  VoiceConnectionStatus,
  entersState,
  joinVoiceChannel,
  type VoiceConnection,
} from "@discordjs/voice";
import type { Guild, TextChannel, ThreadChannel, VoiceBasedChannel } from "discord.js";
import prism from "prism-media";
import { BYTES_PER_SECOND_48K_STEREO, rms, toWhisperPcm, wav } from "./audio.js";
import { config } from "./config.js";
import { label } from "./languages.js";
import { LineSink, Ordered, Serial } from "./queue.js";
import { getLanguage } from "./store.js";
import { transcribe } from "./stt.js";
import { translate } from "./translate.js";

const MIN_SPEECH_S = 0.4; // shorter clips are clicks and coughs
const MIN_RMS = 0.004; // quieter clips are background noise
const stt = new Serial(); // shared: one whisper-server for the whole bot

interface Caption {
  speaker: string;
  from: string;
  original: string;
  translations: Map<string, string>;
}

export function log(...args: unknown[]): void {
  console.log(new Date().toISOString().slice(11, 19), ...args);
}

/** One translated call: the bot in a voice channel, captions in threads of a text channel. */
export class Session {
  private readonly connection: VoiceConnection;
  private readonly listening = new Set<string>();
  private readonly threads = new Map<string, Promise<LineSink>>();
  private readonly ordered = new Ordered<Caption>((c) => this.post(c), (e) => log("caption failed:", e));
  private stopped = false;

  constructor(
    readonly guild: Guild,
    readonly voice: VoiceBasedChannel,
    readonly text: TextChannel,
    private readonly onEnd: () => void,
  ) {
    this.connection = joinVoiceChannel({
      guildId: guild.id,
      channelId: voice.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: false,
      selfMute: true,
    });
    this.connection.receiver.speaking.on("start", (userId) => this.listen(userId));
    this.connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        // Moved to another channel or a brief network drop: Discord reconnects by itself.
        await Promise.race([
          entersState(this.connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(this.connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        this.stop();
      }
    });
    this.connection.on(VoiceConnectionStatus.Destroyed, () => this.stop());
    this.connection.on("debug", (m) => {
      if (/decrypt/i.test(m)) log("voice:", m);
    });
  }

  async ready(): Promise<void> {
    await entersState(this.connection, VoiceConnectionStatus.Ready, 20_000);
  }

  /** Languages that need a caption thread: everyone in the call who opted in. */
  languages(): Set<string> {
    const langs = new Set<string>();
    for (const [id] of this.voice.members) {
      const l = getLanguage(this.guild.id, id);
      if (l) langs.add(l);
    }
    return langs;
  }

  private listen(userId: string): void {
    if (this.stopped || this.listening.has(userId)) return;
    const from = getLanguage(this.guild.id, userId);
    if (!from) return; // not opted in: never recorded
    this.listening.add(userId);

    const opus = this.connection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: config.silenceMs },
    });
    const decoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });
    const chunks: Buffer[] = [];
    let bytes = 0;
    const maxBytes = config.maxPhraseS * BYTES_PER_SECOND_48K_STEREO;

    const flush = () => {
      if (!bytes) return;
      const pcm = Buffer.concat(chunks, bytes);
      chunks.length = 0;
      bytes = 0;
      this.handle(userId, from, pcm);
    };

    decoder.on("data", (d: Buffer) => {
      chunks.push(d);
      bytes += d.length;
      if (bytes >= maxBytes) flush(); // long monologue: caption it in pieces
    });
    decoder.on("error", (e) => log("opus decode error:", e.message));
    opus.on("error", (e) => log("receive error:", e.message));
    opus.pipe(decoder);
    opus.once("end", () => {
      decoder.end();
    });
    decoder.once("end", () => {
      flush();
      this.listening.delete(userId);
    });
  }

  private handle(userId: string, from: string, stereo48k: Buffer): void {
    const pcm = toWhisperPcm(stereo48k);
    const seconds = pcm.length / 16000;
    if (seconds < MIN_SPEECH_S || rms(pcm) < MIN_RMS) return;
    const member = this.guild.members.cache.get(userId);
    const speaker = member?.displayName ?? "someone";

    void this.ordered.run(async () => {
      const t0 = Date.now();
      const original = await stt.run(() => transcribe(wav(pcm), from));
      if (!original) return undefined;
      const t1 = Date.now();
      const targets = [...this.languages()].filter((l) => l !== from);
      const results = await Promise.all(
        targets.map(async (to) => [to, await translate(original, from, to)] as const),
      );
      log(`${speaker} [${from}] ${seconds.toFixed(1)}s audio | stt ${t1 - t0}ms | translate ${Date.now() - t1}ms`);
      return { speaker, from, original, translations: new Map(results) };
    });
  }

  private post(c: Caption): void {
    if (this.stopped) return;
    void this.sink(c.from).then((s) => s.push(`**${c.speaker}:** ${c.original}`));
    for (const [to, text] of c.translations) {
      if (!text) continue;
      void this.sink(to).then((s) => s.push(`**${c.speaker}:** ${text}\n-# ${c.original}`));
    }
  }

  /** The caption thread for a language, created on first use. */
  private sink(lang: string): Promise<LineSink> {
    let s = this.threads.get(lang);
    if (!s) {
      s = this.findOrCreateThread(lang).then(
        (thread) => new LineSink((m) => thread.send({ content: m, allowedMentions: { parse: [] } }), (e) => log("send failed:", e)),
      );
      s.catch((e) => {
        log(`could not open the ${lang} thread:`, e);
        this.threads.delete(lang);
      });
      this.threads.set(lang, s);
    }
    return s;
  }

  private async findOrCreateThread(lang: string): Promise<ThreadChannel> {
    const name = `${label(lang)} · ${this.voice.name}`;
    const active = await this.text.threads.fetchActive();
    const existing = active.threads.find((t) => t.name === name);
    if (existing) return existing;
    return this.text.threads.create({ name, autoArchiveDuration: 1440, reason: "puente captions" });
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    try {
      this.connection.destroy();
    } catch {
      // already destroyed
    }
    this.onEnd();
  }
}
