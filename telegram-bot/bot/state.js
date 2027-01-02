// Сховище тимчасових даних та станів користувачів

// Стан користувача для розрізнення авторизації та реєстрації
const userStates = new Map();
const registrationData = new Map();

// Тимчасові дані авто під час додавання
const vehicleData = new Map();

// Стан запитів пробігу
const pendingMileageVin = new Map();
const pendingMileageValue = new Map();

// Стан створення нагадувань
const pendingReminder = new Map();

// Стан створення записів сервісної книги
const pendingServiceRecord = new Map();
const lastServiceBookVin = new Map();

// Захист від дублювання пошуку за номером
const activeSearches = new Set();

module.exports = {
  userStates,
  registrationData,
  vehicleData,
  pendingMileageVin,
  pendingMileageValue,
  pendingReminder,
  pendingServiceRecord,
  lastServiceBookVin,
  activeSearches
};
