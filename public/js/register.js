import { register, getToken } from './api.js';

// Already logged in? Nothing to register.
if (getToken()) location.replace('/');

const form = document.getElementById('register-form');
const errorEl = document.getElementById('register-error');
const submitBtn = document.getElementById('register-submit');
const field = {
  username: document.getElementById('reg-username'),
  display_name: document.getElementById('reg-display-name'),
  email: document.getElementById('reg-email'),
  password: document.getElementById('reg-password'),
  confirm_password: document.getElementById('reg-confirm-password'),
};

// Same rules as the server (docs/api.md). These are for quick feedback only;
// the server checks everything again and its message wins.
const USERNAME_RE = /^[A-Za-z0-9]{3,30}$/;
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const byteLength = (s) => new TextEncoder().encode(s).length;

// Returns [fieldName, message] for the first problem, or null.
function checkForm(v) {
  if (!USERNAME_RE.test(v.username))
    return ['username', 'Username must be 3-30 characters and contain only letters and numbers.'];
  if (!v.display_name) return ['display_name', 'Please enter a display name.'];
  if (byteLength(v.display_name) > 100) return ['display_name', 'Display name is too long.'];
  if (!EMAIL_RE.test(v.email)) return ['email', 'Please enter a valid email address.'];
  const p = v.password;
  if (p.length < 8 || !/[0-9]/.test(p) || !/[^A-Za-z0-9\s]/.test(p))
    return ['password', 'Password must contain at least 8 characters, 1 number and 1 special character.'];
  if (p !== v.confirm_password) return ['confirm_password', 'Passwords do not match.'];
  return null;
}

// Guess which field a server message is about, to highlight it.
function fieldForServerMessage(message) {
  const m = message.toLowerCase();
  if (m.startsWith('username or email')) return null;
  if (m.includes('username')) return 'username';
  if (m.includes('display name')) return 'display_name';
  if (m.includes('email')) return 'email';
  if (m.includes('do not match')) return 'confirm_password';
  if (m.includes('password')) return 'password';
  return null;
}

function showError(message, fieldName) {
  errorEl.textContent = message;
  errorEl.hidden = false;
  if (fieldName) {
    field[fieldName].setAttribute('aria-invalid', 'true');
    field[fieldName].focus();
  }
}

function clearErrors() {
  errorEl.hidden = true;
  errorEl.textContent = '';
  Object.values(field).forEach((el) => el.removeAttribute('aria-invalid'));
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors();

  const values = {
    username: field.username.value.trim(),
    display_name: field.display_name.value.trim(),
    email: field.email.value.trim(),
    password: field.password.value,
    confirm_password: field.confirm_password.value,
  };

  const problem = checkForm(values);
  if (problem) return showError(problem[1], problem[0]);

  submitBtn.disabled = true;
  try {
    const { user } = await register(values);
    const next = new URLSearchParams({ registered: '1', username: user.username });
    location.href = `/login.html?${next}`;
  } catch (err) {
    showError(err.message, fieldForServerMessage(err.message));
    submitBtn.disabled = false;
  }
});
