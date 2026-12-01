import {
  EndBehaviorType,
  VoiceConnectionStatus,
  entersState,
  joinVoiceChannel,
  type VoiceConnection,
} from "@discordjs/voice";
import type { Guild, GuildTextBasedChannel, VoiceBasedChannel } from "discord.js";
import OpusScript from "opusscript";
import { BYTES_PER_SECOND_48K_STEREO, rms, toWhisperPcm, wav } from "./audio.js";
import { config } from "./config.js";
import { LANGUAGES } from "./languages.js";
import { LineSink, Ordered, Pool } from "./queue.js";
import { getLanguage } from "./store.js";
import { transcribe } from "./stt.js";
import { translate } from "./translate.js";

const MIN_SPEECH_S = 0.6; // shorter clips are clicks, breaths and game sounds (seen: many 0.5 s clips with no words)
const MAX_WAIT_MS = 8_000; // drop audio that waited longer than this for whisper
const MIN_RMS = 0.004; // quieter clips are background noise
const stt = new Pool(config.whisperUrls); // shared by all calls: one clip per whisper-server at a time

interface Caption {
  speaker: string;
  from: string;
  original: string;
  translations: Map<string, string>;
}

export function log(...args: unknown[]): void {
  console.log(new Date().toISOString().slice(11, 19), ...args);
}

/** One translated call: the bot in a voice channel, captions in one text channel. */
export class Session {
  private readonly connection: VoiceConnection;
  private readonly listening = new Set<string>();
  private readonly out: LineSink;
  private readonly ordered = new Ordered<Caption>((c) => this.post(c), (e) => log("caption failed:", e));
  private stopped = false;

  constructor(
    readonly guild: Guild,
    readonly voice: VoiceBasedChannel,
    readonly text: GuildTextBasedChannel,
    private readonly onEnd: () => void,
  ) {
    this.out = new LineSink((m) => this.text.send({ content: m, allowedMentions: { parse: [] } }), (e) => log("send failed:", e));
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

  /** Languages people in the call read (from /puente language). Captions are translated into each. */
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
    if (!getLanguage(this.guild.id, userId)) return; // not opted in: never recorded
    this.listening.add(userId);

    const opus = this.connection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: config.silenceMs },
    });
    // Decode packet by packet: a stream decoder dies on the first bad packet (they happen
    // when someone joins or the call's encryption keys change), and the person would stop
    // being transcribed. Here a bad packet is just skipped.
    const decoder = new OpusScript(48000, 2, OpusScript.Application.AUDIO);
    const chunks: Buffer[] = [];
    let bytes = 0;
    let bad = 0;
    const maxBytes = config.maxPhraseS * BYTES_PER_SECOND_48K_STEREO;

    const flush = () => {
      if (!bytes) return;
      const pcm = Buffer.concat(chunks, bytes);
      chunks.length = 0;
      bytes = 0;
      this.handle(userId, pcm);
    };

    opus.on("data", (packet: Buffer) => {
      let pcm: Buffer;
      try {
        pcm = Buffer.from(decoder.decode(packet));
      } catch {
        bad++;
        return;
      }
      chunks.push(pcm);
      bytes += pcm.length;
      if (bytes >= maxBytes) flush(); // long monologue: caption it in pieces
    });
    opus.on("error", (e) => log("receive error:", e.message));

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (bad) log(`skipped ${bad} bad audio packet(s)`);
      flush();
      decoder.delete();
      this.listening.delete(userId);
    };
    opus.once("end", finish);
    opus.once("close", finish); // also when the stream is destroyed without ending
  }

  private handle(userId: string, stereo48k: Buffer): void {
    const pcm = toWhisperPcm(stereo48k);
    const seconds = pcm.length / 16000;
    if (seconds < MIN_SPEECH_S || rms(pcm) < MIN_RMS) return;
    const member = this.guild.members.cache.get(userId);
    const speaker = member?.displayName ?? "someone";
    const queued = Date.now();

    void this.ordered.run(async () => {
      const langs = [...this.languages()];
      let t0 = 0;
      const result = await stt.run(async (url) => {
        t0 = Date.now();
        // In a live call a caption this late is useless, and skipping it stops the delay from snowballing.
        if (t0 - queued > MAX_WAIT_MS) return null;
        return transcribe(wav(pcm), langs, url);
      });
      const t1 = Date.now();
      if (!result) {
        log(`${speaker}: dropped ${seconds.toFixed(1)}s of audio that waited ${t0 - queued}ms (queue too long)`);
        return undefined;
      }
      const { text: original, lang: from } = result;
      if (!original) {
        log(`${speaker}: ${seconds.toFixed(1)}s of noise, nothing said | waited ${t0 - queued}ms | stt ${t1 - t0}ms`);
        return undefined;
      }
      const targets = langs.filter((l) => l !== from);
      const results = await Promise.all(
        targets.map(async (to) => [to, await translate(original, from, to)] as const),
      );
      log(
        `${speaker} [${from}] ${seconds.toFixed(1)}s audio | waited ${t0 - queued}ms | stt ${t1 - t0}ms | translate ${Date.now() - t1}ms`,
      );
      return { speaker, from, original, translations: new Map(results) };
    });
  }

  /** "**Ana:** vamos a B" then one line per translation: "↳ 🇬🇧 let's go B". */
  private post(c: Caption): void {
    if (this.stopped) return;
    const lines = [`**${c.speaker}:** ${c.original}`];
    for (const [to, text] of c.translations) {
      if (text && text !== c.original) lines.push(`↳ ${LANGUAGES[to]?.flag ?? to} ${text}`);
    }
    this.out.push(lines.join("\n"));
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
