const request = require('supertest');
const app = require('../index');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { getDb } = require('../db/d1');

const API_KEY = 'test-api-key';

const signToken = (user) =>
  jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );

const authHeaders = (token, withApiKey = true) => ({
  ...(withApiKey ? { 'x-api-key': API_KEY } : {}),
  Authorization: `Bearer ${token}`,
});

describe('Telegram Bot API (/api/telegram)', () => {
  let user;
  let token;
  let vin;

  beforeEach(() => {
    const db = getDb();
    const now = new Date().toISOString();
    user = {
      id: crypto.randomUUID(),
      email: 'tg-client@example.com',
      role: 'client',
    };
    db.prepare(
      'INSERT INTO users (id, email, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(user.id, user.email, user.role, now, now);
    token = signToken(user);

    vin = '1HGBH41JXMN109186';
    db.prepare(
      `INSERT INTO vehicles (id, user_id, vin, make, model, year, mileage, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), user.id, vin, 'Honda', 'Accord', 2020, 50000, now, now);
  });

  describe('API key middleware', () => {
    test('POST /link без x-api-key → 401', async () => {
      const res = await request(app)
        .post('/api/telegram/link')
        .set(authHeaders(token, false))
        .send({ chat_id: 111 });
      expect(res.status).toBe(401);
    });

    test('POST /link з невірним api key → 403', async () => {
      const res = await request(app)
        .post('/api/telegram/link')
        .set({ 'x-api-key': 'wrong', Authorization: `Bearer ${token}` })
        .send({ chat_id: 111 });
      expect(res.status).toBe(403);
    });

    test('GET /reminders без JWT → 401', async () => {
      const res = await request(app)
        .get('/api/telegram/reminders')
        .set({ 'x-api-key': API_KEY });
      expect(res.status).toBe(401);
    });
  });

  describe('Link/unlink', () => {
    test('POST /link → 200 і зберігає telegram_chat_id', async () => {
      const res = await request(app)
        .post('/api/telegram/link')
        .set(authHeaders(token))
        .send({ chat_id: 555777 });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const db = getDb();
      const row = db
        .prepare('SELECT telegram_chat_id FROM users WHERE id = ?')
        .get(user.id);
      expect(row.telegram_chat_id).toBe('555777');
    });

    test('POST /link без chat_id → 400', async () => {
      const res = await request(app)
        .post('/api/telegram/link')
        .set(authHeaders(token))
        .send({});
      expect(res.status).toBe(400);
    });

    test('POST /link для master → 403', async () => {
      const masterToken = signToken({ ...user, role: 'master' });
      const res = await request(app)
        .post('/api/telegram/link')
        .set(authHeaders(masterToken))
        .send({ chat_id: 111 });
      expect(res.status).toBe(403);
    });

    test('DELETE /link → 200 і очищує telegram_chat_id', async () => {
      const db = getDb();
      db.prepare('UPDATE users SET telegram_chat_id = ? WHERE id = ?').run('555777', user.id);

      const res = await request(app)
        .delete('/api/telegram/link')
        .set(authHeaders(token));
      expect(res.status).toBe(200);

      const row = db
        .prepare('SELECT telegram_chat_id FROM users WHERE id = ?')
        .get(user.id);
      expect(row.telegram_chat_id).toBeNull();
    });
  });

  describe('Telegram login (phone-only)', () => {
    const phoneHeaders = { 'x-api-key': API_KEY };

    test('POST /users/telegram-login без api key → 401', async () => {
      const res = await request(app)
        .post('/api/telegram/users/telegram-login')
        .send({ phone: '+380991234567' });
      expect(res.status).toBe(401);
    });

    test('POST /users/telegram-login → 404 для невідомого номера', async () => {
      const res = await request(app)
        .post('/api/telegram/users/telegram-login')
        .set(phoneHeaders)
        .send({ phone: '+380991234567' });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('USER_NOT_FOUND');
    });

    test('POST /users/telegram-login → 200 з токеном для існуючого номера', async () => {
      const db = getDb();
      const now = new Date().toISOString();
      const phoneUser = {
        id: crypto.randomUUID(),
        email: 'phone_380991234567@phone.local',
        phone: '+380991234567',
        role: 'client',
      };
      db.prepare(
        'INSERT INTO users (id, email, phone, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(phoneUser.id, phoneUser.email, phoneUser.phone, phoneUser.role, now, now);

      const res = await request(app)
        .post('/api/telegram/users/telegram-login')
        .set(phoneHeaders)
        .send({ phone: '0991234567' }); // нормалізується до +380991234567

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('success');
      expect(res.body.token).toBeTruthy();
      expect(res.body.user.id).toBe(phoneUser.id);
    });
  });

  describe('Session restore', () => {
    const sessionHeaders = { 'x-api-key': API_KEY };

    test('POST /session без api key → 401', async () => {
      const res = await request(app)
        .post('/api/telegram/session')
        .send({ chat_id: '555777' });
      expect(res.status).toBe(401);
    });

    test('POST /session → 404 якщо chat_id не прив\'язаний', async () => {
      const res = await request(app)
        .post('/api/telegram/session')
        .set(sessionHeaders)
        .send({ chat_id: '999999' });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('USER_NOT_FOUND');
    });

    test('POST /session → 200 з токеном для прив\'язаного chat_id', async () => {
      const db = getDb();
      db.prepare('UPDATE users SET telegram_chat_id = ? WHERE id = ?')
        .run('555777', user.id);

      const res = await request(app)
        .post('/api/telegram/session')
        .set(sessionHeaders)
        .send({ chat_id: '555777' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('success');
      expect(res.body.token).toBeTruthy();
      expect(res.body.user.id).toBe(user.id);
    });
  });

  describe('Client resources', () => {
    test('GET /reminders → 200 масив', async () => {
      const res = await request(app)
        .get('/api/telegram/reminders')
        .set(authHeaders(token));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    test('GET /service-records → 200 масив', async () => {
      const res = await request(app)
        .get('/api/telegram/service-records')
        .set(authHeaders(token));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    test('GET /notifications → 200', async () => {
      const res = await request(app)
        .get('/api/telegram/notifications')
        .set(authHeaders(token));
      expect(res.status).toBe(200);
    });

    test('PUT /vehicles/:vin оновлює пробіг', async () => {
      const res = await request(app)
        .put(`/api/telegram/vehicles/${vin}`)
        .set(authHeaders(token))
        .send({ mileage: 62000 });

      expect(res.status).toBe(200);

      const db = getDb();
      const row = db.prepare('SELECT mileage FROM vehicles WHERE vin = ?').get(vin);
      expect(Number(row.mileage)).toBe(62000);
    });

    test('PUT /vehicles/:vin з невалідним пробігом → 400', async () => {
      const res = await request(app)
        .put(`/api/telegram/vehicles/${vin}`)
        .set(authHeaders(token))
        .send({ mileage: 'abc' });
      expect(res.status).toBe(400);
    });
  });
});
