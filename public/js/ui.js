// Presentation helpers shared by every page: avatars, inline SVG icons,
// relative times, a toast message and password show/hide toggles. No API calls and no app logic live here.
// Everything is built with DOM APIs; user text only ever goes in textContent.

const SVG_NS = 'http://www.w3.org/2000/svg';

// 24x24 stroke icons (paths only, drawn in currentColor).
const ICONS = {
  home: ['M3 10.5 12 3l9 7.5', 'M5 9.5V20h5v-6h4v6h5V9.5'],
  login: ['M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4', 'M10 17l5-5-5-5', 'M15 12H3'],
  register: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', 'M19 8v6', 'M22 11h-6'],
  logout: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'M16 17l5-5-5-5', 'M21 12H9'],
  camera: ['M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z',
    'M12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z'],
  trash: ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6', 'M10 11v6', 'M14 11v6'],
  heart: ['M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2 0 3.5 1.1 5 3 1.5-1.9 3-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z'],
  comment: ['M21 11.5a8.5 8.5 0 0 1-12.3 7.6L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5Z'],
  user: ['M20 21v-1.5a4.5 4.5 0 0 0-4.5-4.5h-7A4.5 4.5 0 0 0 4 19.5V21', 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z'],
  confession: ['M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1Z', 'M8.5 10.5h.01', 'M12 10.5h.01', 'M15.5 10.5h.01'],
  mask: ['M3 7c3-1.5 6-1.5 9 0 3-1.5 6-1.5 9 0v4c0 4.5-4 8-9 8s-9-3.5-9-8V7Z', 'M7.5 11.5h2.5', 'M14 11.5h2.5'],
  x: ['M6 6l12 12', 'M18 6 6 18'],
  refresh: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7'],
  arrowUp: ['M12 19V5', 'M5 12l7-7 7 7'],
};

// Returns a decorative <svg> (aria-hidden) for one of the ICONS above.
export function icon(name, className = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of ICONS[name] || []) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

// First letter of a name, uppercased ("?" if there is none).
export function initial(name) {
  const first = [...String(name ?? '').trim()][0];
  return first ? first.toLocaleUpperCase() : '?';
}

// Circular avatar. size: 'sm' (32px), 'md' (40px) or 'lg' (56px).
// Shows the photo when the user has one (avatar_url), otherwise the initial.
// Decorative: the name is always shown as text next to it.
export function avatar(name, size = 'md', extraClass = '', photoUrl = null) {
  const el = document.createElement('span');
  el.className = `avatar avatar-${size} ${extraClass}`.trim();
  el.setAttribute('aria-hidden', 'true');
  el.textContent = initial(name);
  if (photoUrl) {
    const img = document.createElement('img');
    img.className = 'avatar-img';
    img.src = photoUrl;
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => img.remove()); // fall back to the initial
    el.append(img);
  }
  return el;
}

// ---- Time --------------------------------------------------------------------

// "just now", "5m ago", "2h ago", "3d ago", then "Dec 3" / "Dec 3, 2025".
export function timeAgo(iso, now = Date.now()) {
  const then = new Date(iso);
  const s = Math.round((now - then.getTime()) / 1000);
  if (Number.isNaN(s)) return '';
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  const sameYear = then.getFullYear() === new Date(now).getFullYear();
  return then.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

// Full date for the title attribute, e.g. "Wednesday, 10 December 2026 at 15:25".
export const fullDate = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' });

// <time> with relative text, full date on hover and a machine-readable datetime.
export function timeEl(iso, className = 'meta') {
  const t = document.createElement('time');
  t.className = className;
  t.dateTime = iso;
  t.title = fullDate(iso);
  t.textContent = timeAgo(iso);
  return t;
}

// Refresh the relative text of every <time datetime> made by timeEl (call from a timer).
export function refreshTimes(root = document) {
  root.querySelectorAll('time[datetime]').forEach((t) => { t.textContent = timeAgo(t.dateTime); });
}

// ---- Toast -------------------------------------------------------------------

// Short message at the bottom of the screen, e.g. when an action was rolled back.
// Needs <div id="toast" class="toast" role="status" hidden></div> on the page.
let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

// Password show/hide: <button type="button" class="pw-toggle" aria-controls="<input id>">.
// Only the input's type changes; its id, name and autocomplete stay as they are.
export function initPasswordToggles(root = document) {
  root.querySelectorAll('button.pw-toggle[aria-controls]').forEach((btn) => {
    const input = document.getElementById(btn.getAttribute('aria-controls'));
    if (!input || btn.dataset.ready) return;
    btn.dataset.ready = '1';
    btn.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
    });
  });
}

initPasswordToggles();

// ---- Programme and intake ------------------------------------------------------
// A campus email is the student ID + @xmu.edu.my, e.g. SWE2409151: programme
// code SWE, then YYMM of the intake (24 09 = September 2024), then a number.
// The server only sends an email for the signed-in user, so for other people
// this uses `major` / `intake_year` if the server provides them (PROPOSED).
// Add programme codes here as you learn them; unknown codes are shown as is.
const PROGRAMMES = {
  SWE: 'Software Engineering',
};
const STUDENT_ID_RE = /^([A-Za-z]{3})(\d{2})(\d{2})\d{3}@xmu\.edu\.my$/i;

// -> { major, intake_year, intake_month } (each null when unknown)
export function studentInfo(user) {
  const m = STUDENT_ID_RE.exec(user?.email || '');
  const code = m ? m[1].toUpperCase() : null;
  const month = m ? Number(m[3]) : 0;
  const fromEmail = m && month >= 1 && month <= 12;
  const intake_year = user?.intake_year || (fromEmail ? 2000 + Number(m[2]) : null);
  return {
    major: user?.major || (code ? PROGRAMMES[code] || code : null),
    intake_year,
    // The month only comes from the email, so only use it with the email's year.
    intake_month: fromEmail && intake_year === 2000 + Number(m[2]) ? month : null,
  };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
// "September 2024", or just "2024" when the month is unknown.
export function intakeLabel({ intake_year, intake_month }) {
  if (!intake_year) return '';
  return intake_month ? `${MONTHS[intake_month - 1]} ${intake_year}` : String(intake_year);
}

// XC-08: try to decode the chosen file as an image before upload, so a corrupt or
// renamed file is caught in the browser. Usability only: the server checks the bytes too.
export function canDecodeImage(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img.naturalWidth > 0); };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(false); };
    img.src = url;
  });
}
