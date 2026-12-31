const crypto = require('crypto');
const { getDb, getExistingColumn } = require('../db/d1');
const telegramService = require('../services/telegramService');

// Запросити механіка (клієнт -> майстер)
exports.inviteMechanic = async (req, res) => {
  try {
    const { mechanic_id } = req.body;
    const client_id = req.user.id;

    if (!mechanic_id) {
      return res.status(400).json({ message: 'Mechanic ID is required' });
    }

    const db = await getDb();

    // Перевірка чи існує такий користувач і чи він майстер
    const mechanic = await db.prepare('SELECT id, role FROM users WHERE id = ?').get(mechanic_id);
    if (!mechanic || mechanic.role !== 'master') {
      return res.status(404).json({ message: 'Master not found' });
    }

    // Перевірка чи вже є зв'язок
    const existing = await db
      .prepare('SELECT id, status FROM client_mechanics WHERE client_id = ? AND mechanic_id = ?')
      .get(client_id, mechanic_id);

    if (existing) {
      if (existing.status === 'pending') {
        return res.status(400).json({ message: 'Invitation already sent' });
      }
      if (existing.status === 'accepted') {
        return res.status(400).json({ message: 'Already connected' });
      }
      // Якщо rejected, можна дозволити надіслати знову (оновити статус)
      await db
        .prepare(
          "UPDATE client_mechanics SET status = 'pending', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        )
        .run(existing.id);
      return res.json({ message: 'Invitation sent' });
    }

    const id = crypto.randomUUID();
    await db
      .prepare(
        "INSERT INTO client_mechanics (id, client_id, mechanic_id, status) VALUES (?, ?, ?, 'pending')"
      )
      .run(id, client_id, mechanic_id);

    res.status(201).json({ message: 'Invitation sent' });
  } catch (err) {
    console.error('Invite mechanic error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Отримати список механіків клієнта
exports.getClientMechanics = async (req, res) => {
  try {
    const client_id = req.user.id;
    const db = await getDb();

    const rows = await db
      .prepare(
        `
      SELECT cm.*, u.name, u.email, u.phone, u.city, u.avatar_url 
      FROM client_mechanics cm
      JOIN users u ON u.id = cm.mechanic_id
      WHERE cm.client_id = ?
    `
      )
      .all(client_id);

    res.json(rows || []);
  } catch (err) {
    console.error('Get client mechanics error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Отримати список клієнтів механіка (запити та активні)
exports.getMechanicClients = async (req, res) => {
  try {
    const mechanic_id = req.user.id;
    const db = await getDb();

    const rows = await db
      .prepare(
        `
      SELECT cm.*, u.name, u.email, u.phone, u.city, u.avatar_url, u.telegram_chat_id
      FROM client_mechanics cm
      JOIN users u ON u.id = cm.client_id
      WHERE cm.mechanic_id = ?
    `
      )
      .all(mechanic_id);

    const list = (rows || []).map(({ telegram_chat_id, ...rest }) => ({
      ...rest,
      telegram_linked: Boolean(telegram_chat_id),
    }));
    res.json(list);
  } catch (err) {
    console.error('Get mechanic clients error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Оновити статус запиту (прийняти/відхилити)
exports.updateStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body; // accepted, rejected
    const mechanic_id = req.user.id;

    if (!['accepted', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const db = await getDb();

    // Перевіряємо, чи цей запит адресований цьому механіку
    const result = await db
      .prepare(
        'UPDATE client_mechanics SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND mechanic_id = ?'
      )
      .run(status, id, mechanic_id);

    if (result.changes === 0) {
      return res.status(404).json({ message: 'Request not found or access denied' });
    }

    res.json({ message: `Request ${status}` });
  } catch (err) {
    console.error('Update status error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.addClientForMechanic = async (req, res) => {
  try {
    const { client_id } = req.body;
    const mechanic_id = req.user.id;

    if (!client_id) {
      return res.status(400).json({ message: 'Client ID is required' });
    }

    const db = await getDb();
    const mechanic = await db.prepare('SELECT id, role FROM users WHERE id = ?').get(mechanic_id);
    if (!mechanic || mechanic.role !== 'master') {
      return res.status(403).json({ message: 'Access denied. Master privileges required.' });
    }
    const client = await db.prepare('SELECT id, role FROM users WHERE id = ?').get(client_id);
    if (!client || client.role !== 'client') {
      return res.status(404).json({ message: 'Client not found' });
    }

    const existing = await db
      .prepare('SELECT id, status FROM client_mechanics WHERE client_id = ? AND mechanic_id = ?')
      .get(client_id, mechanic_id);

    if (existing) {
      if (existing.status !== 'accepted') {
        await db
          .prepare(
            "UPDATE client_mechanics SET status = 'accepted', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
          )
          .run(existing.id);
      }
      // Створюємо сповіщення обом сторонам
      try {
        const readCol = await getExistingColumn('notifications', ['is_read', 'read']);
        const nowIso = new Date().toISOString();
        await db
          .prepare(
            `INSERT INTO notifications (id, user_id, title, message, type, status, scheduled_for, data, ${readCol}, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            crypto.randomUUID(),
            client_id,
            'Додано механіка',
            'Механік підключив вас як клієнта',
            'relationship',
            'info',
            null,
            JSON.stringify({ mechanic_id }),
            0,
            nowIso
          );
        await db
          .prepare(
            `INSERT INTO notifications (id, user_id, title, message, type, status, scheduled_for, data, ${readCol}, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            crypto.randomUUID(),
            mechanic_id,
            'Додано клієнта',
            'Клієнта підключено до ваших обслуговувань',
            'relationship',
            'info',
            null,
            JSON.stringify({ client_id }),
            0,
            nowIso
          );
      } catch (_) {
        void _;
      }
      return res.json({ message: 'Client connected' });
    }

    const id = crypto.randomUUID();
    await db
      .prepare(
        "INSERT INTO client_mechanics (id, client_id, mechanic_id, status) VALUES (?, ?, ?, 'accepted')"
      )
      .run(id, client_id, mechanic_id);

    // Створюємо сповіщення обом сторонам
    try {
      const readCol = await getExistingColumn('notifications', ['is_read', 'read']);
      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO notifications (id, user_id, title, message, type, status, scheduled_for, data, ${readCol}, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          client_id,
          'Додано механіка',
          'Механік підключив вас як клієнта',
          'relationship',
          'info',
          null,
          JSON.stringify({ mechanic_id }),
          0,
          nowIso
        );
      await db
        .prepare(
          `INSERT INTO notifications (id, user_id, title, message, type, status, scheduled_for, data, ${readCol}, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          mechanic_id,
          'Додано клієнта',
          'Клієнта підключено до ваших обслуговувань',
          'relationship',
          'info',
          null,
          JSON.stringify({ client_id }),
          0,
          nowIso
        );
    } catch (_) {
      void _;
    }

    res.status(201).json({ message: 'Client connected' });
  } catch (err) {
    console.error('Add client error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Механік надсилає повідомлення клієнтам у Telegram-бот
// body: { message: string, client_ids: string[] | 'all' }
// Якщо client_ids === 'all' або відсутній — усі accepted-клієнти механіка.
exports.sendMessageToClients = async (req, res) => {
  try {
    const mechanic_id = req.user.id;
    const role = String(req.user?.role || '').toLowerCase();
    if (!['master', 'mechanic', 'admin', 'master_admin'].includes(role)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const message = String(req.body?.message || '').trim();
    if (!message) {
      return res.status(400).json({ message: 'Message is required' });
    }
    if (message.length > 4000) {
      return res.status(400).json({ message: 'Message too long (max 4000 chars)' });
    }

    const clientIds = req.body?.client_ids;
    const db = await getDb();

    const mechanic = await db
      .prepare('SELECT name FROM users WHERE id = ?')
      .get(mechanic_id);
    const mechanicName = mechanic?.name || 'Механік';

    let targetIds = [];
    if (clientIds === 'all' || clientIds === undefined || clientIds === null) {
      const rows = await db
        .prepare(
          "SELECT client_id FROM client_mechanics WHERE mechanic_id = ? AND status = 'accepted'"
        )
        .all(mechanic_id);
      targetIds = (rows || []).map((r) => r.client_id);
    } else if (Array.isArray(clientIds)) {
      // Тільки клієнти, пов'язані з цим механіком
      const placeholders = clientIds.map(() => '?').join(',');
      const rows = await db
        .prepare(
          `SELECT client_id FROM client_mechanics
           WHERE mechanic_id = ? AND status = 'accepted' AND client_id IN (${placeholders})`
        )
        .all(mechanic_id, ...clientIds);
      targetIds = (rows || []).map((r) => r.client_id);
    } else {
      return res.status(400).json({ message: 'Invalid client_ids' });
    }

    if (targetIds.length === 0) {
      return res.json({ sent: 0, skipped: 0, failed: 0, message: 'No clients' });
    }

    const readCol = await getExistingColumn('notifications', ['is_read', 'read']);
    const nowIso = new Date().toISOString();
    const tgText =
      `<b>Avtoservis — повідомлення від механіка</b>\n` +
      `<i>${telegramService.escapeHtml(mechanicName)}</i>\n\n` +
      telegramService.escapeHtml(message);

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    const deliverToClient = async (clientId) => {
      // Сповіщення в застосунок (відображається у "Сповіщення" бота теж)
      try {
        await db
          .prepare(
            `INSERT INTO notifications (id, user_id, title, message, type, status, scheduled_for, data, ${readCol}, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            crypto.randomUUID(),
            clientId,
            'Повідомлення від механіка',
            message.slice(0, 500),
            'mechanic_message',
            'info',
            null,
            JSON.stringify({ mechanic_id }),
            0,
            nowIso
          );
      } catch (notifErr) {
        console.error('Failed to create mechanic message notification:', notifErr);
      }

      const tgResult = await telegramService.sendToUser(clientId, tgText);
      if (tgResult.ok) return { status: 'sent' };
      if (tgResult.reason === 'not_linked' || tgResult.reason === 'not_configured') {
        return { status: 'skipped', reason: tgResult.reason };
      }
      return { status: 'failed', reason: tgResult.reason || 'error' };
    };

    const reasons = {};
    // Паралельно пачками по 10, щоб не впиратись у rate-limit Bot API
    for (let i = 0; i < targetIds.length; i += 10) {
      const chunk = targetIds.slice(i, i + 10);
      const results = await Promise.allSettled(chunk.map(deliverToClient));
      for (const r of results) {
        if (r.status !== 'fulfilled') {
          failed += 1;
          reasons.error = (reasons.error || 0) + 1;
          continue;
        }
        if (r.value.status === 'sent') sent += 1;
        else if (r.value.status === 'skipped') skipped += 1;
        else failed += 1;
        if (r.value.reason) reasons[r.value.reason] = (reasons[r.value.reason] || 0) + 1;
      }
    }

    res.json({
      sent,
      skipped,
      failed,
      total: targetIds.length,
      reasons,
      telegram_configured: telegramService.isConfigured(),
    });
  } catch (err) {
    console.error('Send message to clients error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Пошук майстрів (публічний або для авторизованих)
exports.searchMasters = async (req, res) => {
  try {
    const { city, name } = req.query;
    const db = await getDb();

    let query = "SELECT id, name, email, phone, city, avatar_url FROM users WHERE role = 'master'";
    const params = [];

    if (city) {
      // Використовуємо LIKE для часткового співпадіння
      // Додаємо COLLATE NOCASE для ігнорування регістру (якщо база підтримує, або через lower())
      // D1/SQLite за замовчуванням LIKE регістронезалежний тільки для ASCII
      // Для кирилиці краще використовувати lower()
      const cityParam = `%${city}%`;
      query += ' AND lower(city) LIKE lower(?)';
      params.push(cityParam);
    }

    if (name) {
      // Пошук по імені, email або телефону
      // Очищаємо телефон від зайвих символів для пошуку, якщо користувач ввів "+380..."
      const cleanPhone = name.replace(/[^\d+]/g, '');

      // Якщо введений лише номер телефону (цифри), шукаємо тільки по телефону, щоб уникнути конфліктів з іменами
      // Або шукаємо скрізь

      // Додаємо % для LIKE
      const nameParam = `%${name}%`;
      const phoneParam = `%${cleanPhone}%`;

      query += ' AND (lower(name) LIKE lower(?) OR lower(email) LIKE lower(?) OR phone LIKE ?)';
      params.push(nameParam);
      params.push(nameParam);
      params.push(phoneParam);
    }

    const rows = await db.prepare(query).all(...params);
    res.json(rows || []);
  } catch (err) {
    console.error('Search masters error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};
