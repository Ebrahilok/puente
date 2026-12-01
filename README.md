# puente

**Live translated captions for Discord voice calls, running on your own PC.**

You have friends who don't share a language: one speaks Spanish, another English, and you're
the one translating in the middle. puente joins the call, listens to each person who opted in,
and posts in the text channel who spoke, what they said, and a translation for every language in the call.

```
Ana: vamos todos a B, tienen la A muy defendida
↳ 🇬🇧 let's all go B, they have A really well defended
```

- **Free and local**: speech-to-text with [whisper.cpp](https://github.com/ggml-org/whisper.cpp),
  translation with a small open model on [llama.cpp](https://github.com/ggml-org/llama.cpp).
  No API keys or per-minute costs. (Any OpenAI-compatible endpoint works too: Ollama, LM Studio, a cloud API.)
- **Per speaker**: Discord sends each person's audio separately, so captions are labeled with who spoke
  and voices don't get mixed up.
- **Any language, any time**: the spoken language is detected sentence by sentence, so bilingual people can switch.
- **Opt-in**: only people who ran `/puente language` are transcribed. Audio is never saved to disk.
- **Works with Discord's end-to-end encrypted calls (DAVE)** via `@discordjs/voice` + `@snazzah/davey`.

## Why captions and not voice?

A bot can only send one audio stream, and everyone in the call hears it. With three people speaking
three languages, a spoken translation would be noise for most of them. (Optional voice output is on the roadmap.)

Bots can only join voice channels in servers, not group DM calls: make a small server for your group.

## Setup (Windows)

You need [Node.js](https://nodejs.org) 22.12+, about 4 GB of disk, and ideally a GPU.

1. **Create the bot** at <https://discord.com/developers/applications> → New Application → Bot →
   Reset Token (copy it). Copy the Application ID from General Information.
   Invite it with this URL (replace `APP_ID`), which grants Connect, View Channel and Send Messages:
   `https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=309238696960`
2. **Get the engines and models** (~3 GB):
   ```powershell
   git clone https://github.com/Ebrahilok/puente; cd puente
   npm install
   powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1            # Vulkan: AMD / Intel / NVIDIA
   powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1 -Gpu cuda  # NVIDIA (CUDA)
   ```
   `-Whisper turbo` gets a more accurate (and slower) speech model. Whisper's Vulkan build comes from AMD's
   [Lemonade](https://github.com/lemonade-sdk/whisper.cpp-rocm) project (the official Windows builds are CPU/CUDA only).
   The script also gets the Silero voice detector, which stops whisper from looping on noise.
3. **Configure**: copy `.env.example` to `.env` and fill in `DISCORD_TOKEN` and `DISCORD_CLIENT_ID`
   (and `DISCORD_GUILD_ID` so commands show up right away on your server). For slang, add notes per language
   (`NOTES_FROM_ES`, `NOTES_TO_ES`; there's a Mexican Spanish example in `.env.example`).
4. **Run**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\start-engines.ps1
   npm run try -- some-recording.wav es en   # optional: test speech + translation without Discord
   npm run build; node --env-file=.env dist/index.js
   ```

Linux/macOS: build or install whisper.cpp and llama.cpp yourself, run `whisper-server` on port 8178 and
`llama-server` on 8179 (or set `WHISPER_URL` / `LLM_URL`), then `npm run build && npm start`.

## Using it

| Command | What it does |
|---|---|
| `/puente language <lang>` | Each person runs this once: the language they read captions in. `Off` stops transcription. |
| `/puente start [captions]` | Run while you're in a voice channel. The bot joins and posts captions in the channel you typed it in (or the one you pick). After a bot restart it rejoins by itself. |
| `/puente status` | Who is transcribed, in which language. |
| `/puente stop` | Leave the call (it also leaves when everyone else has gone). |

Speak whatever language you like: it's detected for each sentence.

## How it works

```
Discord voice (Opus, per user, DAVE-decrypted)
  → decode to PCM → cut at pauses (SILENCE_MS) or every MAX_PHRASE_S seconds
  → 16 kHz mono WAV → whisper-server (/inference, language detected; two servers so one stuck clip blocks nobody)
  → drop noise, loops and Whisper hallucinations ("thanks for watching"...); drop audio that waited > 8 s
  → translate into each other language people in the call read (OpenAI-compatible chat API)
  → post in order, batched to stay under Discord rate limits

Measured on an i7-10700F + RX 9070 XT while gaming: about 1–2 s to transcribe and 0.2 s to translate
a sentence (gemma-3-4b), so a caption appears ~1.5–2.5 s after someone stops talking.
```

## Privacy

Captions are messages in your server and stay there like any other message. Audio stays in memory and only
goes to the speech and translation servers you configure (your own PC by default). Tell your friends before
using it, and let them opt out with `/puente language Off`.

## Status

Early. See [the roadmap](#roadmap). Issues and PRs welcome.

### Roadmap
- [x] Whisper on the GPU with Vulkan (AMD/Intel/NVIDIA)
- [ ] Optional spoken translation (TTS) when the call has only two languages
- [ ] Web caption overlay (for a second screen or OBS)
- [ ] Linux/macOS setup scripts and Docker

## License

MIT
