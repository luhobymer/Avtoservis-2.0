const express = require('express');
const auth = require('../middleware/auth');
const { getDb } = require('../db/d1');
const logger = require('../middleware/logger');
const {
  buildServiceHistoryPdf,
  buildServiceHistoryFilename,
} = require('../controllers/serviceRecordController');
const { findOrCreateBackupFolder, uploadFile } = require('../services/googleDrive');

const router = express.Router();

const toList = (rows) => {
  if (Array.isArray(rows)) return rows;
  if (rows && Array.isArray(rows.results)) return rows.results;
  return [];
};

const safeQuery = async (db, sql, params) => {
  try {
    return toList(await db.prepare(sql).all(...params));
  } catch (err) {
    logger.warn(`Drive backup: query failed (${sql.slice(0, 60)}...): ${err.message}`);
    return [];
  }
};

// POST /api/drive/backup — створює резервну копію (JSON + PDF сервісних книг)
// у папці «Avtoservis Backup» на Google Drive користувача.
// Body: { access_token } — OAuth token з scope drive.file (Google Identity Services).
router.post('/backup', auth, async (req, res) => {
  try {
    const accessToken = String(req.body?.access_token || '').trim();
    if (!accessToken) {
      return res.status(400).json({ message: "Поле 'access_token' обов'язкове" });
    }

    // Перевіряємо валідність Google-токена перед збором даних
    try {
      const about = await fetch(
        'https://www.googleapis.com/drive/v3/about?fields=user',
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!about.ok) {
        return res.status(400).json({ message: 'Google-токен недійсний або прострочений' });
      }
    } catch (err) {
      logger.error('Drive backup: token check failed', err);
      return res.status(502).json({ message: 'Не вдалося зв\'язатися з Google Drive' });
    }

    const db = await getDb();
    const userId = String(req.user.id);

    const vehicles = await safeQuery(
      db,
      'SELECT * FROM vehicles WHERE user_id = ?',
      [userId]
    );
    const vehicleIds = vehicles.map((v) => v.id).filter(Boolean);

    const records = await safeQuery(
      db,
      `SELECT sr.* FROM service_records sr
       WHERE sr.user_id = ?${vehicleIds.length ? ' OR sr.vehicle_id IN (' + vehicleIds.map(() => '?').join(',') + ')' : ''}`,
      vehicleIds.length ? [userId, ...vehicleIds] : [userId]
    );

    const reminders = await safeQuery(
      db,
      'SELECT * FROM reminders WHERE user_id = ?',
      [userId]
    );

    const appointments = await safeQuery(
      db,
      'SELECT * FROM appointments WHERE user_id = ?',
      [userId]
    );

    const backup = {
      app: 'avtoservis',
      exported_at: new Date().toISOString(),
      user: {
        id: req.user.id,
        email: req.user.email || null,
        name: req.user.name || req.user.full_name || null,
      },
      vehicles,
      service_records: records,
      reminders,
      appointments,
    };

    const folderId = await findOrCreateBackupFolder(accessToken);
    const stamp = new Date().toISOString().slice(0, 10);
    const uploaded = [];

    const jsonName = `avtoservis-backup-${stamp}.json`;
    const jsonFile = await uploadFile(accessToken, {
      name: jsonName,
      mimeType: 'application/json',
      data: Buffer.from(JSON.stringify(backup, null, 2), 'utf8'),
      parents: [folderId],
    });
    uploaded.push({ name: jsonName, webViewLink: jsonFile?.webViewLink || null });

    for (const vehicle of vehicles) {
      const vin = vehicle.vin || vehicle.id;
      if (!vin) continue;
      const vehicleRecords = records.filter(
        (r) => String(r.vehicle_id) === String(vehicle.id) || String(r.vehicle_vin || '') === String(vin)
      );
      const pdfVehicle = {
        vehicle_vin: vin,
        vehicle_make: vehicle.make || vehicle.brand || null,
        vehicle_brand: vehicle.brand || vehicle.make || null,
        vehicle_model: vehicle.model || null,
        vehicle_year: vehicle.year || null,
        vehicle_license_plate: vehicle.license_plate || vehicle.licensePlate || null,
      };
      try {
        const pdfBuffer = await buildServiceHistoryPdf(pdfVehicle, vehicleRecords);
        const baseName = buildServiceHistoryFilename(vin, pdfVehicle.vehicle_license_plate);
        const pdfName = `${baseName}.pdf`;
        const pdfFile = await uploadFile(accessToken, {
          name: pdfName,
          mimeType: 'application/pdf',
          data: pdfBuffer,
          parents: [folderId],
        });
        uploaded.push({ name: pdfName, webViewLink: pdfFile?.webViewLink || null });
      } catch (pdfErr) {
        logger.error(`Drive backup: PDF failed for vehicle ${vin}:`, pdfErr);
      }
    }

    return res.json({ success: true, folder: 'Avtoservis Backup', files: uploaded });
  } catch (err) {
    logger.error('Drive backup error:', err);
    const status = err?.status === 401 || err?.status === 403 ? 400 : 500;
    return res.status(status).json({
      message: err?.message || 'Помилка створення резервної копії',
    });
  }
});

module.exports = router;
