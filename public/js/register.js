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
const USERNAME_RE = /^[A-Za-z0-9]{3,30}$/;  // FE-1 / HB-01 fixed: minimum 3, same as the server (was {2,30})
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
// Campus email = student ID + @xmu.edu.my, e.g. SWE2409151@xmu.edu.my:
// 3 letters, then 7 digits, any letter case. Same rule as the server.
const CAMPUS_EMAIL_RE = /^[A-Za-z]{3}[0-9]{7}@xmu\.edu\.my$/i;
const byteLength = (s) => new TextEncoder().encode(s).length;

// Returns { fieldName: message } for every problem found ({} means the form is valid).
function checkForm(v) {
  const errors = {};

  if (!USERNAME_RE.test(v.username))
    errors.username = 'Username must be 3-30 characters and contain only letters and numbers.';

  if (!v.display_name)
    errors.display_name = 'Please enter a display name.';
  else if (byteLength(v.display_name) > 100)
    errors.display_name = 'Display name is too long.';

  if (!EMAIL_RE.test(v.email))
    errors.email = 'Please enter a valid email address.';
  else if (!CAMPUS_EMAIL_RE.test(v.email))
    errors.email = 'Please use your campus email: your student ID (3 letters and 7 digits) followed by @xmu.edu.my (e.g. SWE2409151@xmu.edu.my).';

  const p = v.password;
  if (p.length < 8 || !/[0-9]/.test(p) || !/[^A-Za-z0-9\s]/.test(p))
    errors.password = 'Password must contain at least 8 characters, 1 number and 1 special character.';

  if (p !== v.confirm_password)
    errors.confirm_password = 'Passwords do not match.';

  return errors;   // {} means the form is valid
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

// Client-side problems: mark every bad field, list every message (one per line)
// in the alert box, and move focus to the first bad field.
function showErrors(errors) {
  const names = Object.keys(field).filter((name) => errors[name]);   // keep form order
  errorEl.textContent = names.map((name) => errors[name]).join('\n');
  errorEl.hidden = false;
  names.forEach((name) => field[name].setAttribute('aria-invalid', 'true'));
  field[names[0]].focus();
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

  const errors = checkForm(values);
  if (Object.keys(errors).length) return showErrors(errors);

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
