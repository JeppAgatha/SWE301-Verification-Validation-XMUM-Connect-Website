// The only file that talks to the backend. Endpoints are described in docs/api.md.
//
// api(method, path, body) returns the parsed JSON body (or null for 204),
// or throws an Error whose message is the server's `error` text and whose
// `status` is the HTTP status (0 when the server could not be reached).

const TOKEN_KEY = 'xmum_token';
const USER_KEY = 'xmum_user';

export function getToken() { return localStorage.getItem(TOKEN_KEY); }

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY)) || null;
  } catch {
    return null;
  }
}

function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

// Keep the stored user in step after a profile change (name, picture, ...),
// so the navigation shows the new values without logging in again.
export function updateStoredUser(fields) {
  const user = getUser();
  if (!user) return;
  localStorage.setItem(USER_KEY, JSON.stringify({ ...user, ...fields }));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export async function api(method, path, body) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  // FormData sets its own multipart Content-Type; only set JSON ourselves.
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(path, { method, headers, body });
  } catch {
    const err = new Error('Cannot reach the server. Check your connection and try again.');
    err.status = 0;
    throw err;
  }
  if (res.status === 204) return null;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) clearSession(); // token expired or logged out elsewhere
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---- Accounts --------------------------------------------------------------

// fields: { username, display_name, email, password, confirm_password }
// Does not log in: the server returns no token.
export const register = (fields) => api('POST', '/api/register', fields);

export async function login(username, password) {
  const data = await api('POST', '/api/login', { username, password });
  saveSession(data.token, data.user);
  return data.user;
}

export async function logout() {
  try { await api('POST', '/api/logout'); } finally { clearSession(); }
}

export const me = () => api('GET', '/api/me');

// ---- Posts -----------------------------------------------------------------

// feed: undefined (everyone) or 'following' (PROPOSED, docs/api.md).
export function listPosts({ limit = 20, before, feed } = {}) {
  const params = new URLSearchParams({ limit });
  if (before) params.set('before', before);
  if (feed) params.set('feed', feed);
  return api('GET', `/api/posts?${params}`);
}

export function createPost(content, imageFile) {
  const form = new FormData();
  form.append('content', content);
  if (imageFile) form.append('image', imageFile);
  return api('POST', '/api/posts', form);
}

export const deletePost = (id) => api('DELETE', `/api/posts/${id}`);

// ---- PROPOSED endpoints (docs/api.md, "PROPOSED"; mock server only for now) --

// -> { liked, like_count }
export const likePost = (id) => api('POST', `/api/posts/${id}/like`);
export const unlikePost = (id) => api('DELETE', `/api/posts/${id}/like`);

// -> { comments: [...] } / the new comment
export const listComments = (postId) => api('GET', `/api/posts/${postId}/comments`);
export const addComment = (postId, content) => api('POST', `/api/posts/${postId}/comments`, { content });

// -> { following }
export const followUser = (id) => api('POST', `/api/users/${id}/follow`);
export const unfollowUser = (id) => api('DELETE', `/api/users/${id}/follow`);

// -> { users: [...] }
export const listSuggestions = (limit = 5) => api('GET', `/api/users/suggestions?${new URLSearchParams({ limit })}`);

// -> { confessions: [...] } / the new confession. Confessions never carry an author.
export function listConfessions({ limit = 20, before } = {}) {
  const params = new URLSearchParams({ limit });
  if (before) params.set('before', before);
  return api('GET', `/api/confessions?${params}`);
}
export const createConfession = (content) => api('POST', '/api/confessions', { content });

// ---- Profiles ----------------------------------------------------------------

// Real (server/main.cpp). Both fields are required strings, up to 500 characters
// each; '' clears one. -> the updated User (with email, avatar_url, bio, hobbies)
export const updateProfile = ({ bio, hobbies }) => api('PUT', '/api/profile', { bio, hobbies });

// Real. JPEG, PNG, WebP or GIF up to 2 MB (XC-10), sent as the multipart field "image".
// -> the updated User, including the new avatar_url
export function uploadAvatar(file) {
  const form = new FormData();
  form.append('image', file);
  return api('POST', '/api/profile/avatar', form);
}

// PROPOSED (docs/api.md): someone's public profile -> Profile
export const getProfile = (id) => api('GET', `/api/users/${id}`);

// PROPOSED: one user's posts, newest first -> { posts: [...] }
export function listUserPosts(id, { limit = 20, before } = {}) {
  const params = new URLSearchParams({ limit });
  if (before) params.set('before', before);
  return api('GET', `/api/users/${id}/posts?${params}`);
}

// True when the server has no such route at all (404 "Not found"), as opposed
// to a 404 about a missing record such as "User not found".
export const isMissingRoute = (err) => err.status === 404 && err.message === 'Not found';
