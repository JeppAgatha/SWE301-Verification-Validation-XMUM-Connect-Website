// Shared navigation. Every page has an empty <header id="topbar">; app pages
// (Home, Confessions, Profile) also have an empty <aside id="sidebar">.
// User text is set with textContent only.
//
// There is exactly one <nav id="nav">, so ids stay unique:
//   - app pages: in the sidebar (left column; fixed bottom tab bar on phones)
//   - other pages (login, register): in the top bar, as before
// The top bar always shows the logo.

import { getUser, logout } from './api.js';
import { avatar, icon } from './ui.js';

// Icon + label. The element's text is exactly `label`; the icon is aria-hidden.
function navLabel(el, label, iconName) {
  const text = document.createElement('span');
  text.className = 'nav-label';
  text.textContent = label;
  el.append(icon(iconName, 'icon nav-icon'), text);
}

function link(id, href, label, iconName, extraClass = '') {
  const a = document.createElement('a');
  a.id = id;
  a.href = href;
  a.className = `nav-item ${extraClass}`.trim();
  navLabel(a, label, iconName);
  // Mark the current page for screen readers and styling.
  // A link with a query (Profile: ?id=<me>) only counts when the query matches too,
  // so someone else's profile does not light up "Profile".
  const url = new URL(href, location.href);
  if (url.pathname === location.pathname && (!url.search || url.search === location.search)) a.setAttribute('aria-current', 'page');
  return a;
}

function brand() {
  const a = document.createElement('a');
  a.href = '/';
  a.className = 'brand';
  a.id = 'nav-brand';
  // Logo image is decorative (alt=""); the sr-only text keeps the link's
  // name and textContent exactly "XMUM Connect".
  const logo = document.createElement('img');
  logo.className = 'brand-logo';
  logo.src = '/img/logo-wordmark.png';
  logo.alt = '';
  logo.width = 538;
  logo.height = 96;
  const word = document.createElement('span');
  word.className = 'sr-only';
  word.textContent = 'XMUM Connect';
  a.append(logo, word);
  return a;
}

export function renderNav() {
  const header = document.getElementById('topbar');
  if (!header) return;
  header.className = 'topbar';
  const sidebar = document.getElementById('sidebar');

  const nav = document.createElement('nav');
  nav.id = 'nav';
  nav.setAttribute('aria-label', 'Main');
  if (sidebar) nav.className = 'side-nav';

  const user = getUser();
  // Home and Confessions are readable without logging in, so app pages show them to everyone.
  if (sidebar) {
    nav.append(
      link('nav-feed', '/', 'Home', 'home'),
      link('nav-confessions', '/confessions.html', 'Confessions', 'confession'),
    );
  }

  if (user) {
    if (!sidebar) nav.append(link('nav-feed', '/', 'Home', 'home'));
    // PROFILE PAGE NOT BUILT YET: this link 404s until profile.html exists.
    nav.append(link('nav-profile', `/profile.html?id=${encodeURIComponent(user.id)}`, 'Profile', 'user'));

    const out = document.createElement('button');
    out.type = 'button';
    out.id = 'logout-btn';
    out.className = 'nav-item';
    navLabel(out, 'Log out', 'logout');
    out.addEventListener('click', async () => {
      out.disabled = true;
      try { await logout(); } catch { /* session is cleared anyway */ }
      location.href = '/login.html';
    });

    // Avatar beside #whoami so #whoami's text stays exactly "Hi, <name>".
    const who = document.createElement('span');
    who.id = 'whoami';
    who.textContent = `Hi, ${user.display_name}`;
    const handle = document.createElement('span');
    handle.className = 'nav-handle';
    handle.textContent = `@${user.username}`;
    const names = document.createElement('span');
    names.className = 'nav-user-names';
    names.append(who, handle);
    const userBox = document.createElement('span');
    userBox.className = 'nav-item nav-user';
    userBox.append(avatar(user.display_name, sidebar ? 'md' : 'sm', sidebar ? '' : 'avatar-on-dark', user.avatar_url), names);

    nav.append(out, userBox);
  } else {
    nav.append(
      link('login-link', '/login.html', 'Log in', 'login'),
      link('register-link', '/register.html', 'Register', 'register', 'nav-cta'),
    );
  }

  if (sidebar) {
    header.replaceChildren(brand());
    sidebar.replaceChildren(nav);
  } else {
    header.replaceChildren(brand(), nav);
  }
}

renderNav();
