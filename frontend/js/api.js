const TOKEN_KEY = 'leonestar_token';
const USER_KEY = 'leonestar_user';
export const API_BASE =
  window.LEONESTAR_API_URL ||
  (location.port === '5500'
    ? 'http://localhost:5000'
    : 'https://leonestar-backend.onrender.com');


const NO_AUTO_LOGOUT = ['/auth/login', '/auth/change-password'];

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch (error) {
    return null;
  }
}

export function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function saveUser(user) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function logout() {
  clearSession();
  location.href = '/login.html';
}


export async function api(path, { method = 'GET', body, signal } = {}) {
  const headers = {};
  const token = getToken();

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;

  try {
    response = await fetch(`${API_BASE}/api${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    throw new Error('Cannot reach the server. Check that the backend is running.');
  }

  let data = null;

  try {
    data = await response.json();
  } catch (error) {
  
  }

  if (!response.ok) {
    if (response.status === 401 && !NO_AUTO_LOGOUT.includes(path)) {
      logout();
    }

    const error = new Error((data && data.message) || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }

  return data;
}
