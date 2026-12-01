import {
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildTextBasedChannel,
  type VoiceBasedChannel,
} from "discord.js";
import { generateDependencyReport } from "@discordjs/voice";
import { config } from "./config.js";
import { LANGUAGES, label } from "./languages.js";
import { Session, log } from "./session.js";
import { getCalls, getLanguage, setCall, setLanguage } from "./store.js";

const command = new SlashCommandBuilder()
  .setName("puente")
  .setDescription("Live translated captions for voice calls")
  .setDMPermission(false)
  .addSubcommand((s) =>
    s
      .setName("language")
      .setDescription("The language you read captions in. Also lets the bot transcribe you (in any language).")
      .addStringOption((o) =>
        o
          .setName("language")
          .setDescription("Your language, or Off to stop being transcribed")
          .setRequired(true)
          .addChoices(
            ...Object.keys(LANGUAGES).map((code) => ({ name: label(code), value: code })),
            { name: "Off (don't transcribe me)", value: "off" },
          ),
      ),
  )
  .addSubcommand((s) =>
    s
      .setName("start")
      .setDescription("Join your voice channel and post translated captions in this channel")
      .addChannelOption((o) =>
        o
          .setName("captions")
          .setDescription("Channel for the captions (default: this channel)")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildVoice),
      ),
  )
  .addSubcommand((s) => s.setName("stop").setDescription("Leave the voice channel"))
  .addSubcommand((s) => s.setName("status").setDescription("Who is being translated, and into what"));

const sessions = new Map<string, Session>();

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

client.once(Events.ClientReady, async (c) => {
  log(`logged in as ${c.user.tag}`);
  const rest = new REST().setToken(config.token);
  const route = config.guildId
    ? Routes.applicationGuildCommands(config.clientId, config.guildId)
    : Routes.applicationCommands(config.clientId);
  await rest.put(route, { body: [command.toJSON()] });
  log(`slash commands registered ${config.guildId ? "on one server" : "globally"}`);

  // Rejoin calls that were being translated before a restart, if people are still in them.
  for (const [guildId, call] of Object.entries(getCalls())) {
    try {
      const guild = await c.guilds.fetch(guildId);
      const voice = await guild.channels.fetch(call.voice);
      const text = await guild.channels.fetch(call.text);
      if (!voice?.isVoiceBased() || !text?.isTextBased() || !voice.members.some((m) => !m.user.bot)) {
        setCall(guildId, null);
        continue;
      }
      await openSession(guild, voice, text as GuildTextBasedChannel);
      log(`rejoined ${voice.name} after a restart`);
    } catch (e) {
      log(`could not rejoin the call in ${guildId}:`, e);
      setCall(guildId, null);
    }
  }
});

async function openSession(guild: Guild, voice: VoiceBasedChannel, text: GuildTextBasedChannel): Promise<Session> {
  sessions.get(guild.id)?.stop();
  const session = new Session(guild, voice, text, () => {
    if (sessions.get(guild.id) === session) sessions.delete(guild.id);
  });
  sessions.set(guild.id, session);
  setCall(guild.id, { voice: voice.id, text: text.id });
  await session.ready();
  return session;
}

client.on(Events.InteractionCreate, async (i) => {
  if (!i.isChatInputCommand() || i.commandName !== "puente" || !i.inCachedGuild()) return;
  try {
    await handle(i);
  } catch (e) {
    log("command failed:", e);
    const content = `Something went wrong: ${e instanceof Error ? e.message : String(e)}`;
    if (i.deferred || i.replied) await i.editReply(content).catch(() => {});
    else await i.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
  }
});

// End the session when everyone else has left the call.
client.on(Events.VoiceStateUpdate, (oldState) => {
  const s = sessions.get(oldState.guild.id);
  if (s && oldState.channelId === s.voice.id && s.voice.members.filter((m) => !m.user.bot).size === 0) {
    setCall(oldState.guild.id, null);
    s.stop();
  }
});

async function handle(i: ChatInputCommandInteraction<"cached">): Promise<void> {
  const sub = i.options.getSubcommand();

  if (sub === "language") {
    const lang = i.options.getString("language", true);
    setLanguage(i.guildId, i.user.id, lang === "off" ? null : lang);
    await i.reply({
      flags: MessageFlags.Ephemeral,
      content:
        lang === "off"
          ? "Done. The bot won't transcribe you anymore."
          : `Done. Captions get translated into ${label(lang)} for you. Speak any language you like: the bot detects it sentence by sentence.`,
    });
    return;
  }

  if (sub === "stop") {
    const s = sessions.get(i.guildId);
    setCall(i.guildId, null);
    s?.stop();
    await i.reply({ content: s ? "Left the call. 👋" : "I'm not in a call.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === "status") {
    const s = sessions.get(i.guildId);
    if (!s) {
      await i.reply({ content: "I'm not in a call. Use `/puente start`.", flags: MessageFlags.Ephemeral });
      return;
    }
    const lines = s.voice.members
      .filter((m) => !m.user.bot)
      .map((m) => {
        const l = getLanguage(i.guildId, m.id);
        return `- ${m.displayName}: ${l ? `reads ${label(l)}` : "not transcribed (no `/puente language` set)"}`;
      });
    await i.reply({ content: `In **${s.voice.name}**, captions in ${s.text}:\n${lines.join("\n")}`, flags: MessageFlags.Ephemeral });
    return;
  }

  // start
  const voice = i.member.voice.channel;
  if (!voice) {
    await i.reply({ content: "Join a voice channel first.", flags: MessageFlags.Ephemeral });
    return;
  }
  const text = (i.options.getChannel("captions") ?? i.channel) as GuildTextBasedChannel | null;
  if (!text || (text.type !== ChannelType.GuildText && text.type !== ChannelType.GuildVoice)) {
    await i.reply({ content: "Pick a text channel (or a voice channel's chat) with the `captions` option.", flags: MessageFlags.Ephemeral });
    return;
  }
  const me = i.guild.members.me!;
  const missing = [
    [voice.permissionsFor(me).has(PermissionFlagsBits.Connect), `Connect in ${voice}`],
    [text.permissionsFor(me).has(PermissionFlagsBits.ViewChannel), `View Channel in ${text}`],
    [text.permissionsFor(me).has(PermissionFlagsBits.SendMessages), `Send Messages in ${text}`],
  ].filter(([ok]) => !ok);
  if (missing.length) {
    await i.reply({ content: `I'm missing permissions: ${missing.map(([, p]) => p).join(", ")}.`, flags: MessageFlags.Ephemeral });
    return;
  }

  await i.deferReply();
  await openSession(i.guild, voice, text);

  const missingLang = voice.members.filter((m) => !m.user.bot && !getLanguage(i.guildId, m.id)).map((m) => m.displayName);
  await i.editReply(
    `🎙️ **Translating ${voice}.** Captions go to ${text}: who spoke, what they said, and a translation for each language in the call.\n` +
      `Only people who ran \`/puente language\` are transcribed. Audio isn't saved: it goes to the speech and translation servers and is then discarded.` +
      (missingLang.length ? `\nNot transcribed yet: ${missingLang.join(", ")}. Run \`/puente language\` to join in.` : ""),
  );
}

if (!config.token || !config.clientId) {
  console.error("Set DISCORD_TOKEN and DISCORD_CLIENT_ID (copy .env.example to .env).");
  process.exit(1);
}
log("\n" + generateDependencyReport());
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    for (const s of sessions.values()) s.stop();
    void client.destroy().finally(() => process.exit(0));
  });
}
await client.login(config.token);
