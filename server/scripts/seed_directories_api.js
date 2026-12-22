#!/usr/bin/env node
/**
 * Seed car brands/models and part manufacturers via the admin REST API.
 * Use for production (D1) where direct DB access is unavailable.
 *
 * Usage:
 *   API_BASE_URL=https://avtoservis-2-0.onrender.com \
 *   ADMIN_IDENTIFIER=+380931112233 ADMIN_PASSWORD=adminsanya \
 *   node server/scripts/seed_directories_api.js
 */
require('dotenv').config();
const { BRANDS, MANUFACTURERS } = require('./seed_directories');

const API_BASE_URL = (process.env.API_BASE_URL || 'https://avtoservis-2-0.onrender.com').replace(/\/+$/, '');
const IDENTIFIER = process.env.ADMIN_IDENTIFIER || process.env.ADMIN_PHONE || '';
const PASSWORD = process.env.ADMIN_PASSWORD || '';

async function api(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const message = data && data.message ? data.message : `HTTP ${response.status}`;
    throw new Error(`${method} ${path} failed: ${message}`);
  }
  return data;
}

async function main() {
  if (!IDENTIFIER || !PASSWORD) {
    throw new Error('Set ADMIN_IDENTIFIER and ADMIN_PASSWORD env vars');
  }

  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { identifier: IDENTIFIER, password: PASSWORD },
  });
  const token = login.token || login.accessToken || login.access_token;
  if (!token) throw new Error('Login succeeded but no token returned');
  console.log('Logged in as', login.user?.role);

  const existingBrands = await api('/api/admin/car-brands', { token });
  const brandNames = new Set((existingBrands || []).map((b) => b.name));

  for (const brand of BRANDS) {
    let brandRow;
    if (brandNames.has(brand.name)) {
      brandRow = existingBrands.find((b) => b.name === brand.name);
      console.log(`Brand exists: ${brand.name} (id=${brandRow.id}), skipping`);
    } else {
      brandRow = await api('/api/admin/car-brands', {
        method: 'POST',
        token,
        body: {
          name: brand.name,
          name_uk: brand.name_uk,
          name_ru: brand.name_ru,
          name_en: brand.name_en,
        },
      });
      console.log(`Created brand: ${brand.name} (id=${brandRow.id})`);
    }

    const existingModels = new Set((brandRow.models || []).map((m) => m.name));
    for (const model of brand.models) {
      if (existingModels.has(model.name)) {
        console.log(`  model exists: ${model.name}, skipping`);
        continue;
      }
      await api('/api/admin/car-models', {
        method: 'POST',
        token,
        body: {
          brand_id: brandRow.id,
          name: model.name,
          name_uk: model.name_uk,
          name_ru: model.name_ru,
          name_en: model.name_en,
        },
      });
      console.log(`  created model: ${brand.name} ${model.name}`);
    }
  }

  const existingManufacturers = await api('/api/admin/part-manufacturers', { token });
  const mfrNames = new Set((existingManufacturers || []).map((m) => m.name));
  for (const mfr of MANUFACTURERS) {
    if (mfrNames.has(mfr.name)) {
      console.log(`Manufacturer exists: ${mfr.name}, skipping`);
      continue;
    }
    await api('/api/admin/part-manufacturers', {
      method: 'POST',
      token,
      body: { name: mfr.name, country: mfr.country },
    });
    console.log(`Created manufacturer: ${mfr.name}`);
  }

  console.log('Done.');
}

main().catch((err) => {
  console.error('Seed failed:', err.message || err);
  process.exit(1);
});
