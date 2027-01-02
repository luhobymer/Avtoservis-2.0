// Хендлери оновлення пробігу автомобіля
const { escapeHtml: esc } = require('../src/utils/html');

function createMileageHandlers(deps) {
  const {
    bot,
    api: AutoServiceAPI,
    getMainKeyboard,
    pendingMileageVin,
    pendingMileageValue,
    userStates,
    requireClientCredentials,
    checkMileageReminders,
    logger,
  } = deps;

  async function handleUpdateMileage(chatId, vin) {
    pendingMileageVin.set(chatId, vin);
    userStates.set(chatId, 'update_mileage');
    await bot.sendMessage(chatId,
      '🛣️ Введіть поточний пробіг автомобіля в км (ціле число):\n\n<i>Приклад: 125000</i>',
      {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
      });
  }

  async function handleMileageInput(chatId, text) {
    const trimmed = String(text || '').trim().replace(/\s/g, '');
    if (!/^\d+$/.test(trimmed)) {
      await bot.sendMessage(chatId, '❌ Потрібне ціле число кілометрів. Спробуйте ще раз:');
      return;
    }
    const mileage = parseInt(trimmed, 10);
    const vin = pendingMileageVin.get(chatId);
    userStates.delete(chatId);
    pendingMileageVin.delete(chatId);
    if (!vin) {
      await bot.sendMessage(chatId, '❌ Сесія оновлення пробігу втрачена. Спробуйте ще раз.', await getMainKeyboard(chatId));
      return;
    }

    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;

    try {
      const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
      const vehicle = vehicles.find((v) => v.vin === vin);
      const current = vehicle?.mileage ? Number(vehicle.mileage) : 0;
      if (mileage < current) {
        // Підтвердження зменшення пробігу
        pendingMileageVin.set(chatId, vin);
        pendingMileageValue.set(chatId, mileage);
        userStates.set(chatId, 'update_mileage_confirm');
        await bot.sendMessage(chatId,
          `⚠️ Новий пробіг (${mileage.toLocaleString('uk-UA')} км) менший за поточний (${current.toLocaleString('uk-UA')} км).\n\nПідтвердити оновлення?`,
          {
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '✅ Так, оновити', callback_data: `mileage_confirm_${vin}` },
                  { text: '❌ Ні', callback_data: 'back_to_main' }
                ]
              ]
            }
          });
        return;
      }
      await AutoServiceAPI.updateVehicle(vin, { mileage }, credentials.token);
      await bot.sendMessage(chatId,
        `✅ Пробіг оновлено: <b>${mileage.toLocaleString('uk-UA')} км</b>\n🚗 ${vehicle ? `${esc(vehicle.make || '')} ${esc(vehicle.model || '')}`.trim() : ''}`,
        { parse_mode: 'HTML', ...(await getMainKeyboard(chatId)) });
      await checkMileageReminders(chatId, vin, mileage, credentials);
    } catch (error) {
      logger.error('Error updating mileage:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося оновити пробіг. Спробуйте пізніше.', await getMainKeyboard(chatId));
    }
  }

  async function confirmMileageUpdate(chatId, vin) {
    const mileage = pendingMileageValue.get(chatId);
    pendingMileageValue.delete(chatId);
    if (!Number.isFinite(mileage)) {
      userStates.delete(chatId);
      pendingMileageVin.delete(chatId);
      await bot.sendMessage(chatId, '❌ Сесія оновлення пробігу втрачена. Спробуйте ще раз.', await getMainKeyboard(chatId));
      return;
    }
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    try {
      await AutoServiceAPI.updateVehicle(vin, { mileage }, credentials.token);
      await bot.sendMessage(chatId, `✅ Пробіг оновлено: <b>${Number(mileage).toLocaleString('uk-UA')} км</b>`, {
        parse_mode: 'HTML',
        ...(await getMainKeyboard(chatId))
      });
      await checkMileageReminders(chatId, vin, mileage, credentials);
    } catch (error) {
      await bot.sendMessage(chatId, '❌ Не вдалося оновити пробіг.', await getMainKeyboard(chatId));
    } finally {
      pendingMileageVin.delete(chatId);
      userStates.delete(chatId);
    }
  }

  return {
    handleUpdateMileage,
    handleMileageInput,
    confirmMileageUpdate
  };
}

module.exports = { createMileageHandlers };
