const winston = require('winston');
require('dotenv').config();

// Налаштування логування
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'telegram-bot' },
  transports: [
    new winston.transports.File({ filename: 'logs/error.log', level: 'error' }),
    new winston.transports.File({ filename: 'logs/combined.log' }),
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});

// Конфігурація
const BOT_MODE = process.env.BOT_MODE || 'polling';
const config = {
  telegramToken: process.env.TELEGRAM_BOT_TOKEN,
  // За замовчуванням використовуємо порт 5001 для локального сервера
  serverUrl: process.env.SERVER_API_URL || 'http://localhost:5001',
  port: process.env.PORT || 3001,
  registryUrl:
    process.env.VEHICLE_REGISTRY_URL ||
    process.env.REGISTRY_API_URL ||
    process.env.SERVER_API_URL ||
    'http://localhost:5001'
};

// Перевірка конфігурації
if (!config.telegramToken) {
  logger.error('TELEGRAM_BOT_TOKEN не вказано в .env файлі');
  process.exit(1);
}

// Якщо режим не polling — не запускаємо polling, але залишаємо ініціалізацію бота для webhook
if (BOT_MODE !== 'polling') {
  console.warn(`BOT_MODE='${BOT_MODE}' — polling вимкнено. Використовуйте webhook.js для режиму webhook.`);
}

module.exports = { logger, BOT_MODE, config };
