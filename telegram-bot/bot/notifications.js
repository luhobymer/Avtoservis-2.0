// Хендлери сповіщень
const moment = require('moment');
const { escapeHtml: esc } = require('../src/utils/html');

function createNotificationHandlers(deps) {
  const {
    bot,
    api: AutoServiceAPI,
    getMainKeyboard,
    requireClientCredentials,
    logger,
  } = deps;

  async function handleNotifications(chatId) {
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    try {
      const notifications = await AutoServiceAPI.getNotifications(credentials.token);
      const list = Array.isArray(notifications) ? notifications : (notifications?.data || []);
      const unread = list.filter((n) => !n.is_read);

      let message = '📬 <b>Сповіщення</b>\n\n';
      if (list.length === 0) {
        message += 'Сповіщень немає.';
      } else {
        list.slice(0, 10).forEach((n, i) => {
          const date = n.created_at ? moment(n.created_at).format('DD.MM.YYYY HH:mm') : '';
          message += `${n.is_read ? '✓' : '•'} ${esc(n.title || 'Сповіщення')}\n   ${esc(n.message || '')} ${date}\n`;
        });
        if (list.length > 10) message += `\n<i>... та ще ${list.length - 10}</i>`;
      }
      const inlineKeyboard = [];
      if (unread.length > 0) {
        inlineKeyboard.push([{ text: `✅ Прочитати всі (${unread.length})`, callback_data: 'notif_read_all' }]);
      }
      inlineKeyboard.push([{ text: '🔄 Оновити', callback_data: 'notif_refresh' }]);
      inlineKeyboard.push([{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]);

      await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
    } catch (error) {
      logger.error('Error loading notifications:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося завантажити сповіщення.', await getMainKeyboard(chatId));
    }
  }

  return { handleNotifications };
}

module.exports = { createNotificationHandlers };
