const axios = require('axios');

// Ініціалізація API клієнта
function createApiClient(config, logger) {
  const apiClient = axios.create({
    baseURL: config.serverUrl,
    timeout: 10000,
    headers: {
      'Content-Type': 'application/json'
    }
  });

  // Додавання API ключа до запитів
  apiClient.interceptors.request.use((reqConfig) => {
    const apiKey = process.env.SERVER_API_KEY;
    if (apiKey) {
      reqConfig.headers['x-api-key'] = apiKey;
    }
    return reqConfig;
  });

  // Обробка помилок
  apiClient.interceptors.response.use(
    (response) => response,
    (error) => {
      logger.error('API Error:', {
        status: error.response?.status,
        message: error.response?.data?.message || error.message,
        url: error.config?.url
      });
      return Promise.reject(error);
    }
  );

  return apiClient;
}

module.exports = { createApiClient };
