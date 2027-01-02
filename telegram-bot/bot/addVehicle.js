// Багатокроковий флоу додавання автомобіля
const { keyboards } = require('./keyboards');
const { formatLicensePlate } = require('../src/utils/vehicle');
const { escapeHtml: esc } = require('../src/utils/html');

function createAddVehicleHandlers(deps) {
  const {
    bot,
    userManager,
    api: AutoServiceAPI,
    getMainKeyboard,
    vehicleData,
    userStates,
    searchVehicleByLicensePlate,
  } = deps;

  // Функція для обробки процесу додавання автомобіля
  async function handleAddVehicleFlow(chatId, text, state) {
    try {
      // isUserLinked сам відновлює сесію з сервера за потреби
      const linked = await userManager.isUserLinked(chatId);
      const user = linked ? await userManager.getUser(chatId) : null;
      if (!user || !user.isLinkedToServer()) {
        await bot.sendMessage(chatId, '❌ Для додавання автомобіля необхідно авторизуватися.', keyboards.auth);
        userStates.delete(chatId);
        return;
      }

      // Отримуємо або створюємо об'єкт для зберігання даних автомобіля
      if (!vehicleData.has(chatId)) {
        vehicleData.set(chatId, {});
      }
      const carData = vehicleData.get(chatId);

      // Обробка різних етапів додавання автомобіля
      switch (state) {
        // edit_license_plate (введення) видалено разом з OCR-функціоналом
        case 'add_vehicle_license_plate':
          // Валідація держномера (формат: AA1234BB)
          const licensePlateRegex = /^[А-ЯІЇЄҐA-Z]{2}\d{4}[А-ЯІЇЄҐA-Z]{2}$/i;
          if (!licensePlateRegex.test(text.replace(/\s/g, ''))) {
            await bot.sendMessage(chatId, '❌ Неправильний формат держномера. Введіть у форматі AA1234BB:');
            return;
          }

          // Зберігаємо держномер і шукаємо інформацію про автомобіль
          carData.licensePlate = text.replace(/\s/g, '').toUpperCase();

          // Спробуємо знайти інформацію про автомобіль за номерним знаком з повідомленням очікування
          try {
            const waitingMessage = await bot.sendMessage(chatId, '🔍 Шукаю інформацію про автомобіль...\n\n⏳ Будь ласка, зачекайте...');
            await searchVehicleByLicensePlate(chatId, carData.licensePlate, waitingMessage.message_id);
          } catch (e) {
            await searchVehicleByLicensePlate(chatId, carData.licensePlate);
          }
          break;

        case 'add_vehicle_vin':
          // Валідація VIN-коду
          if (text.length !== 17) {
            await bot.sendMessage(chatId, '❌ VIN-код повинен містити рівно 17 символів. Спробуйте ще раз:');
            return;
          }

          // Зберігаємо VIN і переходимо до наступного кроку
          carData.vin = text.toUpperCase();
          userStates.set(chatId, 'add_vehicle_make');

          await bot.sendMessage(chatId,
            '✅ VIN-код прийнято!\n\n' +
            'Тепер введіть марку автомобіля (наприклад, Toyota, BMW, Audi):',
            {
              reply_markup: {
                inline_keyboard: [[
                  { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
                ]]
              }
            }
          );
          break;

        case 'add_vehicle_make':
          // Зберігаємо марку і переходимо до моделі
          carData.make = text;
          userStates.set(chatId, 'add_vehicle_model');

          await bot.sendMessage(chatId,
            `✅ Марка: ${text}\n\n` +
            'Тепер введіть модель автомобіля:',
            {
              reply_markup: {
                inline_keyboard: [[
                  { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
                ]]
              }
            }
          );
          break;

        case 'add_vehicle_model':
          // Зберігаємо модель і переходимо до року
          carData.model = text;
          userStates.set(chatId, 'add_vehicle_year');

          await bot.sendMessage(chatId,
            `✅ Модель: ${text}\n\n` +
            'Тепер введіть рік випуску автомобіля (наприклад, 2018):',
            {
              reply_markup: {
                inline_keyboard: [[
                  { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
                ]]
              }
            }
          );
          break;

        case 'add_vehicle_year':
          // Валідація року
          const year = parseInt(text);
          const currentYear = new Date().getFullYear();

          if (isNaN(year) || year < 1900 || year > currentYear) {
            await bot.sendMessage(chatId,
              `❌ Будь ласка, введіть коректний рік випуску (від 1900 до ${currentYear}):`
            );
            return;
          }

          // Зберігаємо рік і переходимо до кольору
          carData.year = year;
          userStates.set(chatId, 'add_vehicle_color');

          await bot.sendMessage(chatId,
            `✅ Рік випуску: ${year}\n\n` +
            'Тепер введіть колір автомобіля:',
            {
              reply_markup: {
                inline_keyboard: [[
                  { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
                ]]
              }
            }
          );
          break;

        case 'add_vehicle_color':
          // Зберігаємо колір і переходимо до пробігу
          carData.color = text;
          userStates.set(chatId, 'add_vehicle_mileage');

          await bot.sendMessage(chatId,
            `✅ Колір: ${text}\n\n` +
            'Тепер введіть поточний пробіг автомобіля (в кілометрах):',
            {
              reply_markup: {
                inline_keyboard: [[
                  { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
                ]]
              }
            }
          );
          break;

        case 'add_vehicle_mileage':
          // Валідація пробігу
          const mileage = parseInt(text);

          if (isNaN(mileage) || mileage < 0 || mileage > 1000000) {
            await bot.sendMessage(chatId,
              '❌ Будь ласка, введіть коректний пробіг (від 0 до 1 000 000 км):'
            );
            return;
          }

          // Зберігаємо пробіг і завершуємо додавання автомобіля
          carData.mileage = mileage;

          // Відправляємо запит на додавання автомобіля
          try {
            const token = user.getToken();

            // Мапимо поля згідно з очікуваннями серверного контролера (Telegram API)
            const vehicleForServer = {
              vin: carData.vin,
              make: carData.make || carData.brand, // використовуємо make, контролер очікує make
              model: carData.model,
              year: carData.year,
              color: carData.color, // сервер зберігає color
              mileage: carData.mileage,
              licensePlate: carData.licensePlate || carData.license_plate, // контролер очікує licensePlate
              user_id: user.serverUserId // обов'язковий для Telegram API
            };

            const result = await AutoServiceAPI.addVehicle(vehicleForServer, token);

            // Очищаємо дані та стан
            vehicleData.delete(chatId);
            userStates.delete(chatId);

            // Відправляємо повідомлення про успішне додавання
            await bot.sendMessage(chatId,
              '✅ Автомобіль успішно додано!\n\n' +
              `🚗 ${esc((carData.make || carData.brand) ?? '')} ${esc(carData.model || '')} ${carData.year ? `(${carData.year})` : ''}\n` +
              `🚙 Держномер: <b>${esc(formatLicensePlate(carData.licensePlate || carData.license_plate || ''))}</b>\n` +
              (carData.vin ? `🔢 VIN: ${esc(carData.vin)}\n` : '') +
              (carData.color ? `🎨 Колір: ${esc(carData.color)}\n` : '') +
              (carData.mileage ? `📊 Пробіг: ${carData.mileage} км` : ''),
              {
                parse_mode: 'HTML',
                reply_markup: {
                  inline_keyboard: [
                    [{ text: '📋 Переглянути мої автомобілі', callback_data: 'my_vehicles' }],
                    [{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]
                  ]
                }
              }
            );
          } catch (error) {
            console.error('Error adding vehicle:', error);
            await bot.sendMessage(chatId,
              '❌ Помилка при додаванні автомобіля. ' +
              (error.response?.data?.message || 'Спробуйте пізніше.'),
              await getMainKeyboard(chatId)
            );

            // Очищаємо дані та стан
            vehicleData.delete(chatId);
            userStates.delete(chatId);
          }
          break;
      }
    } catch (error) {
      console.error('Error in handleAddVehicleFlow:', error);
      await bot.sendMessage(chatId, '❌ Виникла помилка. Спробуйте пізніше.', await getMainKeyboard(chatId));

      // Очищаємо дані та стан
      vehicleData.delete(chatId);
      userStates.delete(chatId);
    }
  }

  return { handleAddVehicleFlow };
}

module.exports = { createAddVehicleHandlers };
