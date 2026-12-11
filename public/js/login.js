import { login, getToken } from './api.js';

// Already logged in? Go straight to the feed.
if (getToken()) location.replace('/');

const form = document.getElementById('login-form');
const errorEl = document.getElementById('login-error');
const noticeEl = document.getElementById('login-notice');
const submitBtn = document.getElementById('login-submit');

// Coming from register.html: show a success notice and fill in the username.
const params = new URLSearchParams(location.search);
if (params.get('registered') === '1') {
  noticeEl.textContent = 'Account created. You can log in now.';
  noticeEl.hidden = false;
  const username = params.get('username');
  if (username) {
    form.username.value = username;
    form.password.focus();
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.hidden = true;
  submitBtn.disabled = true;

  try {
    await login(form.username.value.trim(), form.password.value);
    location.href = '/';
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.hidden = false;
  } finally {
    submitBtn.disabled = false;
  }
});
