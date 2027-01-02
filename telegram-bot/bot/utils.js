// Допоміжні функції та константи

// Бот призначений лише для клієнтів СТО
const CLIENT_ONLY_MESSAGE =
  'ℹ️ Цей бот призначений для клієнтів СТО.\n\n' +
  'Для робочих функцій (запис на ТО, база клієнтів) використовуйте веб-застосунок Avtoservis.';

function isClientRole(role) {
  return !role || role === 'client';
}

// Додаємо функцію нормалізації номера телефону
function normalizePhone(phone) {
  // Очищаємо номер від усіх символів, крім цифр та +
  let clean = phone.replace(/[^0-9+]/g, '');

  // Конвертуємо номер в єдиний формат +380XXXXXXXXX
  if (clean.startsWith('0')) {
    clean = '+380' + clean.slice(1);
  } else if (clean.startsWith('380')) {
    clean = '+' + clean;
  } else if (!clean.startsWith('+380')) {
    // Перевіряємо, чи це вже міжнародний формат іншої країни
    if (clean.startsWith('+')) {
      // Якщо це інший міжнародний формат, залишаємо як є
      return clean;
    }
    // Інакше додаємо український код
    clean = '+380' + clean;
  }

  // Перевіряємо фінальний формат за допомогою регулярного виразу
  if (!/^\+380\d{9}$/.test(clean)) {
    console.log(`[Bot] Номер телефону не відповідає формату +380XXXXXXXXX: ${clean}`);
  }

  return clean;
}

// Простий rate limiter за chatId: мінімальний інтервал між апдейтами
function createChatRateLimiter(minIntervalMs = 300) {
  const lastSeen = new Map();
  return function allow(chatId) {
    const now = Date.now();
    const last = lastSeen.get(chatId) || 0;
    if (now - last < minIntervalMs) return false;
    lastSeen.set(chatId, now);
    return true;
  };
}

module.exports = { CLIENT_ONLY_MESSAGE, isClientRole, normalizePhone, createChatRateLimiter };
