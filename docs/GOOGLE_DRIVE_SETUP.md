# Налаштування резервного копіювання в Google Drive

Функція дозволяє користувачу створювати резервну копію даних (JSON-знімок:
автомобілі, сервісні записи, нагадування, записи на обслуговування + PDF
сервісних книг по кожному авто) у папці **Avtoservis Backup** на Google Drive.

## 1. Створення OAuth Client ID у Google Cloud

1. Відкрийте [Google Cloud Console](https://console.cloud.google.com/) і створіть проєкт
   (або використайте існуючий).
2. **APIs & Services → Library** → знайдіть **Google Drive API** → **Enable**.
3. **APIs & Services → OAuth consent screen**:
   - User Type: **External** (для публічного застосунку) або Internal для Workspace.
   - Заповніть назву застосунку, email підтримки; для публікації додайте тестових
     користувачів або пройдіть верифікацію.
   - Scopes: достатньо `.../auth/drive.file` (додається автоматично кодом,
     в consent screen вказувати не обов'язково, але можна додати
     `https://www.googleapis.com/auth/drive.file`).
4. **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Authorized JavaScript origins: додайте URL вашого фронтенду, напр.
     `http://localhost:5173` (dev) і `https://your-domain.com` (prod).
   - Redirect URI не потрібен (використовується GIS Token Client).
5. Скопіюйте **Client ID** (формат `xxxx.apps.googleusercontent.com`).

## 2. Налаштування клієнта

Додайте змінну оточення для Vite-збірки клієнта:

```env
VITE_GOOGLE_CLIENT_ID=ваш-client-id.apps.googleusercontent.com
```

- Локально: `client/.env.development` або `client/.env`.
- На хостингу: змінна середовища збірки (Vercel/Netlify/Render env).

Після цього в профілі користувача (**Профіль → Налаштування → Резервна копія в
Google Drive**) з'явиться кнопка **«Зберегти копію в Google Drive»**.

## 3. Як це працює

1. Клієнт через Google Identity Services отримує access token зі scope
   `drive.file` (користувач бачить стандартний Google-діалог дозволу).
2. Клієнт надсилає `POST /api/drive/backup` з `{ access_token }` та JWT авторизацією.
3. Сервер збирає дані користувача з БД, формує:
   - `avtoservis-backup-YYYY-MM-DD.json` — повний знімок;
   - `service-book-<vin>.pdf` — сервісна книга для кожного автомобіля.
4. Файли завантажуються у папку `Avtoservis Backup` на Drive через
   Drive API v3 (multipart upload). Папка створюється автоматично.

Сервер не зберігає Google-токени — кожен бекап потребує нової авторизації
(Google access token живе ~1 годину).

## 4. Обмеження

- Scope `drive.file` дозволяє доступ лише до файлів/папок, створених застосунком.
- Максимальний розмір файлу для не-Verified застосунків: 100 MB на файл.
- Якщо OAuth-застосунок у статусі "Testing", refresh/повторна авторизація може
  вимагати повторного входу кожні 7 днів для тестових користувачів.
