import { resolveUrl } from '../../config/api';

async function requestJson(url, options = {}) {
  const token = localStorage.getItem('auth_token');
  const response = await fetch(resolveUrl(url), {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  })

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`
    try {
      const errorBody = await response.json()
      if (errorBody && typeof errorBody.message === 'string') {
        message = errorBody.message
      }
    } catch (error) {
      void error
    }
    throw new Error(message)
  }

  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    return response.json()
  }
  return null
}

const pickLocalized = (item) => ({
  name: item.name || '',
  name_uk: item.name_uk || '',
  name_ru: item.name_ru || '',
  name_en: item.name_en || '',
  is_active: item.is_active !== 0 && item.is_active !== false
});

const pickModelFields = (item) => ({
  ...pickLocalized(item),
  start_year: item.start_year === '' || item.start_year == null ? null : Number(item.start_year),
  end_year: item.end_year === '' || item.end_year == null ? null : Number(item.end_year)
});

export async function listBrands() {
  const payload = await requestJson('/api/admin/car-brands')
  if (!payload) return []
  if (Array.isArray(payload)) {
    return payload.map((brand) => ({
      ...brand,
      models: Array.isArray(brand.models) ? brand.models : []
    }))
  }
  return []
}

export async function createBrand(payload) {
  return requestJson('/api/admin/car-brands', {
    method: 'POST',
    body: pickLocalized(payload)
  })
}

export async function updateBrand(id, payload) {
  return requestJson(`/api/admin/car-brands/${id}`, {
    method: 'PUT',
    body: pickLocalized(payload)
  })
}

export async function deleteBrand(id) {
  await requestJson(`/api/admin/car-brands/${id}`, { method: 'DELETE' })
  return true
}

export async function createModel(payload) {
  return requestJson('/api/admin/car-models', {
    method: 'POST',
    body: {
      brand_id: Number(payload.brand_id),
      ...pickModelFields(payload)
    }
  })
}

export async function updateModel(id, payload) {
  return requestJson(`/api/admin/car-models/${id}`, {
    method: 'PUT',
    body: pickModelFields(payload)
  })
}

export async function deleteModel(id) {
  await requestJson(`/api/admin/car-models/${id}`, { method: 'DELETE' })
  return true
}
