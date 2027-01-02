// Хендлери авторизації та реєстрації (логін, реєстрація, контакт, processRegistration)
const { keyboards } = require('./keyboards');
const { CLIENT_ONLY_MESSAGE, isClientRole, normalizePhone } = require('./utils');
const { escapeHtml: esc } = require('../src/utils/html');

function createAuthHandlers(deps) {
  const {
    bot,
    userManager,
    api: AutoServiceAPI,
    getMainKeyboard,
    userStates,
    logger,
  } = deps;

  // Прив'язка Telegram-чату на сервері після логіну (не блокуюче)
  async function linkTelegramToServer(chatId, token) {
    try {
      await AutoServiceAPI.linkTelegram(chatId, token);
    } catch (e) {
      logger.warn('Не вдалося прив\'язати Telegram на сервері:', e.response?.data || e.message);
    }
  }

  // Функція для обробки авторизації
  async function handleLogin(msg) {
    const chatId = msg.chat.id;

    // Встановлюємо стан користувача як 'login'
    userStates.set(chatId, 'login');

    // Запитуємо номер телефону через кнопку
    const requestPhoneKeyboard = {
      reply_markup: {
        keyboard: [[
          {
            text: '📱 Надіслати номер телефону',
            request_contact: true
          }
        ], ['❌ Скасувати']],
        resize_keyboard: true,
        one_time_keyboard: true
      }
    };

    await bot.sendMessage(chatId,
      '🔑 Для авторизації, будь ласка, надайте доступ до вашого номера телефону.\n\n' +
      'Натисніть кнопку "📱 Надіслати номер телефону" нижче.',
      requestPhoneKeyboard);
  }

  // Функція для обробки реєстрації
  async function handleRegistration(msg) {
    const chatId = msg.chat.id;
    userStates.set(chatId, 'register');
    const requestPhoneKeyboard = {
      reply_markup: {
        keyboard: [[
          {
            text: '📱 Надіслати номер телефону',
            request_contact: true
          }
        ], ['❌ Скасувати']],
        resize_keyboard: true,
        one_time_keyboard: true
      }
    };
    await bot.sendMessage(chatId,
      '📝 Для реєстрації, будь ласка, надайте доступ до вашого номера телефону.\n\n' +
      'Натисніть кнопку "📱 Надіслати номер телефону" нижче.\n\n' +
      'Після цього вам потрібно буде заповнити додаткову інформацію на сайті або в мобільному додатку.',
      requestPhoneKeyboard);
  }

  async function processRegistration(chatId, userData) {
    const phone = userData.phone;
    try {
      try {
        console.log('[Bot] Перевірка існування користувача перед реєстрацією:', phone);
        const loginResponse = await AutoServiceAPI.loginUser({ phone });

        console.log('[Bot] Користувач вже існує, спроба автоматичного входу:', phone);

        const isLoginSuccess = loginResponse && (loginResponse.success === true || loginResponse.status === 'success');
        const loginToken = loginResponse.token || loginResponse.access_token;
        const loginUser = loginResponse.user;

        if (isLoginSuccess && loginToken && loginUser) {
          if (!isClientRole(loginUser.role)) {
            await bot.sendMessage(chatId, CLIENT_ONLY_MESSAGE, keyboards.auth);
            return;
          }
          await userManager.linkUserToServer(chatId, loginUser.id, loginToken, undefined, loginUser.role || userData.role);
          linkTelegramToServer(chatId, loginToken);
          await bot.sendMessage(chatId, '✅ Ви успішно авторизовані!', await getMainKeyboard(chatId));
          return;
        } else {
          await bot.sendMessage(chatId, '⚠️ Цей номер телефону вже зареєстрований. Спробуйте авторизуватися.', keyboards.auth);
          return;
        }
      } catch (loginError) {
        if (loginError.response?.status !== 404 && loginError.response?.data?.code !== 'USER_NOT_FOUND') {
          console.log('[Bot] Помилка при перевірці існування користувача:', loginError.message);
        } else {
          console.log('[Bot] Користувач не знайдений, продовжуємо реєстрацію');
        }
      }

      const response = await AutoServiceAPI.registerUser(userData);
      console.log('[Bot] Registration response:', JSON.stringify(response, null, 2));

      if (response && (response.success === true || response.status === 'success')) {
        try {
          const loginResponse = await AutoServiceAPI.loginUser({ phone });
          console.log('[Bot] Auto-login after registration response:', JSON.stringify(loginResponse, null, 2));

          const isLoginSuccess = loginResponse && (loginResponse.success === true || loginResponse.status === 'success');
          const loginToken = loginResponse.token || loginResponse.access_token;
          const loginUser = loginResponse.user;

          console.log('[Bot] Auto-login response analysis:', {
            hasResponse: !!loginResponse,
            success: loginResponse?.success,
            status: loginResponse?.status,
            hasToken: !!loginToken,
            hasUser: !!loginUser,
            isLoginSuccess
          });

          if (isLoginSuccess && loginToken && loginUser) {
            console.log('[Bot] Auto-linking user after registration:', { chatId, userId: loginUser.id, hasToken: !!loginToken });
            if (!isClientRole(loginUser.role)) {
              await bot.sendMessage(chatId, CLIENT_ONLY_MESSAGE, keyboards.auth);
              return;
            }
            await userManager.linkUserToServer(chatId, loginUser.id, loginToken, undefined, loginUser.role || userData.role);
            linkTelegramToServer(chatId, loginToken);

            const savedUser = await userManager.getUser(chatId);
            console.log('[Bot] User data after auto-linking:', savedUser ? 'saved successfully' : 'failed to save');

            await bot.sendMessage(chatId, '✅ Ви успішно зареєстровані та авторизовані!', await getMainKeyboard(chatId));
          } else {
            console.log('[Bot] Auto-login failed - missing data:', { isLoginSuccess, hasToken: !!loginToken, hasUser: !!loginUser });
            await bot.sendMessage(chatId, '✅ Реєстрація успішна! Але не вдалося автоматично авторизуватися. Спробуйте увійти вручну.', keyboards.auth);
          }
        } catch (loginError) {
          logger.error('Помилка автоматичного входу після реєстрації:', loginError);
          console.error('[Bot] Auto-login error details:', loginError.response?.data || loginError.message);
          await bot.sendMessage(chatId, '✅ Реєстрація успішна! Але не вдалося автоматично авторизуватися. Спробуйте увійти вручну.', keyboards.auth);
        }
      } else {
        await bot.sendMessage(chatId, '❌ Не вдалося зареєструватися. Можливо, цей номер телефону вже зареєстрований.');
      }
    } catch (error) {
      console.log('[Bot] Детальна інформація про помилку реєстрації:', {
        status: error.response?.status,
        code: error.response?.data?.code,
        message: error.response?.data?.message,
        details: error.response?.data?.details
      });

      if (error.response && error.response.status === 409) {
        try {
          console.log('[Bot] Спроба автоматичного входу для вже зареєстрованого номера:', phone);
          const loginResponse = await AutoServiceAPI.loginUser({ phone });

          const isLoginSuccess = loginResponse && (loginResponse.success === true || loginResponse.status === 'success');
          const loginToken = loginResponse.token || loginResponse.access_token;
          const loginUser = loginResponse.user;

          if (isLoginSuccess && loginToken && loginUser) {
            if (!isClientRole(loginUser.role)) {
              await bot.sendMessage(chatId, CLIENT_ONLY_MESSAGE, keyboards.auth);
              return;
            }
            await userManager.linkUserToServer(chatId, loginUser.id, loginToken, undefined, loginUser.role || userData.role);
            linkTelegramToServer(chatId, loginToken);
            await bot.sendMessage(chatId, '✅ Ви успішно авторизовані!', await getMainKeyboard(chatId));
            return;
          }
        } catch (loginError) {
          console.error('[Bot] Помилка автоматичного входу для вже зареєстрованого номера:', loginError.message);
        }

        await bot.sendMessage(chatId, '⚠️ Цей номер телефону вже зареєстрований. Спробуйте авторизуватися.', keyboards.auth);
      } else if (error.response?.data?.code === 'PHONE_EXISTS') {
        try {
          console.log('[Bot] Спроба автоматичного входу для вже зареєстрованого номера (PHONE_EXISTS):', phone);
          const loginResponse = await AutoServiceAPI.loginUser({ phone });

          const isLoginSuccess = loginResponse && (loginResponse.success === true || loginResponse.status === 'success');
          const loginToken = loginResponse.token || loginResponse.access_token;
          const loginUser = loginResponse.user;

          if (isLoginSuccess && loginToken && loginUser) {
            if (!isClientRole(loginUser.role)) {
              await bot.sendMessage(chatId, CLIENT_ONLY_MESSAGE, keyboards.auth);
              return;
            }
            await userManager.linkUserToServer(chatId, loginUser.id, loginToken, undefined, loginUser.role || userData.role);
            linkTelegramToServer(chatId, loginToken);
            await bot.sendMessage(chatId, '✅ Ви успішно авторизовані!', await getMainKeyboard(chatId));
            return;
          }
        } catch (loginError) {
          console.error('[Bot] Помилка автоматичного входу для вже зареєстрованого номера (PHONE_EXISTS):', loginError.message);
        }

        await bot.sendMessage(chatId, '⚠️ Цей номер телефону вже зареєстрований. Спробуйте авторизуватися.', keyboards.auth);
      } else if (error.response?.data?.details) {
        await bot.sendMessage(chatId, `❌ Помилка реєстрації: ${esc(error.response.data.details)}`, keyboards.auth);
      } else if (error.response?.data?.message) {
        await bot.sendMessage(chatId, `❌ Помилка реєстрації: ${esc(error.response.data.message)}`, keyboards.auth);
      } else {
        logger.error('Помилка реєстрації:', error);
        await bot.sendMessage(chatId, '❌ Помилка реєстрації. Будь ласка, спробуйте пізніше.', keyboards.auth);
      }
    }
  }

  // Обробка контактів для авторизації та реєстрації
  function registerContactHandler() {
    bot.on('contact', async (msg) => {
      try {
        const chatId = msg.chat.id;
        const phone = normalizePhone(msg.contact.phone_number);

        // Сервер приймає лише українські номери — перевіряємо до виклику API,
        // щоб користувач не бачив сирого "Невірний формат телефону" з бекенду
        if (!/^\+380\d{9}$/.test(phone)) {
          console.log(`[Bot] Відхилено контакт із неподдержуваним номером: ${phone}`);
          await bot.sendMessage(
            chatId,
            '❌ Бот працює лише з українськими номерами телефонів у форматі +380XXXXXXXXX.\n\n' +
            'Перевірте, що в Telegram вказано коректний український номер, і спробуйте ще раз.',
            keyboards.auth
          );
          userStates.delete(chatId);
          return;
        }

        const state = userStates.get(chatId) || 'login';
        if (state === 'register') {
          // Бот лише для клієнтів — роль завжди client, без вибору
          const userData = {
            phone,
            firstName: msg.from.first_name,
            lastName: msg.from.last_name,
            username: msg.from.username,
            role: 'client'
          };
          try {
            await processRegistration(chatId, userData);
          } finally {
            userStates.delete(chatId);
          }
          return;
        } else {
          // Авторизація існуючого користувача
          try {
            const response = await AutoServiceAPI.loginUser({ phone });

            console.log('[Bot] Login response:', JSON.stringify(response, null, 2));

            // Перевіряємо різні формати відповіді від сервера
            const isSuccess = response && (response.success === true || response.status === 'success');
            const token = response.token || response.access_token;
            const user = response.user;

            console.log('[Bot] Login response analysis:', {
              hasResponse: !!response,
              success: response?.success,
              status: response?.status,
              hasToken: !!token,
              hasUser: !!user,
              isSuccess
            });

            if (isSuccess && token && user) {
              if (!isClientRole(user.role)) {
                await bot.sendMessage(chatId, CLIENT_ONLY_MESSAGE, keyboards.auth);
                return;
              }
              console.log('[Bot] Linking user to server:', { chatId, userId: user.id, hasToken: !!token });
              await userManager.linkUserToServer(chatId, user.id, token, undefined, user.role);
              linkTelegramToServer(chatId, token);

              // Перевіряємо, чи дані збереглися
              const savedUser = await userManager.getUser(chatId);
              console.log('[Bot] User data after linking:', savedUser ? 'saved successfully' : 'failed to save');

              await bot.sendMessage(chatId, '✅ Ви успішно авторизовані!', await getMainKeyboard(chatId));
            } else {
              console.log('[Bot] Login failed - missing data or unsuccessful response');
              await bot.sendMessage(chatId,
                '❌ Не вдалося авторизуватися. Можливо, ваш номер телефону не зареєстрований в системі.', keyboards.auth);
            }
          } catch (error) {
            console.log('[Bot] Детальна інформація про помилку авторизації:', {
              status: error.response?.status,
              code: error.response?.data?.code,
              message: error.response?.data?.message,
              details: error.response?.data?.details
            });

            if (error.response && error.response.status === 404) {
              // Пропонуємо користувачу зареєструватися
              userStates.set(chatId, 'register');
              await bot.sendMessage(chatId,
                '⚠️ Користувача з таким номером телефону не знайдено. Бажаєте зареєструватися?', {
                  reply_markup: {
                    keyboard: [
                      [{
                        text: '📱 Зареєструватися з цим номером',
                        request_contact: true
                      }],
                      ['❌ Скасувати']
                    ],
                    resize_keyboard: true,
                    one_time_keyboard: true
                  }
                });
            } else if (error.response?.data?.code === 'USER_NOT_FOUND') {
              // Пропонуємо користувачу зареєструватися
              userStates.set(chatId, 'register');
              await bot.sendMessage(chatId,
                '⚠️ Користувача з таким номером телефону не знайдено. Бажаєте зареєструватися?', {
                  reply_markup: {
                    keyboard: [
                      [{
                        text: '📱 Зареєструватися з цим номером',
                        request_contact: true
                      }],
                      ['❌ Скасувати']
                    ],
                    resize_keyboard: true,
                    one_time_keyboard: true
                  }
                });
            } else if (error.response?.data?.details) {
              await bot.sendMessage(chatId, `❌ Помилка авторизації: ${esc(error.response.data.details)}`, keyboards.auth);
            } else if (error.response?.data?.message) {
              await bot.sendMessage(chatId, `❌ Помилка авторизації: ${esc(error.response.data.message)}`, keyboards.auth);
            } else {
              logger.error('Помилка авторизації:', error);
              await bot.sendMessage(chatId,
                '❌ Помилка авторизації. Будь ласка, спробуйте пізніше.', keyboards.auth);
            }
          }
        }
      } catch (error) {
        logger.error('Error in contact handler:', {
          error: error.message,
          stack: error.stack,
          chatId: msg?.chat?.id,
          phone: msg?.contact?.phone_number
        });
        console.error('Contact handler error:', error);
        await bot.sendMessage(msg.chat.id, '❌ Виникла помилка. Спробуйте пізніше.', keyboards.auth);
      } finally {
        const state = userStates.get(msg.chat.id);
        if (state !== 'register_role') {
          userStates.delete(msg.chat.id);
        }
      }
    });
  }

  return {
    handleLogin,
    handleRegistration,
    processRegistration,
    linkTelegramToServer,
    registerContactHandler
  };
}

module.exports = { createAuthHandlers };
