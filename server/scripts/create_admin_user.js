require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getDb } = require('../db/d1');

async function createAdminUser() {
  const db = await getDb();
  const existing = await db
    .prepare("SELECT id FROM users WHERE phone = 'admin' OR email = 'admin@avtoservis.local'")
    .get();
  if (existing) {
    console.log('Admin user already exists:', existing.id);
    return;
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const hash = bcrypt.hashSync('adminsanya', 10);
  await db
    .prepare(
      `INSERT INTO users (id, email, password, phone, role, name, email_verified, email_verified_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, 'admin@avtoservis.local', hash, 'admin', 'master', 'Admin', 1, now, now, now);
  console.log('Admin user created:', id);
}

createAdminUser()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Failed:', err);
    process.exit(1);
  });
