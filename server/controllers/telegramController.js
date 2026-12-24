const { getDb } = require('../db/d1');
const logger = require('../utils/logger.js');
const telegramService = require('../services/telegramService');
const serviceController = require('./serviceController');
const serviceStationController = require('./serviceStationController');
const appointmentController = require('./appointmentController');

/**
 * Контролер для обробки запитів від Telegram-бота
 */

// Отримати всі послуги
exports.getAllServices = async (req, res) => {
  try {
    logger.info('Telegram bot: запит на отримання всіх послуг');
    return serviceController.getAllServices(req, res);
  } catch (err) {
    logger.error('Telegram bot: помилка отримання послуг:', err);
    res.status(500).json({ success: false, error: 'Помилка сервера', details: err.message });
  }
};

// Отримати всі станції обслуговування
exports.getAllStations = async (req, res) => {
  try {
    logger.info('Telegram bot: запит на отримання всіх станцій');
    return serviceStationController.getAllStations(req, res);
  } catch (err) {
    logger.error('Telegram bot: помилка отримання станцій:', err);
    res.status(500).json({ success: false, error: 'Помилка сервера', details: err.message });
  }
};

// Створити новий запис на обслуговування
exports.createAppointment = async (req, res) => {
  try {
    logger.info('Telegram bot: запит на створення запису на обслуговування');

    // Перевіряємо наявність необхідних даних
    const { service_id, mechanic_id, scheduled_time, user_id } = req.body;

    if (!service_id || !mechanic_id || !scheduled_time || !user_id) {
      return res.status(400).json({
        success: false,
        error: "Відсутні обов'язкові поля",
        details: 'Необхідно вказати service_id, mechanic_id, scheduled_time та user_id',
      });
    }

    // Перевіряємо існування користувача
    const db = await getDb();
    const user = await db.prepare('SELECT id FROM users WHERE id = ?').get(user_id);

    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'Користувача не знайдено',
        details: 'Користувач з вказаним ID не існує',
      });
    }

    // Модифікуємо запит для використання ID користувача з тіла запиту
    req.user = { id: user_id };

    return appointmentController.createAppointment(req, res);
  } catch (err) {
    logger.error('Telegram bot: помилка створення запису:', err);
    res.status(500).json({ success: false, error: 'Помилка сервера', details: err.message });
  }
};

// Прив'язати Telegram-чат до поточного користувача
exports.linkTelegram = async (req, res) => {
  try {
    const chatId = req.body?.chat_id;
    if (chatId === undefined || chatId === null || String(chatId).trim() === '') {
      return res.status(400).json({ success: false, error: 'chat_id обов\'язковий' });
    }

    const role = String(req.user?.role || '').toLowerCase();
    if (role && role !== 'client') {
      return res.status(403).json({ success: false, error: 'Telegram-бот доступний лише клієнтам' });
    }

    await telegramService.linkChat(req.user.id, String(chatId).trim());
    res.json({ success: true, linked: true });
  } catch (err) {
    logger.error('Telegram bot: помилка прив\'язки чату:', err);
    res.status(500).json({ success: false, error: 'Помилка сервера' });
  }
};

// Відв'язати Telegram-чат поточного користувача
exports.unlinkTelegram = async (req, res) => {
  try {
    await telegramService.unlinkChat(req.user.id);
    res.json({ success: true, linked: false });
  } catch (err) {
    logger.error('Telegram bot: помилка відв\'язки чату:', err);
    res.status(500).json({ success: false, error: 'Помилка сервера' });
  }
};

// Отримати записи користувача
exports.getUserAppointments = async (req, res) => {
  try {
    logger.info('Telegram bot: запит на отримання записів користувача');

    const { userId } = req.params;

    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'Відсутній ID користувача',
        details: 'Необхідно вказати ID користувача',
      });
    }

    // Модифікуємо запит для використання ID користувача з параметрів
    req.user = { id: userId };

    return appointmentController.getUserAppointments(req, res);
  } catch (err) {
    logger.error('Telegram bot: помилка отримання записів користувача:', err);
    res.status(500).json({ success: false, error: 'Помилка сервера', details: err.message });
  }
};
