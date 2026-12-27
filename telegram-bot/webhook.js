const express = require('express');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();
const { bot } = require('./bot');

const app = express();
const PORT = process.env.PORT || 3001;
const BOT_MODE = (process.env.BOT_MODE || 'polling').toLowerCase();
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || 'change-me-secret';

// Middleware для обробки JSON
app.use(express.json());
// Безпека: заголовки
app.use(helmet());
// Безпека: ліміт запитів
const limiter = rateLimit({ windowMs: 60 * 1000, max: 60 });
app.use(limiter);

// Якщо режим не webhook — попереджаємо в логах, але все одно ініціалізуємо сервер (для health/status)
if (BOT_MODE !== 'webhook') {
  console.warn(`BOT_MODE='${BOT_MODE}' — сервер вебхука запущено лише для health/status. Обробка оновлень Telegram вимкнена.`);
}

// Налаштування бота з вебхуком (тільки в режимі webhook)
const WEBHOOK_URL = process.env.WEBHOOK_URL || `https://your-domain.com/telegram`;
const webhookPath = `/webhook/${WEBHOOK_SECRET}`;
if (BOT_MODE === 'webhook') {
  if (!WEBHOOK_URL || !/^https:\/\//i.test(WEBHOOK_URL)) {
    console.error('❌ WEBHOOK_URL має бути публічним HTTPS-URL. Напр.: https://bot.example.com/telegram');
    process.exit(1);
  }
  if (!WEBHOOK_SECRET || WEBHOOK_SECRET === 'change-me-secret') {
    console.error('❌ WEBHOOK_SECRET має бути нестандартним та складним. Задайте змінну середовища.');
    process.exit(1);
  }
  if (!bot) {
    console.error('❌ Bot не ініціалізовано. Перевірте TELEGRAM_BOT_TOKEN і конфігурацію.');
    process.exit(1);
  }
  bot.setWebHook(`${WEBHOOK_URL}${webhookPath}`, {
    drop_pending_updates: true,
    secret_token: WEBHOOK_SECRET
  });
}

// Ендпоінт для вебхуку
app.post(webhookPath, (req, res) => {
  // Якщо режим не webhook — ігноруємо оновлення
  if (BOT_MODE !== 'webhook' || !bot) {
    return res.sendStatus(404);
  }
  // Перевірка секрету Telegram (якщо задано)
  const secretHeader = process.env.WEBHOOK_SECRET_HEADER || WEBHOOK_SECRET;
  const tokenHeader = req.headers['x-telegram-bot-api-secret-token'];
  if (secretHeader && secretHeader !== 'change-me-secret' && tokenHeader !== secretHeader) {
    return res.sendStatus(403);
  }
  try {
    bot.processUpdate(req.body);
  } catch (e) {
    console.error('processUpdate failed:', e);
  }
  res.sendStatus(200);
});

// Health check ендпоінт
const startedAt = Date.now();
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptimeSec: Math.floor((Date.now() - startedAt) / 1000)
  });
});

// Статус бота
app.get('/status', async (req, res) => {
  try {
    const botInfo = bot ? await bot.getMe() : null;
    res.json({
      status: 'running',
      bot: botInfo || { note: 'bot not initialized in non-webhook mode' },
      webhook: {
        url: WEBHOOK_URL,
        path: webhookPath,
        enabled: BOT_MODE === 'webhook'
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('Отримано SIGINT, зупинка бота...');
  bot.stopPolling();
  process.exit(0);
});

// Фатальні помилки не повинні вбивати процес мовчки — логуємо
process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('UNHANDLED REJECTION:', reason);
});

// Запуск сервера
app.listen(PORT, () => {
  console.log(`🚀 Webhook server running on port ${PORT}`);
  console.log(`🔗 Health: http://localhost:${PORT}/health`);
  console.log(`🔎 Status: http://localhost:${PORT}/status`);
  if (BOT_MODE === 'webhook') {
    console.log(`🔗 Webhook URL: ${WEBHOOK_URL}${webhookPath}`);
  } else {
    console.log(`ℹ️ BOT_MODE='${BOT_MODE}'. Вебхук-ендпоінт вимкнено (тільки health/status).`);
  }
});

module.exports = { app, bot };
