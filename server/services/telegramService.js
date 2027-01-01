/**
 * Сервіс для відправки повідомлень у Telegram через Bot API.
 * Використовується для сповіщень: нагадування, статуси записів, запити пробігу.
 */

const logger = require('../middleware/logger.js');
const { getDb } = require('../db/d1');

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const REQUEST_TIMEOUT_MS = 10000;

const getBotToken = () => process.env.TELEGRAM_BOT_TOKEN || null;

const isConfigured = () => Boolean(getBotToken());

/**
 * Екранування динамічних даних для parse_mode=HTML
 */
const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Низькорівневий виклик Bot API
 */
const callBotApi = async (method, payload) => {
  const token = getBotToken();
  if (!token) {
    logger.warn('[Telegram] TELEGRAM_BOT_TOKEN не задано, повідомлення не відправлено');
    return { ok: false, reason: 'not_configured' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${TELEGRAM_API_BASE}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.ok === false) {
      logger.warn('[Telegram] Bot API error', {
        method,
        status: response.status,
        description: data.description,
      });
      return { ok: false, status: response.status, description: data.description };
    }

    return { ok: true, result: data.result };
  } catch (error) {
    logger.error('[Telegram] Bot API request failed', {
      method,
      error: error?.message,
    });
    return { ok: false, reason: 'network_error', error: error?.message };
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * Відправка повідомлення у конкретний чат
 * @param {number|string} chatId
 * @param {string} text — HTML-розмітка
 * @param {Object} [options] — reply_markup, disable_web_page_preview тощо
 */
const sendMessage = async (chatId, text, options = {}) => {
  if (!chatId) return { ok: false, reason: 'no_chat_id' };

  const result = await callBotApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...options,
  });

  // Якщо користувач заблокував бота або чат недоступний — чистимо прив'язку
  if (!result.ok && /chat not found|bot was blocked|user is deactivated/i.test(result.description || '')) {
    try {
      const db = await getDb();
      await db
        .prepare('UPDATE users SET telegram_chat_id = NULL, telegram_linked_at = NULL WHERE telegram_chat_id = ?')
        .run(String(chatId));
      logger.info('[Telegram] Прив\'язку чату очищено (користувач недоступний)', { chatId });
    } catch (dbError) {
      logger.warn('[Telegram] Не вдалося очистити telegram_chat_id:', dbError?.message);
    }
  }

  return result;
};

/**
 * Отримати telegram_chat_id користувача
 */
const getUserChatId = async (userId) => {
  const db = await getDb();
  const row = await db
    .prepare('SELECT telegram_chat_id FROM users WHERE id = ?')
    .get(userId);
  return row?.telegram_chat_id || null;
};

/**
 * Відправити повідомлення користувачу за user_id (якщо прив'язаний Telegram)
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
const sendToUser = async (userId, text, options = {}) => {
  if (!isConfigured()) {
    logger.warn('[Telegram] TELEGRAM_BOT_TOKEN не задано — повідомлення не доставляються');
    return { ok: false, reason: 'not_configured' };
  }

  try {
    const chatId = await getUserChatId(userId);
    if (!chatId) {
      logger.info('[Telegram] У користувача немає telegram_chat_id — пропуск', { userId });
      return { ok: false, reason: 'not_linked' };
    }
    const result = await sendMessage(chatId, text, options);
    if (!result.ok) {
      logger.warn('[Telegram] Не вдалося доставити повідомлення', { userId, chatId, description: result.description, status: result.status });
    }
    return result;
  } catch (error) {
    logger.error('[Telegram] sendToUser failed', { userId, error: error?.message });
    return { ok: false, reason: 'error', error: error?.message };
  }
};

/**
 * Прив'язати Telegram чат до користувача
 */
const linkChat = async (userId, chatId, username = null) => {
  const db = await getDb();
  const now = new Date().toISOString();
  await db
    .prepare('UPDATE users SET telegram_chat_id = ?, telegram_linked_at = ?, updated_at = ? WHERE id = ?')
    .run(String(chatId), now, now, userId);
  logger.info('[Telegram] Чат прив\'язано до користувача', { userId, chatId });
};

/**
 * Відв'язати Telegram чат користувача
 */
const unlinkChat = async (userId) => {
  const db = await getDb();
  await db
    .prepare('UPDATE users SET telegram_chat_id = NULL, telegram_linked_at = NULL, updated_at = ? WHERE id = ?')
    .run(new Date().toISOString(), userId);
};

/**
 * Знайти користувача за telegram_chat_id
 */
const findUserByChatId = async (chatId) => {
  const db = await getDb();
  return db
    .prepare('SELECT id, role, name, phone FROM users WHERE telegram_chat_id = ?')
    .get(String(chatId));
};

module.exports = {
  isConfigured,
  escapeHtml,
  sendMessage,
  sendToUser,
  getUserChatId,
  linkChat,
  unlinkChat,
  findUserByChatId,
};
