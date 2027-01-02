// Клієнт для Google Drive API v3 (OAuth access token, scope drive.file)
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const BACKUP_FOLDER_NAME = 'Avtoservis Backup';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

async function driveRequest(accessToken, url, options = {}) {
  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (err) {
    void err;
  }

  if (!response.ok) {
    const message = data?.error?.message || `Google Drive API error (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return data;
}

async function findOrCreateBackupFolder(accessToken) {
  const query =
    `name = '${BACKUP_FOLDER_NAME}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const found = await driveRequest(
    accessToken,
    `${DRIVE_API}/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=1`
  );
  if (found?.files?.length) {
    return found.files[0].id;
  }

  const folder = await driveRequest(accessToken, `${DRIVE_API}/files`, {
    method: 'POST',
    body: { name: BACKUP_FOLDER_NAME, mimeType: FOLDER_MIME },
  });
  return folder.id;
}

async function uploadFile(accessToken, { name, mimeType, data, parents }) {
  const boundary = `avtoservis_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const metadata = JSON.stringify({ name, mimeType, parents });
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--`);
  const body = Buffer.concat([head, Buffer.isBuffer(data) ? data : Buffer.from(data), tail]);

  const response = await fetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch (err) {
    void err;
  }

  if (!response.ok) {
    const message = payload?.error?.message || `Google Drive upload error (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return payload;
}

module.exports = { findOrCreateBackupFolder, uploadFile };
