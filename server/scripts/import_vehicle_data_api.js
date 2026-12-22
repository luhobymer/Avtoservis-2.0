#!/usr/bin/env node
/**
 * Import client/src/data/vehicleData.js (brandModelYears) into the car catalog
 * via the admin REST API. Idempotent: skips existing brands/models, backfills
 * missing year ranges on existing models.
 *
 * Usage:
 *   API_BASE_URL=https://avtoservis-2-0.onrender.com \
 *   ADMIN_IDENTIFIER=+380931112233 ADMIN_PASSWORD=adminsanya \
 *   node server/scripts/import_vehicle_data_api.js
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const API_BASE_URL = (process.env.API_BASE_URL || 'https://avtoservis-2-0.onrender.com').replace(/\/+$/, '');
const IDENTIFIER = process.env.ADMIN_IDENTIFIER || process.env.ADMIN_PHONE || '';
const PASSWORD = process.env.ADMIN_PASSWORD || '';
const DATA_FILE = path.join(__dirname, '..', '..', 'client', 'src', 'data', 'vehicleData.js');
const DELAY_MS = Number(process.env.SEED_DELAY_MS || 50);

function loadBrandModelYears() {
  const src = fs.readFileSync(DATA_FILE, 'utf8');
  const transformed = src.replace(/export\s+const\s+/g, 'const ');
  // eslint-disable-next-line no-new-func
  const factory = new Function(`${transformed}; return { brandModelYears };`);
  return factory().brandModelYears;
}

async function api(pathname, { method = 'GET', body, token } = {}) {
  const response = await fetch(`${API_BASE_URL}${pathname}`, {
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
    throw new Error(`${method} ${pathname} failed: ${message}`);
  }
  return data;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const yearsRange = (years) => {
  if (!Array.isArray(years) || years.length === 0) return { start: null, end: null };
  const nums = years.map(Number).filter(Number.isFinite);
  if (nums.length === 0) return { start: null, end: null };
  return { start: Math.min(...nums), end: Math.max(...nums) };
};

async function main() {
  if (!IDENTIFIER || !PASSWORD) {
    throw new Error('Set ADMIN_IDENTIFIER and ADMIN_PASSWORD env vars');
  }
  const catalog = loadBrandModelYears();
  const brandNames = Object.keys(catalog || {});
  console.log(`Loaded ${brandNames.length} brands from vehicleData.js`);

  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { identifier: IDENTIFIER, password: PASSWORD },
  });
  const token = login.token || login.accessToken || login.access_token;
  if (!token) throw new Error('Login succeeded but no token returned');
  console.log('Logged in as', login.user?.role);

  const existingBrands = await api('/api/admin/car-brands', { token });
  const brandByName = new Map((existingBrands || []).map((b) => [b.name, b]));

  let createdBrands = 0;
  let createdModels = 0;
  let updatedModels = 0;
  let skipped = 0;

  for (const brandName of brandNames) {
    const models = catalog[brandName] || {};
    let brand = brandByName.get(brandName);
    if (!brand) {
      brand = await api('/api/admin/car-brands', {
        method: 'POST',
        token,
        body: { name: brandName },
      });
      brandByName.set(brandName, { ...brand, models: [] });
      createdBrands += 1;
      await sleep(DELAY_MS);
    }

    const existingModels = new Map((brand.models || []).map((m) => [m.name, m]));
    for (const [modelName, years] of Object.entries(models)) {
      const { start, end } = yearsRange(years);
      const existing = existingModels.get(modelName);
      if (existing) {
        const needsYears =
          (start != null || end != null) &&
          (existing.start_year == null || existing.end_year == null);
        if (needsYears) {
          await api(`/api/admin/car-models/${existing.id}`, {
            method: 'PUT',
            token,
            body: { start_year: start, end_year: end },
          });
          updatedModels += 1;
          await sleep(DELAY_MS);
        } else {
          skipped += 1;
        }
        continue;
      }
      await api('/api/admin/car-models', {
        method: 'POST',
        token,
        body: { brand_id: brand.id, name: modelName, start_year: start, end_year: end },
      });
      createdModels += 1;
      await sleep(DELAY_MS);
    }
    if (createdBrands % 25 === 0) {
      console.log(`progress: brands=${createdBrands} models+${createdModels} ~${skipped} skipped`);
    }
  }

  console.log(`Done. createdBrands=${createdBrands} createdModels=${createdModels} updatedModels=${updatedModels} skipped=${skipped}`);
}

main().catch((err) => {
  console.error('Import failed:', err.message || err);
  process.exit(1);
});
