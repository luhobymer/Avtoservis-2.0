/**
 * Щомісячні запити актуального пробігу через Telegram.
 * Раз на місяць (1-го числа о 10:00) надсилає клієнтам, які прив'язали
 * Telegram-бота, повідомлення з inline-кнопками вибору автомобіля.
 */

const cron = require('node-cron');
const { getDb } = require('../db/d1');
const logger = require('../middleware/logger.js');
const telegramService = require('./telegramService.js');

const escapeHtml = telegramService.escapeHtml;

/**
 * Отримати список авто клієнтів з прив'язаним Telegram
 */
const getLinkedVehicles = async () => {
  const db = await getDb();
  const rows = await db
    .prepare(
      `SELECT v.id, v.vin, v.make, v.model, v.year, v.license_plate, v.mileage,
              u.id AS user_id, u.telegram_chat_id
       FROM vehicles v
       JOIN users u ON u.id = v.user_id
       WHERE u.telegram_chat_id IS NOT NULL
         AND u.telegram_chat_id != ''
         AND (u.role IS NULL OR u.role = 'client')`
    )
    .all();
  return rows || [];
};

const buildMileageKeyboard = (vehicles) => ({
  inline_keyboard: vehicles.map((v) => [
    {
      text: `🚗 ${[v.make, v.model].filter(Boolean).join(' ') || 'Авто'}${v.mileage ? ` — ${Number(v.mileage).toLocaleString('uk-UA')} км` : ''}`,
      callback_data: `mileage_${v.vin}`,
    },
  ]),
});

/**
 * Надіслати запити пробігу всім прив'язаним клієнтам
 */
const checkAndSendMileageRequests = async () => {
  const report = { users: 0, sent: 0, skipped: 0, errors: 0 };

  try {
    if (!telegramService.isConfigured()) {
      logger.warn('[MileageRequest] TELEGRAM_BOT_TOKEN не задано, запити пробігу пропущено');
      return report;
    }

    const vehicles = await getLinkedVehicles();
    if (!vehicles.length) {
      logger.info('[MileageRequest] Немає прив\'язаних клієнтів з авто');
      return report;
    }

    // Групуємо авто за користувачем
    const byUser = new Map();
    for (const v of vehicles) {
      if (!byUser.has(v.user_id)) byUser.set(v.user_id, []);
      byUser.get(v.user_id).push(v);
    }

    report.users = byUser.size;

    for (const [userId, userVehicles] of byUser) {
      try {
        const chatId = userVehicles[0].telegram_chat_id;
        const vehicleList = userVehicles
          .map((v) => {
            const name = [v.make, v.model].filter(Boolean).join(' ') || 'Авто';
            const lp = v.license_plate ? ` (${v.license_plate})` : '';
            const mileage = v.mileage ? ` — ${Number(v.mileage).toLocaleString('uk-UA')} км` : '';
            return `• ${escapeHtml(name)}${escapeHtml(lp)}${escapeHtml(mileage)}`;
          })
          .join('\n');

        const text =
          '<b>📊 Час оновити пробіг!</b>\n\n' +
          `Ваші автомобілі:\n${vehicleList}\n\n` +
          'Оберіть авто та надішліть поточний пробіг у км.';

        const result = await telegramService.sendMessage(chatId, text, {
          reply_markup: buildMileageKeyboard(userVehicles),
        });

        if (result.ok) report.sent += 1;
        else {
          report.skipped += 1;
          logger.warn('[MileageRequest] Повідомлення не доставлено', { userId, reason: result.reason || result.description });
        }
      } catch (error) {
        report.errors += 1;
        logger.error('[MileageRequest] Помилка відправки користувачу', { userId, error: error?.message });
      }
    }

    logger.info('[MileageRequest] Запит пробігу завершено', report);
    return report;
  } catch (error) {
    logger.error('[MileageRequest] Критична помилка:', error);
    report.errors += 1;
    return report;
  }
};

let scheduledTask = null;

const startMileageRequestScheduler = () => {
  if (scheduledTask) return;
  // 1-го числа кожного місяця о 10:00
  scheduledTask = cron.schedule('0 10 1 * *', () => {
    logger.info('[MileageRequest] Запуск щомісячного запиту пробігу...');
    checkAndSendMileageRequests();
  });
  logger.info('[MileageRequest] Планувальник запитів пробігу запущено (1-го числа о 10:00)');
};

const stopMileageRequestScheduler = () => {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
  logger.info('[MileageRequest] Планувальник зупинено');
};

module.exports = {
  startMileageRequestScheduler,
  stopMileageRequestScheduler,
  checkAndSendMileageRequests,
};
