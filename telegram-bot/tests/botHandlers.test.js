// Тести доменних хендлерів бота: mileage, reminders, serviceBook
const { createMileageHandlers } = require('../bot/mileage');
const { createReminderHandlers } = require('../bot/reminders');
const { createServiceBookHandlers } = require('../bot/serviceBook');
const utils = require('../bot/utils');
const { escapeHtml: escHtml } = require('../src/utils/html');

const CHAT_ID = 12345;

function createMockBot() {
  return {
    sendMessage: jest.fn(async () => ({ message_id: 1 })),
    editMessageText: jest.fn(async () => ({})),
    deleteMessage: jest.fn(async () => ({})),
    sendDocument: jest.fn(async () => ({})),
    answerCallbackQuery: jest.fn(async () => ({}))
  };
}

function createLogger() {
  return { error: jest.fn(), warn: jest.fn(), info: jest.fn() };
}

function createStateMaps() {
  return {
    userStates: new Map(),
    pendingMileageVin: new Map(),
    pendingMileageValue: new Map(),
    pendingReminder: new Map(),
    pendingServiceRecord: new Map(),
    lastServiceBookVin: new Map(),
    vehicleData: new Map(),
    registrationData: new Map(),
    activeSearches: new Set()
  };
}

function lastSentText(bot) {
  const calls = bot.sendMessage.mock.calls;
  return calls.length ? calls[calls.length - 1][1] : null;
}

describe('mileage handlers', () => {
  let bot, state, api, deps, handlers;

  beforeEach(() => {
    bot = createMockBot();
    state = createStateMaps();
    api = {
      getUserVehicles: jest.fn(async () => [{ vin: 'VIN123', make: 'Toyota', model: 'Camry', mileage: 100000 }]),
      updateVehicle: jest.fn(async () => ({})),
      getReminders: jest.fn(async () => [])
    };
    deps = {
      bot,
      api,
      getMainKeyboard: jest.fn(async () => ({ reply_markup: { keyboard: [] } })),
      ...state,
      requireClientCredentials: jest.fn(async () => ({ userId: 1, token: 'tok' })),
      checkMileageReminders: jest.fn(async () => {}),
      logger: createLogger()
    };
    handlers = createMileageHandlers(deps);
  });

  test('handleUpdateMileage sets state and asks for mileage', async () => {
    await handlers.handleUpdateMileage(CHAT_ID, 'VIN123');
    expect(state.userStates.get(CHAT_ID)).toBe('update_mileage');
    expect(state.pendingMileageVin.get(CHAT_ID)).toBe('VIN123');
    expect(lastSentText(bot)).toContain('пробіг');
  });

  test('handleMileageInput rejects non-numeric input', async () => {
    state.userStates.set(CHAT_ID, 'update_mileage');
    state.pendingMileageVin.set(CHAT_ID, 'VIN123');
    await handlers.handleMileageInput(CHAT_ID, 'abc');
    expect(api.updateVehicle).not.toHaveBeenCalled();
    expect(lastSentText(bot)).toContain('ціле число');
  });

  test('handleMileageInput updates vehicle and checks reminders', async () => {
    state.userStates.set(CHAT_ID, 'update_mileage');
    state.pendingMileageVin.set(CHAT_ID, 'VIN123');
    await handlers.handleMileageInput(CHAT_ID, '150000');
    expect(api.updateVehicle).toHaveBeenCalledWith('VIN123', { mileage: 150000 }, 'tok');
    expect(deps.checkMileageReminders).toHaveBeenCalledWith(CHAT_ID, 'VIN123', 150000, expect.anything());
    expect(lastSentText(bot)).toContain('150');
  });

  test('handleMileageInput asks confirmation when mileage decreases', async () => {
    state.userStates.set(CHAT_ID, 'update_mileage');
    state.pendingMileageVin.set(CHAT_ID, 'VIN123');
    await handlers.handleMileageInput(CHAT_ID, '50000'); // < 100000
    expect(api.updateVehicle).not.toHaveBeenCalled();
    expect(state.userStates.get(CHAT_ID)).toBe('update_mileage_confirm');
    expect(lastSentText(bot)).toContain('Підтвердити');
  });

  test('confirmMileageUpdate applies pending mileage', async () => {
    state.pendingMileageValue.set(CHAT_ID, 50000);
    await handlers.confirmMileageUpdate(CHAT_ID, 'VIN123');
    expect(api.updateVehicle).toHaveBeenCalledWith('VIN123', { mileage: 50000 }, 'tok');
    expect(state.userStates.has(CHAT_ID)).toBe(false);
  });
});

