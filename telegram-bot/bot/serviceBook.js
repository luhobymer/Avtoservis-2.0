// Хендлери сервісної книги: перегляд записів та додавання нових
const moment = require('moment');
const { escapeHtml: esc } = require('../src/utils/html');

function createServiceBookHandlers(deps) {
  const {
    bot,
    api: AutoServiceAPI,
    getMainKeyboard,
    pendingServiceRecord,
    lastServiceBookVin,
    userStates,
    requireClientCredentials,
    sendVehiclePicker,
    logger,
  } = deps;

  async function handleServiceBook(chatId) {
    await sendVehiclePicker(chatId, 'sb_vehicle_', '📖 Оберіть автомобіль для перегляду сервісної книги:');
  }

  async function showServiceRecords(chatId, vin) {
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    try {
      const records = await AutoServiceAPI.getServiceRecords(credentials.token, vin);
      if (!records || records.length === 0) {
        await bot.sendMessage(chatId, '📖 Сервісна книга порожня — записів про обслуговування немає.', await getMainKeyboard(chatId));
        return;
      }
      const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
      const vehicle = vehicles.find((v) => v.vin === vin);
      let message = `📖 <b>Сервісна книга</b>\n🚗 ${vehicle ? `${esc(vehicle.make || '')} ${esc(vehicle.model || '')} (${esc(vehicle.year || '')})`.trim() : ''}\n\n`;
      const shown = records.slice(0, 10);
      shown.forEach((r, i) => {
        const date = r.service_date || r.serviceDate ? moment(r.service_date || r.serviceDate).format('DD.MM.YYYY') : '—';
        const type = r.service_type || r.service_name || r.serviceType || 'Обслуговування';
        const cost = r.cost ? ` — ${esc(r.cost)} грн` : '';
        const mileage = r.mileage ? `, ${Number(r.mileage).toLocaleString('uk-UA')} км` : '';
        message += `<b>${i + 1}.</b> ${date} — ${esc(type)}${mileage}${cost}\n`;
      });
      if (records.length > shown.length) {
        message += `\n<i>... та ще ${records.length - shown.length} записів</i>`;
      }

      // Підсумок: кількість візитів та загальні витрати
      const totalCost = records.reduce((sum, r) => {
        const cost = Number(r.cost);
        return sum + (Number.isFinite(cost) ? cost : 0);
      }, 0);
      message += `\n\n💰 <b>Разом:</b> ${records.length} записів, витрати ${totalCost.toLocaleString('uk-UA')} грн`;

      lastServiceBookVin.set(chatId, vin);
      const inlineKeyboard = shown.slice(0, 10).map((r, i) => [{
        text: `📋 ${i + 1}. ${(r.service_type || r.service_name || 'Запис').slice(0, 30)}`,
        callback_data: `sb_rec_${r.id}`
      }]);
      inlineKeyboard.push([{ text: '➕ Додати запис', callback_data: `sbrec_vehicle_${vin}` }]);
      inlineKeyboard.push([{ text: '🔙 До списку авто', callback_data: 'back_to_service_book_list' }]);
      inlineKeyboard.push([{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]);
      await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
    } catch (error) {
      logger.error('Error loading service records:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося завантажити сервісну книгу.', await getMainKeyboard(chatId));
    }
  }

  async function showServiceRecordDetail(chatId, id) {
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    try {
      const r = await AutoServiceAPI.getServiceRecord(id, credentials.token);
      if (!r) {
        await bot.sendMessage(chatId, '❌ Запис не знайдено.', await getMainKeyboard(chatId));
        return;
      }
      const date = r.service_date || r.serviceDate ? moment(r.service_date || r.serviceDate).format('DD.MM.YYYY') : '—';
      let message = '📋 <b>Запис сервісної книги</b>\n\n';
      message += `<b>Дата:</b> ${date}\n`;
      message += `<b>Тип:</b> ${esc(r.service_type || r.service_name || '—')}\n`;
      if (r.mileage) message += `<b>Пробіг:</b> ${Number(r.mileage).toLocaleString('uk-UA')} км\n`;
      if (r.cost) message += `<b>Вартість:</b> ${esc(r.cost)} грн\n`;
      if (r.performed_by || r.performedBy) message += `<b>Виконавець:</b> ${esc(r.performed_by || r.performedBy)}\n`;
      if (r.description) message += `<b>Опис:</b> ${esc(r.description)}\n`;
      if (r.parts) message += `<b>Запчастини:</b> ${esc(typeof r.parts === 'string' ? r.parts : JSON.stringify(r.parts))}\n`;

      const inlineKeyboard = [[{ text: '🔙 Назад до сервісної книги', callback_data: 'back_to_service_book' }]];
      const vin = lastServiceBookVin.get(chatId);
      if (vin) inlineKeyboard.push([{ text: '🚗 Обрати інше авто', callback_data: 'back_to_service_book' }]);
      await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
    } catch (error) {
      logger.error('Error loading service record:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося завантажити запис.', await getMainKeyboard(chatId));
    }
  }

  // --- Додавання запису в сервісну книгу ---
  async function startServiceRecordCreation(chatId) {
    await sendVehiclePicker(chatId, 'sbrec_vehicle_', '➕ Оберіть автомобіль для нового запису сервісної книги:');
  }

  async function startServiceRecordType(chatId, vin) {
    const pending = pendingServiceRecord.get(chatId) || {};
    pending.vin = vin;
    pendingServiceRecord.set(chatId, pending);
    userStates.set(chatId, 'sbrec_date');
    // Спочатку тип — inline, далі текстові кроки
    await bot.sendMessage(chatId, 'Оберіть тип запису:', {
      reply_markup: {
        inline_keyboard: [
          [
            { text: '🔧 ТО', callback_data: 'sbrec_type_ТО' },
            { text: '🔍 Діагностика', callback_data: 'sbrec_type_Діагностика' }
          ],
          [
            { text: '🛠 Ремонт', callback_data: 'sbrec_type_Ремонт' },
            { text: '📌 Інше', callback_data: 'sbrec_type_Інше' }
          ],
          [{ text: '❌ Скасувати', callback_data: 'back_to_main' }]
        ]
      }
    });
  }

  async function handleServiceRecordType(chatId, type) {
    const pending = pendingServiceRecord.get(chatId) || {};
    pending.service_type = type;
    pendingServiceRecord.set(chatId, pending);
    userStates.set(chatId, 'sbrec_date');
    await bot.sendMessage(chatId,
      'Введіть дату запису у форматі <b>ДД.ММ.РРРР</b> або «-» для сьогодні:',
      { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] } });
  }

  function parseOptionalDate(text) {
    const value = String(text || '').trim();
    if (value === '-') return new Date().toISOString();
    const m = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!m) return undefined;
    const d = new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00.000Z`);
    return isNaN(d.getTime()) ? undefined : d.toISOString();
  }

  async function handleServiceRecordStep(chatId, text) {
    const state = userStates.get(chatId);
    const pending = pendingServiceRecord.get(chatId) || {};
    const value = String(text || '').trim();

    if (state === 'sbrec_date') {
      const iso = parseOptionalDate(value);
      if (iso === undefined) {
        await bot.sendMessage(chatId, '❌ Невірна дата. Введіть ДД.ММ.РРРР або «-»:');
        return;
      }
      pending.service_date = iso;
      userStates.set(chatId, 'sbrec_mileage');
      await bot.sendMessage(chatId, 'Введіть пробіг на момент обслуговування (км) або «-»:', {
        reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
      });
      return;
    }

    if (state === 'sbrec_mileage') {
      if (value !== '-' && !/^\d+$/.test(value.replace(/\s/g, ''))) {
        await bot.sendMessage(chatId, '❌ Потрібне ціле число км або «-»:');
        return;
      }
      pending.mileage = value === '-' ? null : parseInt(value.replace(/\s/g, ''), 10);
      userStates.set(chatId, 'sbrec_cost');
      await bot.sendMessage(chatId, 'Введіть вартість (грн) або «-»:', {
        reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
      });
      return;
    }

    if (state === 'sbrec_cost') {
      if (value !== '-' && !/^\d+(\.\d{1,2})?$/.test(value.replace(/\s/g, ''))) {
        await bot.sendMessage(chatId, '❌ Потрібна сума в грн або «-»:');
        return;
      }
      pending.cost = value === '-' ? 0 : parseFloat(value.replace(/\s/g, ''));
      userStates.set(chatId, 'sbrec_desc');
      await bot.sendMessage(chatId, 'Введіть опис робіт або «-» для пропуску:', {
        reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
      });
      return;
    }

    if (state === 'sbrec_desc') {
      pending.description = value === '-' ? '' : value;
      await finishServiceRecordCreation(chatId);
      return;
    }
  }

  async function finishServiceRecordCreation(chatId) {
    const pending = pendingServiceRecord.get(chatId) || {};
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    try {
      const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
      const vehicle = vehicles.find((v) => v.vin === pending.vin);
      const vehicleId = vehicle?.id || vehicle?.vin;
      if (!vehicleId) {
        await bot.sendMessage(chatId, '❌ Автомобіль не знайдено.', await getMainKeyboard(chatId));
        return;
      }
      await AutoServiceAPI.createServiceRecord({
        vehicle_id: vehicleId,
        service_type: pending.service_type,
        service_date: pending.service_date,
        mileage: pending.mileage ?? undefined,
        cost: pending.cost ?? 0,
        description: pending.description || ''
      }, credentials.token);
      await bot.sendMessage(chatId, `✅ Запис «${esc(pending.service_type)}» додано до сервісної книги!`, await getMainKeyboard(chatId));
    } catch (error) {
      logger.error('Error creating service record:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося додати запис. Спробуйте пізніше.', await getMainKeyboard(chatId));
    } finally {
      pendingServiceRecord.delete(chatId);
      userStates.delete(chatId);
    }
  }

  return {
    handleServiceBook,
    showServiceRecords,
    showServiceRecordDetail,
    startServiceRecordCreation,
    startServiceRecordType,
    handleServiceRecordType,
    handleServiceRecordStep,
    finishServiceRecordCreation,
    parseOptionalDate
  };
}

module.exports = { createServiceBookHandlers };
