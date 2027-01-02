import { resolveUrl } from '../../config/api';

/**
 * Створює резервну копію даних користувача в Google Drive.
 * @param {string} googleAccessToken - OAuth access token зі scope drive.file
 * @returns {Promise<{success: boolean, folder: string, files: Array<{name: string, webViewLink: string|null}>}>}
 */
export async function backupToDrive(googleAccessToken) {
  const token = localStorage.getItem('auth_token');
  const response = await fetch(resolveUrl('/api/drive/backup'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({ access_token: googleAccessToken })
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    throw new Error(data?.message || `Request failed with status ${response.status}`);
  }

  return data;
}