describe('reminder handlers', () => {
  let bot, state, api, deps, handlers;

  beforeEach(() => {
    bot = createMockBot();
    state = createStateMaps();
    api = {
      getReminders: jest.fn(async () => []),
      getUserVehicles: jest.fn(async () => []),
      createReminder: jest.fn(async () => ({}))
    };
    deps = {
      bot,
      userManager: {},
      api,
      getMainKeyboard: jest.fn(async () => ({ reply_markup: { keyboard: [] } })),
      ...state,
      requireClientCredentials: jest.fn(async () => ({ userId: 1, token: 'tok' })),
      logger: createLogger()
    };
    handlers = createReminderHandlers(deps);
  });

  test('handleReminders shows empty state', async () => {
    await handlers.handleReminders(CHAT_ID);
    expect(lastSentText(bot)).toContain('Нагадувань немає');
  });

  test('handleReminders lists active reminders', async () => {
    api.getReminders.mockResolvedValue([
      { id: 1, title: 'Заміна мастила', reminder_type: 'maintenance', is_completed: 0, due_date: '2026-02-01T00:00:00.000Z' },
      { id: 2, title: 'Страховка', reminder_type: 'insurance', is_completed: 1 }
    ]);
    await handlers.handleReminders(CHAT_ID);
    const text = lastSentText(bot);
    expect(text).toContain('Заміна мастила');
    expect(text).toContain('Виконані:</b> 1');
  });

  test('finishReminderCreation creates reminder via API', async () => {
    state.pendingReminder.set(CHAT_ID, { title: 'Заміна мастила', reminder_type: 'maintenance', due_mileage: 150000 });
    await handlers.finishReminderCreation(CHAT_ID, 'VIN123');
    expect(api.createReminder).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Заміна мастила', reminder_type: 'maintenance', vehicle_vin: 'VIN123', due_mileage: 150000 }),
      'tok'
    );
    expect(lastSentText(bot)).toContain('створено');
    expect(state.pendingReminder.has(CHAT_ID)).toBe(false);
  });

  test('checkMileageReminders notifies when threshold reached', async () => {
    api.getReminders.mockResolvedValue([
      { id: 1, title: 'Заміна мастила', is_completed: 0, vehicle_vin: 'VIN123', due_mileage: 100000 }
    ]);
    await handlers.checkMileageReminders(CHAT_ID, 'VIN123', 120000, { token: 'tok' });
    expect(lastSentText(bot)).toContain('Заміна мастила');
  });
});

