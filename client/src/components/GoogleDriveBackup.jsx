import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import { backupToDrive } from '../api/dao/driveDao';

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

let gisLoadPromise = null;

function loadGisScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services'));
    };
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

/**
 * Кнопка резервного копіювання даних користувача в Google Drive.
 * Створює папку «Avtoservis Backup» і завантажує туди JSON-знімок
 * (авто, сервісні записи, нагадування, записи) + PDF сервісних книг.
 */
const GoogleDriveBackup = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const tokenClientRef = useRef(null);

  const configured = Boolean(GOOGLE_CLIENT_ID);

  useEffect(() => {
    if (!configured) return undefined;
    let alive = true;
    loadGisScript().catch(() => {
      if (alive) setError(t('driveBackup.loadError', 'Не вдалося завантажити Google авторизацію'));
    });
    return () => {
      alive = false;
    };
  }, [configured, t]);

  const requestGoogleToken = () =>
    new Promise((resolve, reject) => {
      try {
        if (!tokenClientRef.current) {
          tokenClientRef.current = window.google.accounts.oauth2.initTokenClient({
            client_id: GOOGLE_CLIENT_ID,
            scope: DRIVE_SCOPE,
            callback: (response) => {
              if (response?.error) {
                reject(new Error(response.error_description || response.error));
                return;
              }
              resolve(response.access_token);
            }
          });
        }
        tokenClientRef.current.requestAccessToken();
      } catch (err) {
        reject(err);
      }
    });

  const handleBackup = async () => {
    setError('');
    setResult(null);
    setLoading(true);
    try {
      const accessToken = await requestGoogleToken();
      const data = await backupToDrive(accessToken);
      setResult(data);
    } catch (err) {
      setError(err?.message || t('common.error', 'Помилка'));
    } finally {
      setLoading(false);
    }
  };

  if (!configured) {
    return (
      <Alert severity="info">
        {t(
          'driveBackup.notConfigured',
          'Google Drive не налаштовано. Додайте VITE_GOOGLE_CLIENT_ID у конфігурацію клієнта.'
        )}
      </Alert>
    );
  }

  return (
    <Box>
      <Typography variant="subtitle2" gutterBottom>
        {t('driveBackup.title', 'Резервна копія в Google Drive')}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {t(
          'driveBackup.description',
          'Створює папку «Avtoservis Backup» на вашому Google Drive і завантажує туди JSON-знімок даних (автомобілі, сервісні записи, нагадування) та PDF сервісних книг.'
        )}
      </Typography>

      {error ? (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      ) : null}

      {result?.success ? (
        <Alert severity="success" sx={{ mb: 2 }}>
          {t('driveBackup.success', 'Резервну копію створено')}:{' '}
          {(result.files || []).map((f, idx) => (
            <span key={f.name}>
              {idx > 0 ? ', ' : ''}
              {f.webViewLink ? (
                <a href={f.webViewLink} target="_blank" rel="noreferrer">
                  {f.name}
                </a>
              ) : (
                f.name
              )}
            </span>
          ))}
        </Alert>
      ) : null}

      <Button
        variant="contained"
        color="primary"
        startIcon={loading ? <CircularProgress size={18} /> : <CloudUploadIcon />}
        onClick={handleBackup}
        disabled={loading}
      >
        {loading
          ? t('driveBackup.inProgress', 'Створення копії...')
          : t('driveBackup.button', 'Зберегти копію в Google Drive')}
      </Button>
    </Box>
  );
};

export default GoogleDriveBackup;
