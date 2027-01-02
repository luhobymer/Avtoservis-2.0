const express = require('express');
const router = express.Router();
const apiKeyMiddleware = require('../middleware/apiKey');
const auth = require('../middleware/auth');
const { check, validationResult } = require('express-validator');
const telegramController = require('../controllers/telegramController');
const authController = require('../controllers/authController');
const userController = require('../controllers/users');
const vehicleController = require('../controllers/vehicleController');
const serviceRecordRoutes = require('./serviceRecords');
const reminderRoutes = require('./reminders');
const notificationRoutes = require('./notifications');
const maintenanceRoutes = require('./maintenance');
const { checkAndSendMileageRequests } = require('../services/mileageRequestScheduler');

/**
 * Маршрути для Telegram-бота
 * Всі маршрути захищені middleware для перевірки API ключа
 */

// Застосовуємо middleware для перевірки API ключа до всіх маршрутів
router.use(apiKeyMiddleware);

router.post('/users/login', authController.login);
// Вхід за номером телефону без пароля (Telegram верифікує контакт).
// Доступний лише з apiKey — використовується ботом замість /auth/login.
router.post('/users/telegram-login', authController.telegramLogin);
router.post('/users/update', auth, userController.updateUserProfile);
router.get('/me', auth, (req, res) => {
  res.json({
    id: req.user.id,
    email: req.user.email,
    phone: req.user.phone,
    role: req.user.role,
  });
});

// Маршрути для роботи з автомобілями
router.get(
  '/vehicles/:userId',
  auth,
  async (req, res, next) => {
    const requestedId = req.params.userId;
    if (requestedId !== req.user.id && req.user.role !== 'master') {
      return res.status(403).json({ message: 'Access denied' });
    }
    next();
  },
  vehicleController.getUserVehicles
);
// Додавання авто для Telegram (перевіряє обов'язковість user_id)
router.post(
  '/vehicles',
  auth,
  (req, res, next) => {
    if (!req.body.user_id) {
      return res.status(400).json({ message: "user_id обов'язковий для Telegram API" });
    }
    if (req.body.user_id !== req.user.id && req.user.role !== 'master') {
      return res.status(403).json({ message: 'Access denied' });
    }
    next();
  },
  vehicleController.addVehicle
);

// Маршрути для роботи з послугами
router.get('/services', telegramController.getAllServices);

// Категорії послуг для багатокрокового флоу сервісної книги в боті
router.get('/service-categories', async (req, res) => {
  try {
    const { getDb } = require('../db/d1');
    const db = await getDb();
    const rows = await db
      .prepare('SELECT id, name FROM service_categories ORDER BY name')
      .all();
    return res.json(Array.isArray(rows) ? rows : []);
  } catch (err) {
    return res.status(500).json({ message: 'Помилка сервера' });
  }
});

// Маршрути для роботи зі станціями обслуговування
router.get('/stations', telegramController.getAllStations);

// Відновлення сесії за chat_id після рестарту бота (users.json на ephemeral FS)
router.post('/session', telegramController.getSessionByChat);
// Прив'язка Telegram-чату до акаунта користувача
router.post('/link', auth, telegramController.linkTelegram);
router.delete('/link', auth, telegramController.unlinkTelegram);

// Оновлення даних авто (у т.ч. пробіг) для Telegram-бота
router.put(
  '/vehicles/:vin',
  auth,
  [
    check('mileage', 'Пробіг має бути числом').optional().isNumeric(),
    check('make', 'Марка').optional(),
    check('model', 'Модель').optional(),
    check('year', 'Рік має бути числом').optional().isNumeric(),
    check('color', 'Колір').optional(),
    check('licensePlate', 'Номерний знак').optional(),
    check('license_plate', 'Номерний знак').optional(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    await vehicleController.updateVehicle(req, res);
  }
);

// Ручний запуск щомісячних запитів пробігу (для тестування/адмінки)
router.post('/mileage-requests/run', async (req, res) => {
  try {
    const report = await checkAndSendMileageRequests();
    res.json({ success: true, report });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Помилка сервера' });
  }
});

// Клієнтські ресурси, перевикористовуємо існуючі роути (всі з auth, scope = req.user)
router.use('/service-records', serviceRecordRoutes);
router.use('/reminders', reminderRoutes);
router.use('/notifications', notificationRoutes);
router.use('/maintenance', maintenanceRoutes);

// Маршрути для роботи з записами на обслуговування
router.post('/appointments', auth, telegramController.createAppointment);
router.get(
  '/appointments/:userId',
  auth,
  async (req, res, next) => {
    const requestedId = req.params.userId;
    if (requestedId !== req.user.id && req.user.role !== 'master') {
      return res.status(403).json({ message: 'Access denied' });
    }
    next();
  },
  telegramController.getUserAppointments
);

module.exports = router;
