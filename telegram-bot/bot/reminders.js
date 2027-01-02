// Хендлери нагадувань та перевірка нагадувань за пробігом
const moment = require('moment');
const { escapeHtml: esc } = require('../src/utils/html');

const REMINDER_TYPE_LABELS = {
  maintenance: '🔧 ТО',
  inspection: '🔍 Техогляд',
  insurance: '🛡 Страховка',
  custom: '📌 Інше'
};

function createReminderHandlers(deps) {
  const {
    bot,
    userManager,
    api: AutoServiceAPI,
    getMainKeyboard,
    pendingReminder,
    userStates,
    requireClientCredentials,
    logger,
  } = deps;

  async function handleReminders(chatId) {
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    try {
      const reminders = await AutoServiceAPI.getReminders(credentials.token);
      const active = (reminders || []).filter((r) => !r.is_completed);
      const done = (reminders || []).filter((r) => r.is_completed);

      let message = '🔔 <b>Ваші нагадування</b>\n\n';
      const inlineKeyboard = [];

      if (active.length === 0 && done.length === 0) {
        message += 'Нагадувань немає. Створіть перше!';
      } else {
        if (active.length > 0) {
          message += '<b>Активні:</b>\n';
          active.slice(0, 10).forEach((r, i) => {
            const due = r.due_date ? moment(r.due_date).format('DD.MM.YYYY') : (r.due_mileage ? `${r.due_mileage} км` : '—');
            const typeLabel = REMINDER_TYPE_LABELS[r.reminder_type] || '📌';
            message += `${i + 1}. ${typeLabel} ${esc(r.title)}\n   📅 ${due}\n`;
            inlineKeyboard.push([
              { text: `✅ Виконано: ${String(r.title).slice(0, 20)}`, callback_data: `rem_done_${r.id}` },
              { text: '🗑 Видалити', callback_data: `rem_del_${r.id}` }
            ]);
          });
        }
        if (done.length > 0) {
          message += `\n<b>Виконані:</b> ${done.length}`;
        }
      }
      inlineKeyboard.push([{ text: '➕ Нове нагадування', callback_data: 'rem_new' }]);
      inlineKeyboard.push([{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]);

      await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
    } catch (error) {
      logger.error('Error loading reminders:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося завантажити нагадування.', await getMainKeyboard(chatId));
    }
  }

  async function startReminderCreation(chatId) {
    pendingReminder.set(chatId, {});
    userStates.set(chatId, 'reminder_title');
    await bot.sendMessage(chatId, '➕ <b>Нове нагадування</b>\n\nВведіть назву нагадування:\n\n<i>Приклад: Заміна мастила</i>', {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
    });
  }

  async function handleReminderTitle(chatId, text) {
    const pending = pendingReminder.get(chatId) || {};
    pending.title = String(text || '').trim();
    pendingReminder.set(chatId, pending);
    userStates.set(chatId, 'reminder_type');
    await bot.sendMessage(chatId, 'Оберіть тип нагадування:', {
      reply_markup: {
        inline_keyboard: [
          [
            { text: '🔧 ТО', callback_data: 'rem_type_maintenance' },
            { text: '🔍 Техогляд', callback_data: 'rem_type_inspection' }
          ],
          [
            { text: '🛡 Страховка', callback_data: 'rem_type_insurance' },
            { text: '📌 Інше', callback_data: 'rem_type_custom' }
          ],
          [{ text: '❌ Скасувати', callback_data: 'back_to_main' }]
        ]
      }
    });
  }

  async function handleReminderType(chatId, type) {
    const pending = pendingReminder.get(chatId) || {};
    pending.reminder_type = type;
    pendingReminder.set(chatId, pending);
    userStates.set(chatId, 'reminder_date');
    await bot.sendMessage(chatId,
      'Введіть дату нагадування у форматі <b>ДД.ММ.РРРР</b> або пробіг у км (число):\n\n<i>Приклад: 15.01.2026 або 150000</i>\n\nАбо надішліть «-», щоб пропустити.',
      {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
      });
  }

  async function handleReminderDate(chatId, text) {
    const pending = pendingReminder.get(chatId) || {};
    const value = String(text || '').trim();
    if (value !== '-') {
      const dateMatch = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
      const mileageMatch = value.match(/^\d+$/);
      if (dateMatch) {
        const d = new Date(`${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}T00:00:00.000Z`);
        if (isNaN(d.getTime())) {
          await bot.sendMessage(chatId, '❌ Невірний формат. Введіть дату ДД.ММ.РРРР, пробіг у км або «-»:');
          return;
        }
        pending.due_date = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}T00:00:00.000Z`;
      } else if (mileageMatch) {
        pending.due_mileage = parseInt(value, 10);
      } else {
        await bot.sendMessage(chatId, '❌ Невірний формат. Введіть дату ДД.ММ.РРРР, пробіг у км або «-»:');
        return;
      }
    }

    // Вибір автомобіля (необов'язково)
    userStates.set(chatId, 'reminder_vehicle');
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
    const inlineKeyboard = [[{ text: '🚗 Без прив\'язки до авто', callback_data: 'rem_veh_none' }]];
    (vehicles || []).forEach((v) => {
      inlineKeyboard.push([{ text: `${v.make || ''} ${v.model || ''}`.trim() || 'Авто', callback_data: `rem_veh_${v.vin}` }]);
    });
    inlineKeyboard.push([{ text: '❌ Скасувати', callback_data: 'back_to_main' }]);
    await bot.sendMessage(chatId, 'До якого автомобіля прив\'язати нагадування?', { reply_markup: { inline_keyboard: inlineKeyboard } });
  }

  async function finishReminderCreation(chatId, vin) {
    const pending = pendingReminder.get(chatId) || {};
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    try {
      const data = {
        title: pending.title,
        reminder_type: pending.reminder_type || 'custom',
        vehicle_vin: vin || null
      };
      if (pending.due_date) data.due_date = pending.due_date;
      if (pending.due_mileage) data.due_mileage = pending.due_mileage;
      if (pending.description) data.description = pending.description;
      await AutoServiceAPI.createReminder(data, credentials.token);
      await bot.sendMessage(chatId, `✅ Нагадування «${esc(pending.title)}» створено!`, await getMainKeyboard(chatId));
    } catch (error) {
      logger.error('Error creating reminder:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося створити нагадування.', await getMainKeyboard(chatId));
    } finally {
      pendingReminder.delete(chatId);
      userStates.delete(chatId);
    }
  }

  // --- Перевірка нагадувань за пробігом після оновлення ---
  async function checkMileageReminders(chatId, vin, mileage, credentials) {
    try {
      const reminders = await AutoServiceAPI.getReminders(credentials.token);
      const due = (reminders || []).filter((r) =>
        !r.is_completed &&
        r.vehicle_vin === vin &&
        r.due_mileage != null &&
        mileage >= Number(r.due_mileage)
      );
      if (due.length > 0) {
        const list = due.map((r) => `• ${esc(r.title)} (поріг ${Number(r.due_mileage).toLocaleString('uk-UA')} км)`).join('\n');
        await bot.sendMessage(chatId,
          `🔔 <b>Увага! За пробігом настав час нагадувань:</b>\n\n${list}\n\nПерегляньте в «🔔 Нагадування».`,
          { parse_mode: 'HTML' });
      }
    } catch (e) {
      logger.warn('Mileage reminders check failed:', e?.message);
    }
  }

  return {
    REMINDER_TYPE_LABELS,
    handleReminders,
    startReminderCreation,
    handleReminderTitle,
    handleReminderType,
    handleReminderDate,
    finishReminderCreation,
    checkMileageReminders
  };
}

module.exports = { createReminderHandlers };
