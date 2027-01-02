// Хендлери сервісної книги: перегляд записів, додавання нових, експорт PDF
const moment = require('moment');
const { escapeHtml: esc } = require('../src/utils/html');

const CATEGORY_NONE = '__none__';
const CATEGORY_ALL = '__all__';
const MAX_SERVICE_BUTTONS = 40;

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
      inlineKeyboard.push([{ text: '📄 Експортувати PDF', callback_data: 'sbrec_export_pdf' }]);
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

      const inlineKeyboard = [[{ text: '📄 Експортувати PDF', callback_data: 'sbrec_export_pdf' }]];
      inlineKeyboard.push([{ text: '🔙 Назад до сервісної книги', callback_data: 'back_to_service_book' }]);
      const vin = lastServiceBookVin.get(chatId);
      if (vin) inlineKeyboard.push([{ text: '🚗 Обрати інше авто', callback_data: 'back_to_service_book' }]);
      await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
    } catch (error) {
      logger.error('Error loading service record:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося завантажити запис.', await getMainKeyboard(chatId));
    }
  }

  async function exportServiceBookPdf(chatId) {
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    const vin = lastServiceBookVin.get(chatId);
    if (!vin) {
      await sendVehiclePicker(chatId, 'sb_vehicle_', '📄 Оберіть автомобіль для експорту сервісної книги:');
      return;
    }
    try {
      const waiting = await bot.sendMessage(chatId, '⏳ Формую PDF...');
      const { buffer, filename } = await AutoServiceAPI.getServiceHistoryPdf(vin, credentials.token);
      const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token).catch(() => []);
      const vehicle = (vehicles || []).find((v) => v.vin === vin);
      const caption = `📄 Сервісна книга — ${vehicle ? `${vehicle.make || ''} ${vehicle.model || ''}`.trim() : vin}`;
      try {
        await bot.deleteMessage(chatId, waiting.message_id);
      } catch (e) {
        void e;
      }
      await bot.sendDocument(chatId, buffer, { filename, caption });
    } catch (error) {
      logger.error('Error exporting service book PDF:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося сформувати PDF. Спробуйте пізніше.', await getMainKeyboard(chatId));
    }
  }

  // --- Додавання запису в сервісну книгу (флоу як у веб-додатку) ---

  function servicePrice(service) {
    const n = Number(service?.price ?? service?.base_price ?? 0);
    return Number.isFinite(n) ? n : 0;
  }

  function serviceCategoryKey(service) {
    const key = service?.category_id ?? service?.categoryId ?? service?.category;
    return key === null || key === undefined || key === '' ? CATEGORY_NONE : String(key);
  }

  function selectedServicesList(pending) {
    return Object.values(pending.selected || {});
  }

  function computeServiceTypeAndCost(pending) {
    const selected = selectedServicesList(pending);
    if (pending.custom_name) {
      pending.service_type = pending.custom_name;
    } else {
      pending.service_type = selected.map((s) => s.name).filter(Boolean).join(', ');
    }
    pending.default_cost = selected.reduce((sum, s) => sum + servicePrice(s), 0);
  }

  async function startServiceRecordCreation(chatId) {
    await sendVehiclePicker(chatId, 'sbrec_vehicle_', '➕ Оберіть автомобіль для нового запису сервісної книги:');
  }

  async function startServiceRecordCategory(chatId, vin) {
    const credentials = await requireClientCredentials(chatId);
    if (!credentials) return;
    try {
      const [vehicles, services, categories] = await Promise.all([
        AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token),
        AutoServiceAPI.getServices().catch(() => []),
        AutoServiceAPI.getServiceCategories(credentials.token).catch(() => [])
      ]);
      const vehicle = (vehicles || []).find((v) => v.vin === vin);
      if (!vehicle) {
        await bot.sendMessage(chatId, '❌ Автомобіль не знайдено.', await getMainKeyboard(chatId));
        return;
      }

      const pending = pendingServiceRecord.get(chatId) || {};
      pending.vin = vin;
      pending.vehicle_mileage = vehicle.mileage ?? null;
      pending.services = Array.isArray(services) ? services : [];
      pending.categories = Array.isArray(categories) ? categories : [];
      pending.selected = {};
      pending.custom_name = '';
      pendingServiceRecord.set(chatId, pending);
      userStates.set(chatId, 'sbrec_category');

      if (pending.categories.length === 0 && pending.services.length > 0) {
        // Каталог без категорій — одразу показуємо список послуг
        await showServiceList(chatId, CATEGORY_ALL, null);
        return;
      }
      await renderServiceCategories(chatId, null);
    } catch (error) {
      logger.error('Error starting service record creation:', error);
      await bot.sendMessage(chatId, '❌ Не вдалося завантажити каталог послуг.', await getMainKeyboard(chatId));
    }
  }

  function buildCategoryButtons(pending) {
    const buttons = [];
    const knownKeys = new Set();
    for (const cat of pending.categories || []) {
      const key = String(cat.id ?? cat.category_id ?? '');
      if (!key || key === CATEGORY_NONE) continue;
      knownKeys.add(key);
      buttons.push([{ text: `🗂 ${cat.name || 'Категорія'}`, callback_data: `sbrec_cat_${key}` }]);
    }
    const hasUncategorized = (pending.services || []).some(
      (s) => !knownKeys.has(serviceCategoryKey(s))
    );
    if (hasUncategorized || pending.services.length === 0) {
      buttons.push([{ text: '📦 Інші послуги', callback_data: `sbrec_cat_${CATEGORY_NONE}` }]);
    }
    buttons.push([{ text: '✏️ Ввести назву вручну', callback_data: 'sbrec_custom' }]);
    buttons.push([{ text: '❌ Скасувати', callback_data: 'back_to_main' }]);
    return buttons;
  }

  async function renderServiceCategories(chatId, messageId) {
    const pending = pendingServiceRecord.get(chatId) || {};
    const text = '🗂 <b>Оберіть категорію послуг</b>\n\nЯк у веб-додатку: спочатку категорія, потім конкретні послуги.';
    const reply_markup = { inline_keyboard: buildCategoryButtons(pending) };
    if (messageId) {
      try {
        await bot.editMessageText(text, { chat_id: chatId, message_id: messageId, parse_mode: 'HTML', reply_markup });
        return;
      } catch (e) {
        void e;
      }
    }
    await bot.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup });
  }

  function servicesForCategory(pending, categoryKey) {
    if (categoryKey === CATEGORY_ALL) return pending.services || [];
    if (categoryKey === CATEGORY_NONE) {
      const known = new Set(
        (pending.categories || [])
          .map((c) => String(c.id ?? c.category_id ?? ''))
          .filter(Boolean)
      );
      return (pending.services || []).filter((s) => !known.has(serviceCategoryKey(s)));
    }
    return (pending.services || []).filter((s) => serviceCategoryKey(s) === String(categoryKey));
  }

  function categoryName(pending, categoryKey) {
    if (categoryKey === CATEGORY_ALL) return 'Усі послуги';
    if (categoryKey === CATEGORY_NONE) return 'Інші послуги';
    const cat = (pending.categories || []).find(
      (c) => String(c.id ?? c.category_id ?? '') === String(categoryKey)
    );
    return cat?.name || 'Послуги';
  }

  async function showServiceList(chatId, categoryKey, messageId) {
    const pending = pendingServiceRecord.get(chatId) || {};
    pending.current_category = categoryKey;
    pendingServiceRecord.set(chatId, pending);

    const services = servicesForCategory(pending, categoryKey);
    if (!services.length) {
      await bot.sendMessage(chatId, '❌ У цій категорії немає послуг. Оберіть іншу категорію.', {
        reply_markup: { inline_keyboard: [[{ text: '⬅️ До категорій', callback_data: 'sbrec_back_cats' }]] }
      });
      return;
    }

    const selected = pending.selected || {};
    const rows = services.slice(0, MAX_SERVICE_BUTTONS).map((s) => {
      const id = String(s.id ?? s.service_id ?? '');
      const price = servicePrice(s);
      const label = `${selected[id] ? '✅' : '▫️'} ${s.name || 'Послуга'}${price ? ` — ${price} грн` : ''}`;
      return [{ text: label.slice(0, 60), callback_data: `sbrec_svc_${id}` }];
    });
    if (services.length > MAX_SERVICE_BUTTONS) {
      rows.push([{ text: `... та ще ${services.length - MAX_SERVICE_BUTTONS} (уточніть у додатку)`, callback_data: 'noop' }]);
    }

    const selectedNames = selectedServicesList(pending).map((s) => s.name).filter(Boolean);
    const summary = selectedNames.length
      ? `\n\n✅ Обрано: ${selectedNames.join(', ')}`
      : '\n\n<i>Можна обрати кілька послуг.</i>';

    const inline_keyboard = [
      ...rows,
      [
        { text: '✔️ Готово', callback_data: 'sbrec_svc_done' },
        { text: '⬅️ Категорії', callback_data: 'sbrec_back_cats' }
      ],
      [{ text: '✏️ Ввести назву вручну', callback_data: 'sbrec_custom' }],
      [{ text: '❌ Скасувати', callback_data: 'back_to_main' }]
    ];

    const text = `🛠 <b>${esc(categoryName(pending, categoryKey))}</b>\nОберіть послуги кнопками:${summary}`;
    const reply_markup = { inline_keyboard };
    if (messageId) {
      try {
        await bot.editMessageText(text, { chat_id: chatId, message_id: messageId, parse_mode: 'HTML', reply_markup });
        return;
      } catch (e) {
        void e;
      }
    }
    await bot.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup });
  }

  async function toggleCatalogService(chatId, serviceId, messageId) {
    const pending = pendingServiceRecord.get(chatId) || {};
    if (!pending.selected) pending.selected = {};
    const service = (pending.services || []).find(
      (s) => String(s.id ?? s.service_id ?? '') === String(serviceId)
    );
    if (!service) return;
    if (pending.selected[serviceId]) {
      delete pending.selected[serviceId];
    } else {
      pending.selected[serviceId] = service;
    }
    pendingServiceRecord.set(chatId, pending);
    await showServiceList(chatId, pending.current_category || CATEGORY_ALL, messageId);
  }

  async function finishServiceSelection(chatId) {
    const pending = pendingServiceRecord.get(chatId) || {};
    computeServiceTypeAndCost(pending);
    if (!pending.service_type) {
      await bot.sendMessage(chatId, '❌ Оберіть хоча б одну послугу або введіть назву вручну.', {
        reply_markup: { inline_keyboard: [[{ text: '⬅️ До послуг', callback_data: `sbrec_cat_${pending.current_category || CATEGORY_ALL}` }]] }
      });
      return;
    }
    pendingServiceRecord.set(chatId, pending);
    await askServiceRecordDate(chatId);
  }

  async function askServiceRecordDate(chatId) {
    userStates.set(chatId, 'sbrec_date');
    await bot.sendMessage(chatId,
      '📅 Введіть дату обслуговування у форматі <b>ДД.ММ.РРРР</b> (можна додати час: <b>ДД.ММ.РРРР ЧЧ:ММ</b>) або «-» для зараз:',
      {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
      });
  }

  async function startCustomService(chatId) {
    const pending = pendingServiceRecord.get(chatId) || {};
    pending.selected = {};
    pending.custom_name = '';
    pendingServiceRecord.set(chatId, pending);
    userStates.set(chatId, 'sbrec_custom_name');
    await bot.sendMessage(chatId, '✏️ Введіть назву послуги/робіт:', {
      reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
    });
  }

  function parseOptionalDate(text) {
    const value = String(text || '').trim();
    if (value === '-') return new Date().toISOString();
    const m = value.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:[ T](\d{1,2})[:.](\d{2}))?$/);
    if (!m) return undefined;
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const hh = m[4] !== undefined ? parseInt(m[4], 10) : 0;
    const mm = m[5] !== undefined ? parseInt(m[5], 10) : 0;
    if (month < 1 || month > 12 || day < 1 || day > 31 || hh > 23 || mm > 59) return undefined;
    const d = new Date(Date.UTC(+m[3], month - 1, day, hh, mm));
    if (isNaN(d.getTime()) || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return undefined;
    return d.toISOString();
  }

  async function handleServiceRecordStep(chatId, text) {
    const state = userStates.get(chatId);
    const pending = pendingServiceRecord.get(chatId) || {};
    const value = String(text || '').trim();

    if (state === 'sbrec_category' || state === 'sbrec_custom_pick') {
      await bot.sendMessage(chatId, 'Оберіть послугу кнопками нижче ⬇️');
      return;
    }

    if (state === 'sbrec_custom_name') {
      if (!value) {
        await bot.sendMessage(chatId, '❌ Назва не може бути порожньою. Введіть назву послуги:');
        return;
      }
      pending.custom_name = value;
      pending.service_type = value;
      pendingServiceRecord.set(chatId, pending);
      userStates.delete(chatId);
      await askServiceRecordDate(chatId);
      return;
    }

    if (state === 'sbrec_date') {
      const iso = parseOptionalDate(value);
      if (iso === undefined) {
        await bot.sendMessage(chatId, '❌ Невірна дата. Введіть ДД.ММ.РРРР (або ДД.ММ.РРРР ЧЧ:ММ) чи «-»:');
        return;
      }
      pending.service_date = iso;
      userStates.set(chatId, 'sbrec_mileage');
      const hint = pending.vehicle_mileage
        ? ` Поточний пробіг авто: ${Number(pending.vehicle_mileage).toLocaleString('uk-UA')} км.`
        : '';
      await bot.sendMessage(chatId, `🛣️ Введіть пробіг на момент обслуговування (км) або «-» для поточного.${hint}`, {
        reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
      });
      return;
    }

    if (state === 'sbrec_mileage') {
      if (value !== '-' && !/^\d+$/.test(value.replace(/\s/g, ''))) {
        await bot.sendMessage(chatId, '❌ Потрібне ціле число км або «-»:');
        return;
      }
      pending.mileage = value === '-'
        ? (pending.vehicle_mileage ?? null)
        : parseInt(value.replace(/\s/g, ''), 10);
      userStates.set(chatId, 'sbrec_performed');
      await bot.sendMessage(chatId, '👤 Введіть ПІБ виконавця робіт або «-», якщо невідомо:', {
        reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
      });
      return;
    }

    if (state === 'sbrec_performed') {
      pending.performed_by = value === '-' ? null : value;
      userStates.set(chatId, 'sbrec_cost');
      const sum = Number(pending.default_cost) || 0;
      const hint = sum > 0 ? ` Сума за каталогом: ${sum.toLocaleString('uk-UA')} грн — «-» використає її.` : '';
      await bot.sendMessage(chatId, `💰 Введіть вартість (грн) або «-» для ${sum > 0 ? 'суми каталогу' : '0'}.${hint}`, {
        reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
      });
      return;
    }

    if (state === 'sbrec_cost') {
      const normalized = value.replace(/\s/g, '');
      if (value !== '-' && !/^\d+(\.\d{1,2})?$/.test(normalized)) {
        await bot.sendMessage(chatId, '❌ Потрібна сума в грн або «-»:');
        return;
      }
      pending.cost = value === '-'
        ? (Number(pending.default_cost) || 0)
        : parseFloat(normalized);
      userStates.set(chatId, 'sbrec_desc');
      await bot.sendMessage(chatId, '📝 Введіть опис робіт або «-» для пропуску:', {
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
        performed_by: pending.performed_by || undefined,
        cost: pending.cost ?? 0,
        description: pending.description || ''
      }, credentials.token);
      let message = `✅ Запис «${esc(pending.service_type)}» додано до сервісної книги!`;
      if (pending.cost) message += `\n💰 Вартість: ${Number(pending.cost).toLocaleString('uk-UA')} грн`;
      await bot.sendMessage(chatId, message, await getMainKeyboard(chatId));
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
    exportServiceBookPdf,
    startServiceRecordCreation,
    startServiceRecordCategory,
    renderServiceCategories,
    showServiceList,
    toggleCatalogService,
    finishServiceSelection,
    startCustomService,
    handleServiceRecordStep,
    finishServiceRecordCreation,
    parseOptionalDate
  };
}

module.exports = { createServiceBookHandlers };