describe('service book handlers', () => {
  let bot, state, api, deps, handlers;

  beforeEach(() => {
    bot = createMockBot();
    state = createStateMaps();
    api = {
      getServiceRecords: jest.fn(async () => []),
      getUserVehicles: jest.fn(async () => [{ id: 7, vin: 'VIN123', make: 'Toyota', model: 'Camry', year: 2020, mileage: 80000 }]),
      getServiceRecord: jest.fn(async () => null),
      createServiceRecord: jest.fn(async () => ({})),
      getServices: jest.fn(async () => [
        { id: 's1', name: 'Заміна оливи', price: 1200, category_id: 'c1' },
        { id: 's2', name: 'Діагностика', price: 500, category_id: 'c1' },
        { id: 's3', name: 'Шиномонтаж', price: 800, category_id: null }
      ]),
      getServiceCategories: jest.fn(async () => [
        { id: 'c1', name: 'Планове ТО' }
      ])
    };
    deps = {
      bot,
      api,
      getMainKeyboard: jest.fn(async () => ({ reply_markup: { keyboard: [] } })),
      ...state,
      requireClientCredentials: jest.fn(async () => ({ userId: 1, token: 'tok' })),
      sendVehiclePicker: jest.fn(async () => {}),
      logger: createLogger()
    };
    handlers = createServiceBookHandlers(deps);
  });

  test('showServiceRecords shows empty state', async () => {
    await handlers.showServiceRecords(CHAT_ID, 'VIN123');
    expect(lastSentText(bot)).toContain('порожня');
  });

  test('showServiceRecords lists records with summary', async () => {
    api.getServiceRecords.mockResolvedValue([
      { id: 1, service_type: 'ТО', service_date: '2026-01-10', cost: 1500, mileage: 100000 },
      { id: 2, service_type: 'Ремонт', service_date: '2026-01-20', cost: 2500 }
    ]);
    await handlers.showServiceRecords(CHAT_ID, 'VIN123');
    const text = lastSentText(bot);
    expect(text).toContain('ТО');
    expect(text).toContain('Разом');
    expect(text).toContain('4'); // 2 записи
    expect(text).toContain('000'); // 4000 грн
    expect(state.lastServiceBookVin.get(CHAT_ID)).toBe('VIN123');
  });

  test('handleServiceRecordStep validates date format', async () => {
    state.userStates.set(CHAT_ID, 'sbrec_date');
    state.pendingServiceRecord.set(CHAT_ID, { vin: 'VIN123', service_type: 'ТО' });
    await handlers.handleServiceRecordStep(CHAT_ID, '32.13.2026');
    expect(lastSentText(bot)).toContain('Невірна дата');
    expect(state.userStates.get(CHAT_ID)).toBe('sbrec_date');
  });

  test('handleServiceRecordStep accepts valid date and moves to mileage', async () => {
    state.userStates.set(CHAT_ID, 'sbrec_date');
    state.pendingServiceRecord.set(CHAT_ID, { vin: 'VIN123', service_type: 'ТО' });
    await handlers.handleServiceRecordStep(CHAT_ID, '10.01.2026');
    expect(state.userStates.get(CHAT_ID)).toBe('sbrec_mileage');
    expect(state.pendingServiceRecord.get(CHAT_ID).service_date).toBe('2026-01-10T00:00:00.000Z');
  });

  test('handleServiceRecordStep accepts date with time', async () => {
    state.userStates.set(CHAT_ID, 'sbrec_date');
    state.pendingServiceRecord.set(CHAT_ID, { vin: 'VIN123', service_type: 'ТО' });
    await handlers.handleServiceRecordStep(CHAT_ID, '10.01.2026 14:30');
    expect(state.userStates.get(CHAT_ID)).toBe('sbrec_mileage');
    expect(state.pendingServiceRecord.get(CHAT_ID).service_date).toBe('2026-01-10T14:30:00.000Z');
  });

  test('startServiceRecordCategory renders categories and stores catalog', async () => {
    await handlers.startServiceRecordCategory(CHAT_ID, 'VIN123');
    const pending = state.pendingServiceRecord.get(CHAT_ID);
    expect(pending.vin).toBe('VIN123');
    expect(pending.vehicle_mileage).toBe(80000);
    expect(pending.services).toHaveLength(3);
    const text = lastSentText(bot);
    expect(text).toContain('категорію');
    const keyboard = bot.sendMessage.mock.calls.at(-1)[2].reply_markup.inline_keyboard;
    expect(JSON.stringify(keyboard)).toContain('sbrec_cat_c1');
  });

  test('service selection toggles and finish asks for date', async () => {
    await handlers.startServiceRecordCategory(CHAT_ID, 'VIN123');
    await handlers.showServiceList(CHAT_ID, 'c1', null);
    await handlers.toggleCatalogService(CHAT_ID, 's1', 42);
    await handlers.toggleCatalogService(CHAT_ID, 's2', 42);
    const pending = state.pendingServiceRecord.get(CHAT_ID);
    expect(Object.keys(pending.selected)).toHaveLength(2);
    await handlers.finishServiceSelection(CHAT_ID);
    expect(state.userStates.get(CHAT_ID)).toBe('sbrec_date');
    expect(pending.service_type).toBe('Заміна оливи, Діагностика');
    expect(pending.default_cost).toBe(1700);
  });

  test('finishServiceSelection without selection asks to pick service', async () => {
    state.pendingServiceRecord.set(CHAT_ID, { vin: 'VIN123', services: [], categories: [], selected: {} });
    await handlers.finishServiceSelection(CHAT_ID);
    expect(lastSentText(bot)).toContain('хоча б одну послугу');
    expect(state.userStates.get(CHAT_ID)).not.toBe('sbrec_date');
  });

  test('custom service name moves flow to date step', async () => {
    state.pendingServiceRecord.set(CHAT_ID, { vin: 'VIN123', services: [], categories: [], selected: {} });
    await handlers.startCustomService(CHAT_ID);
    expect(state.userStates.get(CHAT_ID)).toBe('sbrec_custom_name');
    await handlers.handleServiceRecordStep(CHAT_ID, 'Кастомна послуга');
    expect(state.userStates.get(CHAT_ID)).toBe('sbrec_date');
    expect(state.pendingServiceRecord.get(CHAT_ID).service_type).toBe('Кастомна послуга');
    expect(state.pendingServiceRecord.get(CHAT_ID).custom_name).toBe('Кастомна послуга');
  });

  test('full flow creates record with performed_by and cost', async () => {
    state.userStates.set(CHAT_ID, 'sbrec_date');
    state.pendingServiceRecord.set(CHAT_ID, {
      vin: 'VIN123',
      service_type: 'Заміна оливи',
      default_cost: 1200,
      vehicle_mileage: 80000
    });
    await handlers.handleServiceRecordStep(CHAT_ID, '10.01.2026');
    await handlers.handleServiceRecordStep(CHAT_ID, '-'); // mileage -> поточний пробіг
    expect(state.pendingServiceRecord.get(CHAT_ID).mileage).toBe(80000);
    await handlers.handleServiceRecordStep(CHAT_ID, 'Іван Петренко');
    await handlers.handleServiceRecordStep(CHAT_ID, '-'); // cost -> сума каталогу
    await handlers.handleServiceRecordStep(CHAT_ID, 'Заміна оливи та фільтра');
    expect(api.createServiceRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        vehicle_id: 7,
        service_type: 'Заміна оливи',
        mileage: 80000,
        performed_by: 'Іван Петренко',
        cost: 1200,
        description: 'Заміна оливи та фільтра'
      }),
      'tok'
    );
  });
});

describe('utils', () => {
  test('escapeHtml escapes HTML special chars', () => {
    expect(escHtml('<b>&"\'</b>')).toBe('&lt;b&gt;&amp;"\'&lt;/b&gt;');
    expect(escHtml(null)).toBe('');
    expect(escHtml(123)).toBe('123');
  });

  test('createChatRateLimiter throttles per chat', () => {
    const allow = utils.createChatRateLimiter(1000);
    expect(allow(1)).toBe(true);
    expect(allow(1)).toBe(false);
    expect(allow(2)).toBe(true);
  });
});
