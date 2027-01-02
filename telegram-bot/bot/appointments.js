// Хендлери деталей та скасування записів на обслуговування
const moment = require('moment');
const { escapeHtml: esc } = require('../src/utils/html');

function createAppointmentHandlers(deps) {
  const {
    bot,
    api: AutoServiceAPI,
    getMainKeyboard,
    requireClientCredentials,
    logger,
  } = deps;

  async function showAppointmentDetails(chatId, id) {
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    try {
      const a = await AutoServiceAPI.getAppointment(id, credentials.token);
      if (!a) {
        await bot.sendMessage(chatId, '❌ Запис не знайдено.', await getMainKeyboard(chatId));
        return;
      }
      const date = moment(a.appointment_date || a.scheduled_time).format('DD.MM.YYYY HH:mm');
      const vehicle = a.vehicle || {};
      const service = a.service || {};
      const station = a.service_station || {};
      let message = '📅 <b>Деталі запису</b>\n\n';
      message += `<b>Дата/час:</b> ${date}\n`;
      message += `<b>Авто:</b> ${esc(vehicle.make || '')} ${esc(vehicle.model || '')} ${esc(vehicle.year || '')}\n`;
      if (vehicle.license_plate || vehicle.licensePlate) message += `<b>Номер:</b> ${esc(vehicle.license_plate || vehicle.licensePlate)}\n`;
      message += `<b>Послуга:</b> ${esc(service.name || a.service_type || '—')}\n`;
      if (station.name) message += `<b>СТО:</b> ${esc(station.name)}\n`;
      if (a.status) message += `<b>Статус:</b> ${esc(a.status)}\n`;
      if (a.notes) message += `<b>Примітки:</b> ${esc(a.notes)}\n`;

      const inlineKeyboard = [[{ text: '🔙 До записів', callback_data: 'apt_list' }]];
      if (['pending', 'confirmed', 'new'].includes(String(a.status || 'pending'))) {
        inlineKeyboard.push([{ text: '❌ Скасувати запис', callback_data: `apt_cancel_${a.id}` }]);
      }
      await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
    } catch (error) {
      logger.error('Error loading appointment:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося завантажити запис.', await getMainKeyboard(chatId));
    }
  }

  async function cancelAppointment(chatId, id) {
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    try {
      await AutoServiceAPI.updateAppointmentStatus(id, 'cancelled', credentials.token);
      await bot.sendMessage(chatId, '✅ Запис скасовано.', await getMainKeyboard(chatId));
    } catch (error) {
      logger.error('Error cancelling appointment:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося скасувати запис. Можливо, він вже обробляється.', await getMainKeyboard(chatId));
    }
  }

  return { showAppointmentDetails, cancelAppointment };
}

module.exports = { createAppointmentHandlers };
