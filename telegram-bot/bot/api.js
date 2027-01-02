const axios = require('axios');
const { normalizePhone } = require('./utils');

// Клас для роботи з API
function createAutoServiceAPI(apiClient, config) {
  return class AutoServiceAPI {
    static async registerUser(userData) {
      // Формуємо дані для реєстрації відповідно до вимог сервера
      const normalizedPhone = normalizePhone(userData.phone);

      // Логуємо нормалізований номер для відлагодження
      console.log(`[Bot] Нормалізований номер для реєстрації: ${normalizedPhone}`);

      // Перевіряємо, чи номер відповідає українському формату
      if (!/^\+380\d{9}$/.test(normalizedPhone)) {
        console.log(`[Bot] Попередження: номер не відповідає формату +380XXXXXXXXX: ${normalizedPhone}`);
      }

      const requestedRole = userData.role || 'client';
      const normalizedRole = requestedRole === 'mechanic' ? 'master' : requestedRole;
      const registerData = {
        email: `${normalizedPhone.replace(/[^0-9]/g, '')}@telegram.local`,
        password: `telegram${normalizedPhone.replace(/[^0-9]/g, '')}`,
        name: userData.firstName + (userData.lastName ? ' ' + userData.lastName : ''),
        phone: normalizedPhone,
        role: normalizedRole
      };

      try {
        const response = await apiClient.post('/api/auth/register', registerData);
        console.log(`[Bot] Успішна реєстрація користувача з номером: ${normalizedPhone}`);
        return response.data;
      } catch (error) {
        console.error(`[Bot] Помилка реєстрації користувача з номером ${normalizedPhone}:`,
                     error.response?.data || error.message);
        throw error;
      }
    }

    static async loginUser(credentials) {
      const normalizedPhone = normalizePhone(credentials.phone);

      // Логуємо нормалізований номер для відлагодження
      console.log(`[Bot] Нормалізований номер для входу: ${normalizedPhone}`);

      // Вхід за номером телефону без пароля — Telegram верифікує контакт,
      // ендпоінт доступний лише з SERVER_API_KEY
      try {
        const response = await apiClient.post('/api/telegram/users/telegram-login', {
          phone: normalizedPhone
        });
        console.log(`[Bot] Успішний вхід користувача з номером: ${normalizedPhone}`);
        return response.data;
      } catch (error) {
        console.error(`[Bot] Помилка входу користувача з номером ${normalizedPhone}:`,
                     error.response?.data || error.message);
        throw error;
      }
    }

    static async getUserAppointments(userId, token) {
      const response = await apiClient.get('/api/appointments', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async getUserVehicles(userId, token) {
      const response = await apiClient.get('/api/vehicles', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async addVehicle(vehicleData, token) {
      const response = await apiClient.post('/api/telegram/vehicles', vehicleData, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async getServices() {
      const response = await apiClient.get('/api/telegram/services');
      return response.data;
    }

    static async getServiceCategories(token) {
      const response = await apiClient.get('/api/telegram/service-categories', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async getServiceStations() {
      const response = await apiClient.get('/api/telegram/stations');
      return response.data;
    }

    static async createAppointment(appointmentData, token) {
      const response = await apiClient.post('/api/telegram/appointments', appointmentData, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async getVehicleByLicensePlate(licensePlate) {
      try {
        const encoded = encodeURIComponent(licensePlate);
        const response = await apiClient.get(`/api/vehicles/bot/license/${encoded}`);
        return response.data;
      } catch (error) {
        console.error(`[Bot] Помилка отримання автомобіля за номерним знаком ${licensePlate}:`,
                     error.response?.data || error.message);
        return null;
      }
    }

    static async getVehicleRegistryByLicensePlate(licensePlate) {
      try {
        const encoded = encodeURIComponent(licensePlate);
        const response = await axios.get(
          `${config.registryUrl}/api/vehicle-registry?license_plate=${encoded}`,
          { timeout: 10000 }
        );
        return response.data;
      } catch (error) {
        console.error(
          `[Bot] Помилка отримання даних реєстру за номерним знаком ${licensePlate}:`,
          error.response?.data || error.message
        );
        return null;
      }
    }

    static async getUserProfile(userId, token) {
      const response = await apiClient.get('/api/auth/me', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async linkTelegram(chatId, token) {
      const response = await apiClient.post('/api/telegram/link', { chat_id: chatId }, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async unlinkTelegram(token) {
      const response = await apiClient.delete('/api/telegram/link', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async getServiceRecords(token, vin) {
      const params = vin ? { vehicle_vin: vin } : {};
      const response = await apiClient.get('/api/telegram/service-records', {
        headers: { 'Authorization': `Bearer ${token}` },
        params
      });
      return response.data;
    }

    static async getReminders(token) {
      const response = await apiClient.get('/api/telegram/reminders', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async createReminder(data, token) {
      const response = await apiClient.post('/api/telegram/reminders', data, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async updateReminder(id, data, token) {
      const response = await apiClient.put(`/api/telegram/reminders/${id}`, data, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async deleteReminder(id, token) {
      const response = await apiClient.delete(`/api/telegram/reminders/${id}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async getNotifications(token) {
      const response = await apiClient.get('/api/telegram/notifications', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async markAllNotificationsRead(token) {
      const response = await apiClient.put('/api/telegram/notifications/read-all', {}, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async updateVehicle(vehicleIdOrVin, data, token) {
      const response = await apiClient.put(`/api/telegram/vehicles/${encodeURIComponent(vehicleIdOrVin)}`, data, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async getServiceHistoryPdf(vin, token) {
      const response = await apiClient.get(
        `/api/reports/service-history/${encodeURIComponent(vin)}`,
        {
          headers: { 'Authorization': `Bearer ${token}` },
          responseType: 'arraybuffer',
          timeout: 30000
        }
      );
      const disposition = response.headers['content-disposition'] || '';
      const match = disposition.match(/filename="?([^";]+)"?/);
      return {
        buffer: Buffer.from(response.data),
        filename: match ? match[1] : `service-book-${vin}.pdf`
      };
    }

    static async getServiceRecord(id, token) {
      const response = await apiClient.get(`/api/telegram/service-records/${encodeURIComponent(id)}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async createServiceRecord(data, token) {
      const response = await apiClient.post('/api/telegram/service-records', data, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async getAppointment(id, token) {
      const response = await apiClient.get(`/api/appointments/${encodeURIComponent(id)}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }

    static async updateAppointmentStatus(id, status, token) {
      const response = await apiClient.put(`/api/appointments/${encodeURIComponent(id)}/status`, { status }, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.data;
    }
  };
}

module.exports = { createAutoServiceAPI };
