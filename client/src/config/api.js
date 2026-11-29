export const DEFAULT_API_BASE_URL = 'https://avtoservis-2-0.onrender.com';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || DEFAULT_API_BASE_URL
)
  .trim()
  .replace(/\/+$/, '');

export const resolveUrl = (url) =>
  typeof url === 'string' && url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
