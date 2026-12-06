// Thin wrapper around the endpoints in docs/api.md.
// Every function returns parsed JSON or throws an Error with the server's message.

const TOKEN_KEY = 'xmum_token';
const USER_KEY = 'xmum_user';

export function getToken() { return localStorage.getItem(TOKEN_KEY); }

export function getUser() {
  const raw = localStorage.getItem(USER_KEY);
  return raw ? JSON.parse(raw) : null;
}

function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function request(method, path, body) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  // FormData sets its own multipart Content-Type; only set JSON ourselves.
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  const res = await fetch(path, { method, headers, body });
  if (res.status === 204) return null;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) clearSession(); // token expired
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function login(username, password) {
  const data = await request('POST', '/api/login', { username, password });
  saveSession(data.token, data.user);
  return data.user;
}

export async function logout() {
  try { await request('POST', '/api/logout'); } finally { clearSession(); }
}

export const me = () => request('GET', '/api/me');

export function listPosts({ limit = 20, before } = {}) {
  const params = new URLSearchParams({ limit });
  if (before) params.set('before', before);
  return request('GET', `/api/posts?${params}`);
}

export function createPost(content, imageFile) {
  const form = new FormData();
  form.append('content', content);
  if (imageFile) form.append('image', imageFile);
  return request('POST', '/api/posts', form);
}

export const deletePost = (id) => request('DELETE', `/api/posts/${id}`);
