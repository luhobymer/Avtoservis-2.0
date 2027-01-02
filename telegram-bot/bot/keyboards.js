// Клавіатури
const keyboards = {
  main: {
    reply_markup: {
      keyboard: [
        ['📋 Мої записи', '🚗 Мої авто'],
        ['➕ Додати авто'],
        ['📞 Контакти'],
        ['⚙️ Профіль']
      ],
      resize_keyboard: true
    }
  },

  auth: {
    reply_markup: {
      keyboard: [
        ['🔑 Увійти', '📝 Зареєструватися'],
        ['📞 Контакти']
      ],
      resize_keyboard: true
    }
  },

  profile: {
    reply_markup: {
      keyboard: [
        ['👤 Особисті дані'],
        ['🔔 Сповіщення', '🌐 Мова'],
        ['🔗 Прив\'язати Telegram'],
        ['🚪 Вийти з облікового запису'],
        ['⬅️ Назад']
      ],
      resize_keyboard: true
    }
  },

  back: {
    reply_markup: {
      keyboard: [['⬅️ Назад']],
      resize_keyboard: true
    }
  },

  cancel: {
    reply_markup: {
      keyboard: [['❌ Скасувати']],
      resize_keyboard: true
    }
  },

  remove: {
    reply_markup: { remove_keyboard: true }
  }
};

// Функція для динамічного створення головного меню
function createKeyboardHelpers(deps) {
  const { bot, userManager, api: AutoServiceAPI, logger } = deps;

  async function getUserRole(chatId) {
    const user = await userManager.getUser(chatId);
    return user?.role || 'client';
  }

  async function getMainKeyboard(chatId) {
    try {
      const isLinked = await userManager.isUserLinked(chatId);

      if (!isLinked) {
        return keyboards.auth;
      }
      const role = await getUserRole(chatId);
      if (role === 'master') {
        return {
          reply_markup: {
            keyboard: [
              ['📋 Мої записи'],
              ['📞 Контакти'],
              ['⚙️ Профіль']
            ],
            resize_keyboard: true
          }
        };
      }

      const credentials = await userManager.getServerCredentials(chatId);
      const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);

      const hasVehicles = vehicles && vehicles.length > 0;

      return {
        reply_markup: {
          keyboard: [
            ['📋 Мої записи', hasVehicles ? '🚗 Мої авто' : '➕ Додати авто'],
            ['📖 Сервісна книга', '🛣️ Оновити пробіг'],
            ['🔔 Нагадування', '📬 Сповіщення'],
            ['📞 Контакти'],
            ['⚙️ Профіль']
          ],
          resize_keyboard: true
        }
      };
    } catch (error) {
      logger.error('Error in getMainKeyboard:', error);
      // Fallback до базової авторизованої клавіатури з "Додати авто" за замовчуванням
      return {
        reply_markup: {
          keyboard: [
            ['📋 Мої записи', '➕ Додати авто'],
            ['📖 Сервісна книга', '🛣️ Оновити пробіг'],
            ['🔔 Нагадування', '📬 Сповіщення'],
            ['📞 Контакти'],
            ['⚙️ Профіль']
          ],
          resize_keyboard: true
        }
      };
    }
  }

  return { getUserRole, getMainKeyboard };
}

module.exports = { keyboards, createKeyboardHelpers };
