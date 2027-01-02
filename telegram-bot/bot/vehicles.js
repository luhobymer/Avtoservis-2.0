const moment = require('moment');
const { keyboards } = require('./keyboards');
const {
  formatLicensePlate,
  getMissingFields,
  formatVehicleDataMessage,
} = require('../src/utils/vehicle');
const { escapeHtml: esc } = require('../src/utils/html');

// Хендлери, пов'язані з автомобілями: деталі, історія, запис на ТО, пошук за номером
function createVehicleHandlers(deps) {
  const {
    bot,
    userManager,
    api: AutoServiceAPI,
    appointmentFlow,
    vehicleData,
    userStates,
    logger,
  } = deps;

  // Функція для бронювання сервісу
  async function handleBookService(chatId, messageId, vin) {
    try {
      const credentials = await userManager.getServerCredentials(chatId);
      if (!credentials) {
        await bot.editMessageText('❌ Для запису на ТО необхідно авторизуватися', {
          chat_id: chatId,
          message_id: messageId,
          reply_markup: {
            inline_keyboard: [[
              { text: '🔑 Авторизуватися', callback_data: 'login' }
            ]]
          }
        });
        return;
      }

      // Запускаємо потік запису на ТО з вказаним VIN
      await appointmentFlow.startFlow(chatId, vin);

      // Видаляємо повідомлення з деталями автомобіля
      await bot.deleteMessage(chatId, messageId);
    } catch (error) {
      logger.error('Error in handleBookService:', error);
      await bot.editMessageText('❌ Помилка при спробі запису на ТО', {
        chat_id: chatId,
        message_id: messageId,
        reply_markup: {
          inline_keyboard: [[
            { text: '⬅️ Назад', callback_data: `vehicle_details_${vin}` }
          ]]
        }
      });
    }
  }

  // Функція для показу повної історії обслуговування
  async function handleFullHistory(chatId, messageId, vin) {
    try {
      const credentials = await userManager.getServerCredentials(chatId);
      const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
      const vehicle = vehicles.find(v => v.vin === vin);

      if (!vehicle) {
        await bot.editMessageText('❌ Автомобіль не знайдено', {
          chat_id: chatId,
          message_id: messageId
        });
        return;
      }

      let message = `📊 <b>Повна історія обслуговування</b>\n\n`;
      message += `🚗 <b>Автомобіль:</b> ${esc(vehicle.make)} ${esc(vehicle.model)} (${esc(vehicle.year)})\n`;
      message += `📋 <b>VIN:</b> <code>${esc(vehicle.vin)}</code>\n\n`;

      if (vehicle.service_history && vehicle.service_history.length > 0) {
        message += '🔧 <b>Історія обслуговування:</b>\n\n';
        vehicle.service_history.forEach((service, index) => {
          message += `<b>${index + 1}.</b> ${moment(service.service_date).format('DD.MM.YYYY')}\n`;
          message += `   📝 ${esc(service.description)}\n`;
          if (service.cost) {
            message += `   💰 Вартість: ${esc(service.cost)} грн\n`;
          }
          if (service.mileage) {
            message += `   🛣️ Пробіг: ${service.mileage.toLocaleString()} км\n`;
          }
          if (service.notes) {
            message += `   📋 Примітки: ${esc(service.notes)}\n`;
          }
          message += '\n';
        });
      } else {
        message += '📝 Історія обслуговування відсутня\n\n';
        message += '💡 <b>Рекомендація:</b> Регулярне технічне обслуговування допоможе підтримати ваш автомобіль у відмінному стані.';
      }

      const inlineKeyboard = [
        [{ text: '📋 Записатися на ТО', callback_data: `book_service_${vin}` }],
        [{ text: '⬅️ Назад до деталей', callback_data: `vehicle_details_${vin}` }],
        [{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]
      ];

      await bot.editMessageText(message, {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
    } catch (error) {
      logger.error('Error in handleFullHistory:', error);
      await bot.editMessageText('❌ Помилка при отриманні історії обслуговування', {
        chat_id: chatId,
        message_id: messageId
      });
    }
  }

  // Функція для показу деталей автомобіля
  async function handleVehicleDetails(chatId, messageId, vin) {
    try {
      const credentials = await userManager.getServerCredentials(chatId);
      const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
      const vehicle = vehicles.find(v => v.vin === vin);

      if (!vehicle) {
        await bot.editMessageText('❌ Автомобіль не знайдено', {
          chat_id: chatId,
          message_id: messageId
        });
        return;
      }

      let message = `🚗 <b>${esc(vehicle.make)} ${esc(vehicle.model)}</b> (${esc(vehicle.year)})\n\n`;
      message += `📋 <b>VIN:</b> <code>${esc(vehicle.vin)}</code>\n`;
      message += `🎨 <b>Колір:</b> ${esc(vehicle.color || 'не вказано')}\n`;
      if (vehicle.mileage) {
        message += `🛣️ <b>Пробіг:</b> ${vehicle.mileage.toLocaleString()} км\n`;
      }
      message += '\n';

      // Показуємо активні записи
      if (vehicle.appointments && vehicle.appointments.length > 0) {
        const activeAppointments = vehicle.appointments.filter(apt => apt.status === 'pending' || apt.status === 'confirmed');
        if (activeAppointments.length > 0) {
          message += '📅 <b>Активні записи:</b>\n';
          activeAppointments.forEach(apt => {
            message += `• ${moment(apt.scheduled_time).format('DD.MM.YYYY HH:mm')} - ${esc(apt.services?.name || 'Обслуговування')}\n`;
          });
          message += '\n';
        }
      }

      // Показуємо історію обслуговування
      if (vehicle.service_history && vehicle.service_history.length > 0) {
        message += '🔧 <b>Історія обслуговування:</b>\n';
        vehicle.service_history.slice(0, 3).forEach(service => {
          message += `• ${moment(service.service_date).format('DD.MM.YYYY')} - ${esc(service.description)}\n`;
          if (service.cost) message += `  💰 ${esc(service.cost)} грн\n`;
        });
        if (vehicle.service_history.length > 3) {
          message += `... та ще ${vehicle.service_history.length - 3} записів\n`;
        }
      }

      const inlineKeyboard = [
        [{ text: '📋 Записатися на ТО', callback_data: `book_service_${vin}` }],
        [{ text: '📊 Повна історія', callback_data: `full_history_${vin}` }],
        [{ text: '⬅️ Назад до списку', callback_data: 'back_to_vehicles' }]
      ];

      await bot.editMessageText(message, {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
    } catch (error) {
      logger.error('Error in handleVehicleDetails:', error);
      await bot.editMessageText('❌ Помилка при отриманні деталей автомобіля', {
        chat_id: chatId,
        message_id: messageId
      });
    }
  }

  // Функція для пошуку інформації про автомобіль за номерним знаком
  async function searchVehicleByLicensePlate(chatId, licensePlate, waitingMessageId = null) {
    try {
      const linked = await userManager.isUserLinked(chatId);
      const user = linked ? await userManager.getUser(chatId) : null;
      if (!user || !user.isLinkedToServer()) {
        // Видаляємо повідомлення про очікування якщо воно є
        if (waitingMessageId) {
          try {
            await bot.deleteMessage(chatId, waitingMessageId);
          } catch (error) {
            console.error('Помилка при видаленні повідомлення про очікування:', error);
          }
        }
        await bot.sendMessage(chatId, '❌ Для пошуку автомобіля необхідно авторизуватися.', keyboards.auth);
        return;
      }
      // Спочатку спробуємо знайти автомобіль у нашій базі даних
      try {
        const vehicle = await AutoServiceAPI.getVehicleByLicensePlate(licensePlate);
        if (vehicle) {
          // Коректно визначаємо поле держномера з відповіді API (snake_case або camelCase)
          const plateFromDb = vehicle.license_plate || vehicle.licensePlate || vehicle.registration_number || '';
          // Форматуємо номер для кращого відображення (AA 1234 BB)
          const formattedLicensePlate = formatLicensePlate(plateFromDb);
          // Видаляємо повідомлення про очікування якщо воно є
          if (waitingMessageId) {
            try {
              await bot.deleteMessage(chatId, waitingMessageId);
            } catch (error) {
              console.error('Помилка при видаленні повідомлення про очікування:', error);
            }
          }

          // Автомобіль знайдено в нашій базі даних
          // Підготуємо дані та визначимо відсутні
          const availableData = {
            vin: vehicle.vin || '',
            make: vehicle.brand || vehicle.make || '', // Пріоритет brand з сервера
            model: vehicle.model || '',
            year: vehicle.year || '',
            color: vehicle.color || '', // Зберігаємо для відображення, хоча в БД немає
            mileage: vehicle.mileage || 0,
            licensePlate: plateFromDb
          };
          const missingFields = getMissingFields(availableData);
          const message = formatVehicleDataMessage(availableData, missingFields);

          // Показуємо спочатку знайдені дані, а тоді список відсутніх
          await bot.sendMessage(chatId,
            message,
            {
              parse_mode: 'HTML',
              reply_markup: {
                inline_keyboard: [
                  [
                    { text: '✅ Використати ці дані', callback_data: 'use_existing_vehicle_data' },
                    ...(missingFields.length > 0 ? [{ text: '✏️ Доповнити відсутні', callback_data: 'complete_missing_vehicle_fields' }] : []),
                    { text: '❌ Ввести нові дані', callback_data: 'enter_new_vehicle_data' }
                  ]
                ]
              }
            }
          );

          // Зберігаємо дані автомобіля у внутрішній стан у форматі, який потрібен для нашої БД Supabase
          if (!vehicleData.has(chatId)) {
            vehicleData.set(chatId, {});
          }
          const carData = vehicleData.get(chatId);
          Object.assign(carData, availableData);

          return;
        }
      } catch (error) {
        console.error('Error searching vehicle in database:', error);
        // Продовжуємо пошук у локальному CSV, якщо не знайдено в нашій базі
      }
      const registryVehicle = await AutoServiceAPI.getVehicleRegistryByLicensePlate(licensePlate);
      if (registryVehicle) {
        const registryPlate =
          registryVehicle.n_reg_new ||
          registryVehicle.license_plate_normalized ||
          licensePlate;
        const availableData = {
          vin: registryVehicle.vin || '',
          make: registryVehicle.brand || registryVehicle.make || '',
          model: registryVehicle.model || '',
          year: registryVehicle.make_year || '',
          color: registryVehicle.color || '',
          mileage: 0,
          licensePlate: registryPlate
        };
        const missingFields = getMissingFields(availableData);
        const message = formatVehicleDataMessage(availableData, missingFields);

        if (waitingMessageId) {
          try {
            await bot.deleteMessage(chatId, waitingMessageId);
          } catch (error) {
            console.error('Помилка при видаленні повідомлення про очікування:', error);
          }
        }

        await bot.sendMessage(chatId, message, {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✅ Використати ці дані', callback_data: 'use_existing_vehicle_data' },
                ...(missingFields.length > 0 ? [{ text: '✏️ Доповнити відсутні', callback_data: 'complete_missing_vehicle_fields' }] : []),
                { text: '❌ Ввести нові дані', callback_data: 'enter_new_vehicle_data' }
              ]
            ]
          }
        });

        if (!vehicleData.has(chatId)) {
          vehicleData.set(chatId, {});
        }
        const carData = vehicleData.get(chatId);
        Object.assign(carData, availableData);
        return;
      }
      // Якщо через API нічого не знайдено, пропонуємо ввести дані вручну

      // Якщо не знайдено ніде, переходимо до введення VIN-коду
      userStates.set(chatId, 'add_vehicle_vin');
      // Видаляємо повідомлення про очікування якщо воно є
      if (waitingMessageId) {
        try {
          await bot.deleteMessage(chatId, waitingMessageId);
        } catch (error) {
          console.error('Помилка при видаленні повідомлення про очікування:', error);
        }
      }
      await bot.sendMessage(chatId,
        `✅ Держномер: <b>${esc(formatLicensePlate(licensePlate))}</b>\n\n` +
        'Автомобіль не знайдено в базі. Тепер введіть VIN-код вашого автомобіля (17 символів):\n\n' +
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
    } catch (error) {
      console.error('Error in searchVehicleByLicensePlate:', error);
      // Видаляємо повідомлення про очікування якщо воно є
      if (waitingMessageId) {
        try {
          await bot.deleteMessage(chatId, waitingMessageId);
        } catch (e) {
          console.error('Помилка при видаленні повідомлення про очікування у catch:', e);
        }
      }
      await bot.sendMessage(chatId, '❌ Виникла помилка при пошуку автомобіля. Спробуйте ще раз.');
    }
  }

  // Допоміжна функція для старту заповнення відсутнього поля
  async function startFillingMissingField(chatId, field, carData = {}) {
    let prompt = '';
    let example = '';
    switch (field) {
      case 'vin':
        prompt = 'Введіть VIN-код вашого автомобіля (17 символів)';
        example = 'Приклад: WVWZZZ1KZAM123456';
        userStates.set(chatId, 'add_vehicle_vin');
        break;
      case 'make':
        prompt = 'Введіть марку автомобіля';
        example = 'Приклад: Volkswagen';
        userStates.set(chatId, 'add_vehicle_make');
        break;
      case 'model':
        prompt = 'Введіть модель автомобіля';
        example = 'Приклад: Golf';
        userStates.set(chatId, 'add_vehicle_model');
        break;
      case 'year':
        prompt = 'Введіть рік випуску автомобіля (4 цифри)';
        example = 'Приклад: 2015';
        userStates.set(chatId, 'add_vehicle_year');
        break;
      case 'licensePlate':
        prompt = 'Введіть державний номер автомобіля';
        example = 'Приклад: AA1234BB';
        userStates.set(chatId, 'add_vehicle_license_plate');
        break;
      case 'color':
        prompt = 'Введіть колір автомобіля';
        example = 'Приклад: Сірий';
        userStates.set(chatId, 'add_vehicle_color');
        break;
      case 'mileage':
        prompt = 'Введіть поточний пробіг (км)';
        example = 'Приклад: 125000';
        userStates.set(chatId, 'add_vehicle_mileage');
        break;
      default:
        prompt = 'Введіть значення';
        userStates.set(chatId, `add_vehicle_${field}`);
    }

    await bot.sendMessage(chatId,
      `${prompt}:\n\n<i>${example}</i>`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_vehicles' }]]
        }
      }
    );
  }

  return {
    handleBookService,
    handleFullHistory,
    handleVehicleDetails,
    searchVehicleByLicensePlate,
    startFillingMissingField
  };
}

module.exports = { createVehicleHandlers };
