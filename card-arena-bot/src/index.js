'use strict';
const { createBot } = require('./bot');

const token = process.env.BOT_TOKEN;
if (!token) {
  console.error('BOT_TOKEN is missing. Copy .env.example to .env and paste your token from @BotFather.');
  process.exit(1);
}

const bot = createBot({ token, dataFile: process.env.DATA_FILE || './data/state.json' });

bot.api.setMyCommands([
  { command: 'create', description: 'Create a new room' },
  { command: 'join', description: 'Join a room: /join CODE' },
  { command: 'status', description: 'Resend my current round' },
  { command: 'leave', description: 'Leave the room' },
  { command: 'rules', description: 'How to play' },
]).catch(() => {});

process.once('SIGINT', () => bot.stop());
process.once('SIGTERM', () => bot.stop());
bot.start({ onStart: (me) => console.log(`Ultimate Card Arena is running as @${me.username}`) });
