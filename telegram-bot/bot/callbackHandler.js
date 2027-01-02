// Обробник callback-запитів від інтерактивних кнопок
const {
  formatLicensePlate,
  getMissingFields,
  formatVehicleDataMessage,
} = require('../src/utils/vehicle');
const { createChatRateLimiter } = require('./utils');

function registerCallbackHandler(bot, deps) {
  const {
    userStates,
    vehicleData,
    pendingReminder,
    pendingServiceRecord,
    pendingMileageVin,
    pendingMileageValue,
    lastServiceBookVin,
    userManager,
    appointmentFlow,
    api: AutoServiceAPI,
    keyboards,
    getMainKeyboard,
    BotCommands,
    handleVehicleDetails,
    handleBookService,
    handleFullHistory,
    handleUpdateMileage,
    confirmMileageUpdate,
    showServiceRecords,
    showServiceRecordDetail,
    startServiceRecordCategory,
    renderServiceCategories,
    showServiceList,
    toggleCatalogService,
    finishServiceSelection,
    startCustomService,
    exportServiceBookPdf,
    handleServiceBook,
    startReminderCreation,
    handleReminderType,
    finishReminderCreation,
    requireClientCredentials,
    handleReminders,
    showAppointmentDetails,
    cancelAppointment,
    handleNotifications,
    startFillingMissingField,
    logger,
  } = deps;

  // Захист від флуда callback-запитів (мін. 300 мс між апдейтами одного чату)
  const allowCallback = createChatRateLimiter(300);

  // Обробка callback-запитів від інтерактивних кнопок
  bot.on('callback_query', async (callbackQuery) => {
    const chatId = callbackQuery.message.chat.id;
    const data = callbackQuery.data;
    const messageId = callbackQuery.message.message_id;

    try {
      // Підтверджуємо отримання callback
      await bot.answerCallbackQuery(callbackQuery.id);
      if (!allowCallback(chatId)) return;

      switch (data) {
        case 'back_to_main':
          // Скасовуємо всі активні флои (нагадування, сервісна книга, додавання авто тощо)
          userStates.delete(chatId);
          pendingReminder.delete(chatId);
          pendingServiceRecord.delete(chatId);
          pendingMileageVin.delete(chatId);
          pendingMileageValue.delete(chatId);
          vehicleData.delete(chatId);
          appointmentFlow.cancelFlow(chatId);
          const mainKeyboard = await getMainKeyboard(chatId);
          // editMessageText не підтримує reply-клавіатуру — очищаємо inline-кнопки
          // і надсилаємо головне меню окремим повідомленням
          try {
            await bot.editMessageText('🏠 Головне меню', {
              chat_id: chatId,
              message_id: messageId,
              reply_markup: { inline_keyboard: [] }
            });
          } catch (e) {
            // повідомлення могло бути видалене — не критично
          }
          await bot.sendMessage(chatId, 'Оберіть дію:', mainKeyboard);
          break;

        case 'add_vehicle':
          // Запускаємо процес додавання автомобіля з держномера
          userStates.set(chatId, 'add_vehicle_license_plate');
          await bot.editMessageText(
            '🚗 <b>Додавання автомобіля</b>\n\n' +
            'Будь ласка, введіть державний номер вашого автомобіля:\n\n' +
            '<i>Приклад: AA1234BB</i>',
            {
              chat_id: chatId,
              message_id: messageId,
              parse_mode: 'HTML',
              reply_markup: {
                inline_keyboard: [
                  [{ text: '❌ Скасувати', callback_data: 'back_to_vehicles' }]
                ]
              }
            }
          );
          break;

        case 'back_to_vehicles':
          // Очищаємо дані та стан додавання автомобіля
          if (vehicleData.has(chatId)) {
            vehicleData.delete(chatId);
          }
          if (userStates.has(chatId) && userStates.get(chatId).startsWith('add_vehicle_')) {
            userStates.delete(chatId);
          }
          // Повертаємося до списку автомобілів
          const msg = { chat: { id: chatId } };
          await BotCommands.handleMyVehicles(msg);
          break;

        case 'use_existing_vehicle_data':
          // Використовуємо існуючі дані автомобіля
          if (vehicleData.has(chatId)) {
            const carData = vehicleData.get(chatId);
            const user = await userManager.getUser(chatId);

            if (user && user.isLinkedToServer()) {
              try {
                // Додаємо автомобіль до облікового запису користувача
                await AutoServiceAPI.addVehicle({
                  vin: carData.vin,
                  make: carData.make || carData.brand,
                  model: carData.model,
                  year: carData.year,
                  color: carData.color || '',
                  mileage: carData.mileage || 0,
                  licensePlate: carData.licensePlate || carData.license_plate,
                  user_id: user.serverUserId
                }, user.getToken());

                // Очищаємо тимчасові дані та стан
                vehicleData.delete(chatId);
                userStates.delete(chatId);

                // Повідомляємо про успішне додавання
                await bot.sendMessage(chatId,
                  '✅ Автомобіль успішно додано до вашого облікового запису!',
                  await getMainKeyboard(chatId)
                );

                // Показуємо оновлений список автомобілів
                await BotCommands.handleMyVehicles({ chat: { id: chatId } });
              } catch (error) {
                logger.error('Error adding vehicle:', error);
                await bot.sendMessage(chatId,
                  '❌ Виникла помилка при додаванні автомобіля. Будь ласка, спробуйте ще раз.',
                  await getMainKeyboard(chatId)
                );
              }
            } else {
              await bot.sendMessage(chatId,
                '❌ Для додавання автомобіля необхідно авторизуватися.',
                { reply_markup: keyboards.auth.reply_markup }
              );
            }
          } else {
            await bot.sendMessage(chatId,
              '❌ Дані автомобіля не знайдено. Будь ласка, спробуйте ще раз.',
              await getMainKeyboard(chatId)
            );
          }
          break;

        case 'enter_new_vehicle_data':
          // Переходимо до введення нових даних, починаючи з VIN-коду
          if (vehicleData.has(chatId)) {
            // Зберігаємо тільки номерний знак, решту даних очищаємо
            const licensePlate = vehicleData.get(chatId).licensePlate;
            vehicleData.set(chatId, { licensePlate });

            // Переходимо до введення VIN-коду
            userStates.set(chatId, 'add_vehicle_vin');

            await bot.sendMessage(chatId,
              'Введіть VIN-код вашого автомобіля (17 символів):\n\n' +
              '<i>Приклад: WVWZZZ1KZAM123456</i>',
              {
                parse_mode: 'HTML',
                reply_markup: {
                  inline_keyboard: [[
                    { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
                  ]]
                }
              }
            );
          } else {
            await bot.sendMessage(chatId,
              '❌ Дані автомобіля не знайдено. Будь ласка, спробуйте ще раз.',
              await getMainKeyboard(chatId)
            );
          }
          break;

        case 'complete_missing_vehicle_fields':
          // Починаємо процес дозаповнення відсутніх полів
          if (vehicleData.has(chatId)) {
            const carData = vehicleData.get(chatId);
            const missing = getMissingFields(carData);

            if (missing.length === 0) {
              // Усі поля заповнені, можна додавати автомобіль
              await bot.sendMessage(chatId,
                '✅ Всі необхідні дані вже заповнені!',
                await getMainKeyboard(chatId)
              );
            } else {
              // Почнемо з першого відсутнього поля
              const firstMissing = missing[0];
              await startFillingMissingField(chatId, firstMissing, carData);
            }
          } else {
            await bot.sendMessage(chatId,
              '❌ Дані автомобіля не знайдено. Будь ласка, спробуйте ще раз.',
              await getMainKeyboard(chatId)
            );
          }
          break;

        // edit_license_plate видалено разом з OCR-функціоналом

        default:
          // Обробка вибору автомобіля зі списку знайдених
          if (data.startsWith('select_vehicle_')) {
            const vehicleIndex = parseInt(data.replace('select_vehicle_', ''));

            if (vehicleData.has(chatId)) {
              const carData = vehicleData.get(chatId);
              const foundVehicles = carData.foundVehicles;

              if (foundVehicles && foundVehicles[vehicleIndex]) {
                const selectedVehicle = foundVehicles[vehicleIndex];

                // Зберігаємо обрані дані автомобіля
                Object.assign(carData, selectedVehicle);
                delete carData.foundVehicles; // Очищаємо варіанти

                const formattedLicensePlate = formatLicensePlate(selectedVehicle.licensePlate);
                const selectedMissing = getMissingFields({
                  vin: selectedVehicle.vin || '',
                  make: selectedVehicle.make || selectedVehicle.brand || '',
                  brand: selectedVehicle.brand || '',
                  model: selectedVehicle.model || '',
                  year: selectedVehicle.year || '',
                  color: selectedVehicle.color || '',
                  mileage: selectedVehicle.mileage || 0,
                  licensePlate: selectedVehicle.licensePlate || ''
                });
                const selectedMessage = formatVehicleDataMessage({
                  vin: selectedVehicle.vin || '',
                  make: selectedVehicle.make || selectedVehicle.brand || '',
                  brand: selectedVehicle.brand || '',
                  model: selectedVehicle.model || '',
                  year: selectedVehicle.year || '',
                  color: selectedVehicle.color || '',
                  mileage: selectedVehicle.mileage || 0,
                  licensePlate: selectedVehicle.licensePlate || ''
                }, selectedMissing);

                await bot.editMessageText(
                  selectedMessage,
                  {
                    chat_id: chatId,
                    message_id: messageId,
                    parse_mode: 'HTML',
                    reply_markup: {
                      inline_keyboard: [
                        [
                          { text: '✅ Використати ці дані', callback_data: 'use_existing_vehicle_data' },
                          ...(selectedMissing.length > 0 ? [{ text: '✏️ Доповнити відсутні', callback_data: 'complete_missing_vehicle_fields' }] : []),
                          { text: '❌ Ввести нові дані', callback_data: 'enter_new_vehicle_data' }
                        ]
                      ]
                    }
                  }
                );
              } else {
                await bot.editMessageText(
                  '❌ Обраний автомобіль не знайдено. Спробуйте ще раз.',
                  {
                    chat_id: chatId,
                    message_id: messageId,
                    reply_markup: {
                      inline_keyboard: [[
                        { text: '🔙 Назад', callback_data: 'back_to_vehicles' }
                      ]]
                    }
                  }
                );
              }
            } else {
              await bot.editMessageText(
                '❌ Дані автомобіля не знайдено. Спробуйте ще раз.',
                {
                  chat_id: chatId,
                  message_id: messageId,
                  reply_markup: {
                    inline_keyboard: [[
                      { text: '🔙 Назад', callback_data: 'back_to_vehicles' }
                    ]]
                  }
                }
              );
            }
          }
          // Обробка callback-запитів для деталей автомобіля
          else if (data.startsWith('vehicle_details_')) {
            const vin = data.replace('vehicle_details_', '');
            await handleVehicleDetails(chatId, messageId, vin);
          } else if (data.startsWith('book_service_')) {
            const vin = data.replace('book_service_', '');
            await handleBookService(chatId, messageId, vin);
          } else if (data.startsWith('full_history_')) {
            const vin = data.replace('full_history_', '');
            await handleFullHistory(chatId, messageId, vin);
          }
          // Оновлення пробігу (кнопка з бота або щомісячний запит із сервера)
          else if (data.startsWith('upd_mileage_')) {
            const vin = data.replace('upd_mileage_', '');
            await handleUpdateMileage(chatId, vin);
          }
          else if (data.startsWith('mileage_confirm_')) {
            const vin = data.replace('mileage_confirm_', '');
            await confirmMileageUpdate(chatId, vin);
          }
          else if (data.startsWith('mileage_')) {
            const vin = data.replace('mileage_', '');
            await handleUpdateMileage(chatId, vin);
          }
          // Сервісна книга
          else if (data.startsWith('sb_vehicle_')) {
            const vin = data.replace('sb_vehicle_', '');
            await showServiceRecords(chatId, vin);
          }
          else if (data.startsWith('sb_rec_')) {
            const id = data.replace('sb_rec_', '');
            await showServiceRecordDetail(chatId, id);
          }
          else if (data.startsWith('sbrec_vehicle_')) {
            const vin = data.replace('sbrec_vehicle_', '');
            await startServiceRecordCategory(chatId, vin);
          }
          else if (data === 'sbrec_back_cats') {
            await renderServiceCategories(chatId, messageId);
          }
          else if (data.startsWith('sbrec_cat_')) {
            const categoryKey = data.replace('sbrec_cat_', '');
            await showServiceList(chatId, decodeURIComponent(categoryKey), messageId);
          }
          else if (data === 'sbrec_svc_done') {
            await finishServiceSelection(chatId);
          }
          else if (data.startsWith('sbrec_svc_')) {
            const serviceId = decodeURIComponent(data.replace('sbrec_svc_', ''));
            await toggleCatalogService(chatId, serviceId, messageId);
          }
          else if (data === 'sbrec_custom') {
            await startCustomService(chatId);
          }
          else if (data === 'sbrec_export_pdf') {
            await exportServiceBookPdf(chatId);
          }
          else if (data === 'back_to_service_book') {
            const vin = lastServiceBookVin.get(chatId);
            if (vin) await showServiceRecords(chatId, vin);
            else await handleServiceBook(chatId);
          }
          else if (data === 'back_to_service_book_list') {
            await handleServiceBook(chatId);
          }
          // Нагадування
          else if (data === 'rem_new') {
            await startReminderCreation(chatId);
          }
          else if (data.startsWith('rem_type_')) {
            const type = data.replace('rem_type_', '');
            await handleReminderType(chatId, type);
          }
          else if (data.startsWith('rem_veh_')) {
            const value = data.replace('rem_veh_', '');
            await finishReminderCreation(chatId, value === 'none' ? null : value);
          }
          else if (data.startsWith('rem_done_') || data.startsWith('rem_del_')) {
            const credentials = await requireClientCredentials(chatId);
            if (credentials) {
              const isDone = data.startsWith('rem_done_');
              const id = data.replace(isDone ? 'rem_done_' : 'rem_del_', '');
              try {
                if (isDone) {
                  // PUT /reminders/:id перезаписує всі поля — надсилаємо повний об'єкт
                  const all = await AutoServiceAPI.getReminders(credentials.token);
                  const r = (all || []).find((x) => String(x.id) === String(id));
                  if (r) {
                    await AutoServiceAPI.updateReminder(id, {
                      title: r.title,
                      description: r.description || null,
                      reminder_type: r.reminder_type || 'custom',
                      due_date: r.due_date || r.reminder_date || null,
                      due_mileage: r.due_mileage ?? r.mileage_threshold ?? null,
                      is_completed: 1,
                      is_recurring: r.is_recurring ? 1 : 0,
                      recurrence_interval: r.recurrence_interval || r.recurring_interval || null,
                      priority: r.priority || 'medium',
                      is_enabled: typeof r.is_enabled !== 'undefined' ? r.is_enabled : 1,
                      vehicle_vin: r.vehicle_vin || null
                    }, credentials.token);
                  }
                } else {
                  await AutoServiceAPI.deleteReminder(id, credentials.token);
                }
              } catch (e) {
                logger.error('Reminder action failed:', e);
              }
              await handleReminders(chatId);
            }
          }
          // Записи: деталі та скасування
          else if (data.startsWith('apt_view_')) {
            const id = data.replace('apt_view_', '');
            await showAppointmentDetails(chatId, id);
          }
          else if (data.startsWith('apt_cancel_')) {
            const id = data.replace('apt_cancel_', '');
            await cancelAppointment(chatId, id);
          }
          else if (data === 'apt_list') {
            const msg = { chat: { id: chatId } };
            await BotCommands.handleMyAppointments(msg);
          }
          // Сповіщення
          else if (data === 'notif_read_all' || data === 'notif_refresh') {
            const credentials = await requireClientCredentials(chatId);
            if (credentials) {
              if (data === 'notif_read_all') {
                try { await AutoServiceAPI.markAllNotificationsRead(credentials.token); } catch (e) { logger.error(e); }
              }
              await handleNotifications(chatId);
            }
          }
          break;
      }
    } catch (error) {
      logger.error('Error handling callback query:', error);
      await bot.answerCallbackQuery(callbackQuery.id, {
        text: '❌ Виникла помилка при обробці запиту',
        show_alert: true
      });
    }
  });
}

module.exports = { registerCallbackHandler };
