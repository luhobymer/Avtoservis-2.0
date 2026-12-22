require('dotenv').config();
const { getDb } = require('../db/d1');

const BRANDS = [
  {
    name: 'Toyota',
    name_uk: 'Тойота',
    name_ru: 'Тойота',
    name_en: 'Toyota',
    models: [
      { name: 'Camry', name_uk: 'Камрі', name_ru: 'Камри', name_en: 'Camry' },
      { name: 'Corolla', name_uk: 'Королла', name_ru: 'Королла', name_en: 'Corolla' },
      { name: 'RAV4', name_uk: 'Рав4', name_ru: 'Рав4', name_en: 'RAV4' },
    ],
  },
  {
    name: 'Volkswagen',
    name_uk: 'Фольксваген',
    name_ru: 'Фольксваген',
    name_en: 'Volkswagen',
    models: [
      { name: 'Golf', name_uk: 'Гольф', name_ru: 'Гольф', name_en: 'Golf' },
      { name: 'Passat', name_uk: 'Пасат', name_ru: 'Пассат', name_en: 'Passat' },
      { name: 'Tiguan', name_uk: 'Тигуан', name_ru: 'Тигуан', name_en: 'Tiguan' },
    ],
  },
  {
    name: 'BMW',
    name_uk: 'БМВ',
    name_ru: 'БМВ',
    name_en: 'BMW',
    models: [
      { name: '3 Series', name_uk: '3 Серія', name_ru: '3 серия', name_en: '3 Series' },
      { name: '5 Series', name_uk: '5 Серія', name_ru: '5 серия', name_en: '5 Series' },
      { name: 'X5', name_uk: 'Х5', name_ru: 'Х5', name_en: 'X5' },
    ],
  },
  {
    name: 'Audi',
    name_uk: 'Ауді',
    name_ru: 'Ауди',
    name_en: 'Audi',
    models: [
      { name: 'A3', name_uk: 'А3', name_ru: 'А3', name_en: 'A3' },
      { name: 'A4', name_uk: 'А4', name_ru: 'А4', name_en: 'A4' },
      { name: 'Q5', name_uk: 'Ку5', name_ru: 'Ку5', name_en: 'Q5' },
    ],
  },
  {
    name: 'Mercedes-Benz',
    name_uk: 'Мерседес-Бенц',
    name_ru: 'Мерседес-Бенц',
    name_en: 'Mercedes-Benz',
    models: [
      { name: 'C-Class', name_uk: 'С-клас', name_ru: 'С-класс', name_en: 'C-Class' },
      { name: 'E-Class', name_uk: 'Е-клас', name_ru: 'Е-класс', name_en: 'E-Class' },
      { name: 'GLC', name_uk: 'ГЛЦ', name_ru: 'ГЛЦ', name_en: 'GLC' },
    ],
  },
];

const MANUFACTURERS = [
  { name: 'Bosch', country: 'Germany' },
  { name: 'Mahle', country: 'Germany' },
  { name: 'Schaeffler', country: 'Germany' },
  { name: 'SKF', country: 'Sweden' },
  { name: 'Valeo', country: 'France' },
  { name: 'Febi Bilstein', country: 'Germany' },
  { name: 'Mann-Filter', country: 'Germany' },
  { name: 'Knecht', country: 'Germany' },
];

async function seedDirectories() {
  const db = await getDb();
  const now = new Date().toISOString();

  const existingBrands = await db.prepare('SELECT COUNT(*) AS count FROM car_brands').get();
  if (Number(existingBrands?.count || 0) > 0) {
    console.log('car_brands already seeded, skipping');
  } else {
    for (const brand of BRANDS) {
      const result = await db
        .prepare(
          `INSERT INTO car_brands (name, name_uk, name_ru, name_en, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)`
        )
        .run(brand.name, brand.name_uk, brand.name_ru, brand.name_en, now, now);
      const brandId = result.lastInsertRowid;
      for (const model of brand.models) {
        await db
          .prepare(
            `INSERT INTO car_models (brand_id, name, name_uk, name_ru, name_en, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
          )
          .run(brandId, model.name, model.name_uk, model.name_ru, model.name_en, now, now);
      }
    }
    console.log(`Seeded ${BRANDS.length} car brands with models`);
  }

  const existingManufacturers = await db
    .prepare('SELECT COUNT(*) AS count FROM part_manufacturers')
    .get();
  if (Number(existingManufacturers?.count || 0) > 0) {
    console.log('part_manufacturers already seeded, skipping');
  } else {
    for (const manufacturer of MANUFACTURERS) {
      await db
        .prepare(
          `INSERT INTO part_manufacturers (name, country, is_active, created_at, updated_at)
           VALUES (?, ?, 1, ?, ?)`
        )
        .run(manufacturer.name, manufacturer.country, now, now);
    }
    console.log(`Seeded ${MANUFACTURERS.length} part manufacturers`);
  }
}

if (require.main === module) {
  seedDirectories()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}

module.exports = { BRANDS, MANUFACTURERS };
