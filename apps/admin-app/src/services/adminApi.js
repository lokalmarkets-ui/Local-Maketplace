export function resolveApiBase(rawUrl, isProd = Boolean(import.meta.env?.PROD)) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';

  if (!trimmed) {
    if (isProd) {
      return {
        apiBase: null,
        error: 'VITE_ADMIN_API_URL is not configured for this production build. Set it to your backend API URL ending in /api and redeploy.',
      };
    }
    return { apiBase: '/api', error: null };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      apiBase: null,
      error: 'VITE_ADMIN_API_URL must be a valid absolute http(s) URL.',
    };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return {
      apiBase: null,
      error: 'VITE_ADMIN_API_URL must use http:// or https://.',
    };
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  const apiPath = normalizedPath.endsWith('/api') ? normalizedPath : `${normalizedPath}/api`;
  return {
    apiBase: `${parsed.origin}${apiPath}`,
    error: null,
  };
}

export function buildApiUrl(apiBase, path) {
  const cleanBase = String(apiBase || '').replace(/\/+$/, '');
  let cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (cleanBase.endsWith('/api') && (cleanPath === '/api' || cleanPath.startsWith('/api/'))) {
    cleanPath = cleanPath.slice(4) || '/';
  }
  return `${cleanBase}${cleanPath}`;
}

export function createAdminApi({
  rawApiUrl = import.meta.env?.VITE_ADMIN_API_URL,
  isProd = Boolean(import.meta.env?.PROD),
  fetchImpl = globalThis.fetch,
} = {}) {
  const resolved = resolveApiBase(rawApiUrl, isProd);
  let accessToken = null;
  let refreshRequest = null;

  function assertConfigured() {
    if (!resolved.apiBase) {
      const error = new Error(resolved.error || 'Admin API base URL is not configured.');
      error.code = 'API_CONFIG_ERROR';
      throw error;
    }
    return resolved.apiBase;
  }

  function setAccessToken(token) {
    accessToken = token || null;
  }

  function getApiConfigError() {
    return resolved.error;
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
    if (!resolved.apiBase) {
      accessToken = null;
      return null;
    }
    if (!refreshRequest) {
      const refreshUrl = buildApiUrl(resolved.apiBase, '/auth/refresh');
      refreshRequest = fetchImpl(refreshUrl, {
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

  async function apiRequest(path, options = {}) {
    const apiBase = assertConfigured();
    const url = buildApiUrl(apiBase, path);
    const send = () => {
      const headers = new Headers(options.headers || {});
      if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
      if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      return fetchImpl(url, { ...options, headers, credentials: 'include' });
    };

    let response = await send();
    if (response.status === 401 && !path.startsWith('/auth/')) {
      const token = await refreshAccessToken();
      if (token) response = await send();
    }
    return decodeResponse(response);
  }

  async function login(credentials) {
    const result = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    setAccessToken(result.data.accessToken);
    return result.data.admin;
  }

  async function restoreSession() {
    assertConfigured();
    const token = await refreshAccessToken();
    if (!token) return null;
    const response = await apiRequest('/auth/me');
    return response.data;
  }

  async function logout() {
    try {
      if (resolved.apiBase) {
        await apiRequest('/auth/logout', { method: 'POST' });
      }
    } finally {
      setAccessToken(null);
    }
  }

  return {
    apiBase: resolved.apiBase,
    getApiConfigError,
    setAccessToken,
    apiRequest,
    login,
    restoreSession,
    logout,
  };
}

const defaultClient = createAdminApi();

export const getApiConfigError = defaultClient.getApiConfigError;
export const setAccessToken = defaultClient.setAccessToken;
export const apiRequest = defaultClient.apiRequest;
export const login = defaultClient.login;
export const restoreSession = defaultClient.restoreSession;
export const logout = defaultClient.logout;

export function canAccess(user, permission) {
  return Boolean(user && (
    user.role === 'Super Admin'
    || user.permissions?.includes('*')
    || user.permissions?.includes(permission)
  ));
}
