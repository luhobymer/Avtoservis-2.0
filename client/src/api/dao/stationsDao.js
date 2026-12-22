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

export async function listAll() {
  const payload = await requestJson('/api/stations')
  if (!payload) return []
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload.data)) return payload.data
  return []
}

export async function getById(id) {
  return requestJson(`/api/stations/${id}`)
}

export async function create(payload) {
  return requestJson('/api/stations', {
    method: 'POST',
    body: {
      name: payload.name || '',
      address: payload.address || null,
      phone: payload.phone || null,
      working_hours: payload.working_hours || null,
      description: payload.description || null
    }
  })
}

export async function update(id, payload) {
  return requestJson(`/api/stations/${id}`, {
    method: 'PUT',
    body: {
      name: payload.name || '',
      address: payload.address || null,
      phone: payload.phone || null,
      working_hours: payload.working_hours || null,
      description: payload.description || null
    }
  })
}

export async function remove(id) {
  await requestJson(`/api/stations/${id}`, {
    method: 'DELETE'
  })
  return true
}
