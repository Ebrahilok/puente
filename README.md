# puente

**Live translated captions for Discord voice calls, running on your own PC.**

You have friends who don't share a language: one speaks Spanish, another English, and you're
the one translating in the middle. puente joins the call, listens to each person who opted in,
and posts what they said, translated, into one thread per language. Everyone reads their own thread.

```
🎤 Ana (Spanish):  "vamos todos a B, tienen la A muy defendida"

🇬🇧 English · General       🇪🇸 Español · General
Ana: let's all go B, A is     Ana: vamos todos a B, tienen la A
     really well defended          muy defendida
-# vamos todos a B, ...
```

- **Free and local**: speech-to-text with [whisper.cpp](https://github.com/ggml-org/whisper.cpp),
  translation with a small open model on [llama.cpp](https://github.com/ggml-org/llama.cpp).
  No API keys or per-minute costs. (Any OpenAI-compatible endpoint works too: Ollama, LM Studio, a cloud API.)
- **Per speaker**: Discord sends each person's audio separately, so captions are labeled with who spoke
  and voices don't get mixed up.
- **Opt-in**: only people who ran `/puente language` are transcribed. Audio is never saved to disk.
- **Works with Discord's end-to-end encrypted calls (DAVE)** via `@discordjs/voice` + `@snazzah/davey`.

## Why captions and not voice?

A bot can only send one audio stream, and everyone in the call hears it. With three people speaking
three languages, a spoken translation would be noise for most of them. Text threads let each person
read only their language. (Optional voice output is on the roadmap.)

## Setup (Windows)

You need [Node.js](https://nodejs.org) 22.12+, about 4 GB of disk, and ideally a GPU.

1. **Create the bot** at <https://discord.com/developers/applications> → New Application → Bot →
   Reset Token (copy it). Copy the Application ID from General Information.
   Invite it with this URL (replace `APP_ID`), which grants Connect, View Channel, Send Messages,
   Create Public Threads and Send Messages in Threads:
   `https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=309238696960`
2. **Get the engines and models** (~3 GB):
   ```powershell
   git clone https://github.com/Ebrahilok/puente; cd puente
   npm install
   powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1            # AMD / Intel / any GPU
   powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1 -Gpu cuda  # NVIDIA
   ```
   `-Whisper turbo` gets a more accurate (and slower) speech model.
3. **Configure**: copy `.env.example` to `.env` and fill in `DISCORD_TOKEN` and `DISCORD_CLIENT_ID`
   (and `DISCORD_GUILD_ID` so commands show up right away on your server).
4. **Run**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\start-engines.ps1
   npm run try -- some-recording.wav es en   # optional: test speech + translation without Discord
   npm run build; npm start
   ```

Linux/macOS: build or install whisper.cpp and llama.cpp yourself, run `whisper-server` on port 8178 and
`llama-server` on 8179 (or set `WHISPER_URL` / `LLM_URL`), then `npm run build && npm start`.

## Using it

| Command | What it does |
|---|---|
| `/puente language <lang>` | Each person runs this once: the language they speak and read. `Off` stops transcription. |
| `/puente start [captions]` | Run from the voice channel you're in. The bot joins and creates a thread per language in this channel (or the one you pick). |
| `/puente status` | Who is transcribed, in which language. |
| `/puente stop` | Leave the call (it also leaves when everyone else has gone). |

If you speak several languages, set the one you usually talk in. You can read any thread.

## How it works

```
Discord voice (Opus, per user, DAVE-decrypted)
  → decode to PCM → cut at pauses (SILENCE_MS) or every MAX_PHRASE_S seconds
  → 16 kHz mono WAV → whisper-server (/inference, speaker's language)
  → drop noise and Whisper hallucinations ("thanks for watching"...)
  → translate into each other language present in the call (OpenAI-compatible chat API)
  → post in order, batched per thread to stay under Discord rate limits
```

## Privacy

Captions are messages in your server and stay there like any other message. Audio stays in memory and only
goes to the speech and translation servers you configure (your own PC by default). Tell your friends before
using it, and let them opt out with `/puente language Off`.

## Status

Early. See [the roadmap](#roadmap). Issues and PRs welcome.

### Roadmap
- [ ] whisper.cpp Vulkan build for AMD GPUs on Windows (official Windows builds are CPU/CUDA only)
- [ ] Optional spoken translation (TTS) when the call has only two languages
- [ ] Web caption overlay (for a second screen or OBS)
- [ ] Linux/macOS setup scripts and Docker

## License

MIT
