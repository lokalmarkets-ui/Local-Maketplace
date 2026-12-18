const API_BASE = (import.meta.env.VITE_ADMIN_API_URL || '/api').replace(/\/+$/, '');
let accessToken = null;
let refreshRequest = null;

export function setAccessToken(token) {
  accessToken = token || null;
}

async function decodeResponse(response) {
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || `Request failed (${response.status})`);
    error.status = response.status;
    error.details = payload.details;
    throw error;
  }
  return payload;
}

async function refreshAccessToken() {
  if (!refreshRequest) {
    refreshRequest = fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    })
      .then(decodeResponse)
      .then((response) => {
        accessToken = response?.data?.accessToken || null;
        return accessToken;
      })
      .catch(() => {
        accessToken = null;
        return null;
      })
      .finally(() => {
        refreshRequest = null;
      });
  }
  return refreshRequest;
}

export async function apiRequest(path, options = {}) {
  const url = `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
  const send = () => {
    const headers = new Headers(options.headers || {});
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, { ...options, headers, credentials: 'include' });
  };

  let response = await send();
  if (response.status === 401 && !path.startsWith('/auth/')) {
    const token = await refreshAccessToken();
    if (token) response = await send();
  }
  return decodeResponse(response);
}

export async function login(credentials) {
  const result = await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });
  setAccessToken(result.data.accessToken);
  return result.data.admin;
}

export async function restoreSession() {
  const token = await refreshAccessToken();
  if (!token) return null;
  const response = await apiRequest('/auth/me');
  return response.data;
}

export async function logout() {
  try {
    await apiRequest('/auth/logout', { method: 'POST' });
  } finally {
    setAccessToken(null);
  }
}

export function canAccess(user, permission) {
  return Boolean(user && (
    user.role === 'Super Admin'
    || user.permissions?.includes('*')
    || user.permissions?.includes(permission)
  ));
}
