import {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Collection
} from 'discord.js';

// ---------------------- CONFIG ----------------------
// These values must be set as Environment Variables in Render
// DISCORD_TOKEN: your bot token
// OWNER_ID: your Discord user ID
// PREFIX: bot command prefix, e.g., "-"

const PREFIX = process.env.PREFIX || '-';
const OWNER_ID = process.env.OWNER_ID;
const DISCORD_TOKEN = process.env.DISCORD_TOKEN;

if (!DISCORD_TOKEN || !OWNER_ID) {
  console.error('ERROR: DISCORD_TOKEN and OWNER_ID must be set in environment variables!');
  process.exit(1);
}

// ---------------------- CLIENT ----------------------
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMessageReactions
  ],
  partials: [Partials.Channel, Partials.Message, Partials.Reaction]
});

// In-memory RPS game state
const state = {
  rpsGames: new Collection() // messageId -> game data
};

client.once('ready', () => {
  console.log(`Logged in as ${client.user.tag}`);
  client.user.setActivity('🎲 Playing Fair Games | lolersCasinoBot');
});

// ---------------------- HELPERS ----------------------
function rollDie() {
  return Math.floor(Math.random() * 6) + 1; // 1..6
}

const RPS = ['rock', 'paper', 'scissors'];
const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

function rpsResult(a, b) {
  if (a === b) return 'draw';
  return BEATS[a] === b ? 'a' : 'b';
}

function rpsButtons(disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('rps_rock').setLabel('Rock').setEmoji('🪨').setStyle(ButtonStyle.Danger).setDisabled(disabled),
    new ButtonBuilder().setCustomId('rps_paper').setLabel('Paper').setEmoji('🧻').setStyle(ButtonStyle.Danger).setDisabled(disabled),
    new ButtonBuilder().setCustomId('rps_scissors').setLabel('Scissors').setEmoji('✂️').setStyle(ButtonStyle.Danger).setDisabled(disabled)
  );
}

// ---------------------- MESSAGE COMMANDS ----------------------
client.on('messageCreate', async (msg) => {
  if (msg.author.bot) return;
  const args = msg.content.trim().split(/\s+/);
  const cmd = args.shift()?.toLowerCase();

  // ----- Dice Roll -----
  if (cmd === `${PREFIX}roll`) {
    const d1 = rollDie();
    const d2 = rollDie();
    const embed = new EmbedBuilder()
      .setColor(0x1abc9c)
      .setTitle("🎲 lolersCasinoBot Dice Roll")
      .setDescription('(6-sided dice)')
      .addFields({ name: 'Result', value: `${msg.member.displayName} rolled **${d1}** & **${d2}**`, inline: false })
      .setFooter({ text: 'Play fair, have fun!' })
      .setThumbnail('https://i.imgur.com/VY7R5gF.png');
    await msg.channel.send({ embeds: [embed] });
  }

  // ----- Rock-Paper-Scissors -----
  else if (cmd === `${PREFIX}rps`) {
    const opponent = msg.mentions.users.first();
    if (!opponent || opponent.bot) return msg.reply('Tag a real user: `-rps @user`');

    const game = {
      hostId: msg.author.id,
      oppId: opponent.id,
      hostPick: null,
      oppPick: null,
      messageId: null
    };

    const embed = new EmbedBuilder()
      .setColor(0x1abc9c)
      .setTitle('🪨📄✂️ lolersCasinoBot RPS Game')
      .setDescription(`${msg.author} started a fair RPS game with ${opponent}.`)
      .addFields({ name: 'Status', value: `It's **${msg.member.displayName}'s** turn!` })
      .setThumbnail('https://i.imgur.com/8n3iC9F.png');

    const sent = await msg.channel.send({ content: `${msg.author}`, embeds: [embed], components: [rpsButtons()] });
    game.messageId = sent.id;
    state.rpsGames.set(sent.id, game);
  }

  // ----- Declare Winner (Owner Only) -----
  else if (cmd === '!declare' && args[0]?.toLowerCase() === 'winner') {
    if (msg.author.id !== OWNER_ID) return msg.reply('Only the owner can declare a winner.');
    const winnerId = args[1];
    if (!winnerId) return msg.reply('Usage: `!declare winner <user_id>`');

    const winner = await msg.guild.members.fetch(winnerId).catch(() => null);
    if (!winner) return msg.reply('Invalid user ID.');

    const embed = new EmbedBuilder()
      .setColor(0xf1c40f)
      .setTitle('🏆 GAME WINNER 🏆')
      .setDescription(`🎉 Congratulations <@${winner.id}>! You are the **winner**! 🎉`)
      .addFields({ name: 'Declared by', value: `<@${msg.author.id}>`, inline: true })
      .setFooter({ text: 'lolersCasinoBot celebrates your victory!' });

    const celebration = '✨🎊🎉🥳💥';
    await msg.channel.send(`${celebration}\n<@${winner.id}> wins!\n${celebration}`);
    await msg.channel.send({ embeds: [embed] });
  }
});

// ---------------------- RPS BUTTON INTERACTION ----------------------
client.on('interactionCreate', async (i) => {
  if (!i.isButton()) return;
  const { customId, message, user } = i;
  if (!customId.startsWith('rps_')) return;

  const game = state.rpsGames.get(message.id);
  if (!game) return i.reply({ content: 'This game expired.', ephemeral: true });

  const pick = customId.split('_')[1];

  if (!game.hostPick && user.id !== game.hostId) return i.reply({ content: 'Host goes first.', ephemeral: true });
  if (game.hostPick && !game.oppPick && user.id !== game.oppId) return i.reply({ content: 'Wait for opponent.', ephemeral: true });

  if (!game.hostPick && user.id === game.hostId) {
    game.hostPick = pick;
    await i.deferUpdate();
    const emb = EmbedBuilder.from(message.embeds[0]);
    emb.spliceFields(0, 1, { name: 'Status', value: `Host picked. Now it's <@${game.oppId}>'s turn!` });
    await i.message.edit({ embeds: [emb] });
    return;
  }

  if (game.hostPick && !game.oppPick && user.id === game.oppId) {
    game.oppPick = pick;
    await i.deferUpdate();

    const a = game.hostPick;
    const b = game.oppPick;
    const res = rpsResult(a, b);

    const resultText =
      res === 'draw'
        ? `It's a **draw**! (${a} vs ${b})`
        : res === 'a'
          ? `<@${game.hostId}> **wins**! (${a} beats ${b})`
          : `<@${game.oppId}> **wins**! (${b} beats ${a})`;

    const final = EmbedBuilder.from(message.embeds[0])
      .setFields(
        { name: 'Host pick', value: `**${a}**`, inline: true },
        { name: 'Opponent pick', value: `**${b}**`, inline: true },
        { name: 'Result', value: resultText }
      );

    await i.message.edit({ embeds: [final], components: [rpsButtons(true)] });
    state.rpsGames.delete(message.id);
    return;
  }
});

// ---------------------- LOGIN ----------------------
client.login(DISCORD_TOKEN);

// Optional error handling to prevent crashes
process.on('unhandledRejection', console.error);
process.on('uncaughtException', console.error);