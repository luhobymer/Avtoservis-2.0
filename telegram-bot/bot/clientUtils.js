// Спільні допоміжні функції для клієнтських хендлерів
function createClientUtils(deps) {
  const {
    bot,
    userManager,
    api: AutoServiceAPI,
    getMainKeyboard,
    keyboards,
  } = deps;

  async function requireClientCredentials(chatId) {
    const isLinked = await userManager.isUserLinked(chatId);
    if (!isLinked) {
      await bot.sendMessage(chatId, '⚠️ Будь ласка, увійдіть в систему спочатку.', keyboards.auth);
      return null;
    }
    try {
      return await userManager.getServerCredentials(chatId);
    } catch (e) {
      await bot.sendMessage(chatId, '❌ Помилка авторизації. Увійдіть знову.', keyboards.auth);
      return null;
    }
  }

  async function sendVehiclePicker(chatId, callbackPrefix, title) {
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
    if (!vehicles || vehicles.length === 0) {
      await bot.sendMessage(chatId, '🚗 У вас ще немає автомобілів. Додайте авто через «➕ Додати авто».', await getMainKeyboard(chatId));
      return;
    }
    const inlineKeyboard = vehicles.map((v) => [{
      text: `${v.make || ''} ${v.model || ''} (${v.year || ''})`.trim() || 'Авто',
      callback_data: `${callbackPrefix}${v.vin}`
    }]);
    inlineKeyboard.push([{ text: '⬅️ Назад', callback_data: 'back_to_main' }]);
    await bot.sendMessage(chatId, title, { reply_markup: { inline_keyboard: inlineKeyboard } });
  }

  return { requireClientCredentials, sendVehiclePicker };
}

module.exports = { createClientUtils };
