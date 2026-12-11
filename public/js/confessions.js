// Confessions page: anonymous posts. The API never returns an author, and this page
// never asks for or shows one; `mine` is only used for the "Your confession" badge.
import { getUser, listConfessions, createConfession } from './api.js';
import { renderNav } from './nav.js';
import { icon, timeEl, refreshTimes } from './ui.js';

const PAGE_SIZE = 20;
const MAX_CHARS = 500;
const NEAR_LIMIT = 450;

const $ = (id) => document.getElementById(id);
const page = $('confessions-page');
const list = $('confession-list');
const form = $('confession-form');
const contentEl = $('confession-content');
const countEl = $('confession-count');
const submitBtn = $('confession-submit');
const errorEl = $('confession-error');
const statusEl = $('confession-status');
const retryBtn = $('confession-retry');
const loadMoreBtn = $('confession-load-more');

let oldestId = null;
let tempId = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setState(state, message = '') {
  page.dataset.state = state;
  statusEl.textContent = message;
  retryBtn.hidden = state !== 'error';
}

function refreshEmpty() {
  if (!list.children.length) setState('empty', 'No confessions yet. Be the first to share one.');
  else if (page.dataset.state === 'empty') setState('ready');
}

function renderAuth() {
  const user = getUser();
  form.hidden = !user;
  $('confession-login-prompt').hidden = !!user;
  renderNav();
}

function renderConfession(c, { pending = false } = {}) {
  const card = el('article', 'card post confession');
  card.id = pending ? `confession-pending-${c.id}` : `confession-${c.id}`;
  card.dataset.id = c.id;
  card.dataset.testid = 'confession';
  if (pending) { card.classList.add('is-pending'); card.setAttribute('aria-busy', 'true'); }

  const header = el('div', 'post-header');
  const mask = el('span', 'avatar avatar-md mask-avatar');
  mask.setAttribute('aria-hidden', 'true');
  mask.append(icon('mask'));
  const meta = el('div', 'post-meta');
  const nameRow = el('div', 'post-name-row');
  nameRow.append(el('span', 'post-author', 'Anonymous'));
  if (c.mine) {
    const badge = el('span', 'badge', 'Your confession');
    badge.dataset.testid = 'mine-badge';
    nameRow.append(badge);
  }
  const sub = el('div', 'post-sub');
  sub.append(pending ? el('span', 'meta', 'Posting…') : timeEl(c.created_at));
  meta.append(nameRow, sub);
  header.append(mask, meta);

  const content = el('p', 'post-content', c.content);
  content.dataset.testid = 'confession-content';
  card.append(header, content);
  return card;
}

async function load({ reset = false } = {}) {
  if (reset) { list.replaceChildren(); oldestId = null; }
  setState('loading', 'Loading…');
  loadMoreBtn.hidden = true;
  try {
    const { confessions } = await listConfessions({ limit: PAGE_SIZE, before: oldestId });
    confessions.forEach((c) => list.append(renderConfession(c)));
    if (confessions.length) oldestId = confessions[confessions.length - 1].id;
    loadMoreBtn.hidden = confessions.length < PAGE_SIZE;
    if (list.children.length) setState('ready'); else refreshEmpty();
  } catch (err) {
    setState('error', `Could not load confessions: ${err.message}`);
  }
}

loadMoreBtn.addEventListener('click', () => load());
retryBtn.addEventListener('click', () => load({ reset: !list.children.length }));

function updateComposer() {
  const n = contentEl.value.length;
  countEl.textContent = `${n} / ${MAX_CHARS}`;
  countEl.classList.toggle('is-near-limit', n >= NEAR_LIMIT);
  submitBtn.disabled = !contentEl.value.trim();
}
contentEl.addEventListener('input', updateComposer);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.hidden = true;
  const content = contentEl.value.trim();
  if (!content) return;

  // Optimistic: show it at the top right away, then swap in the server's version.
  const temp = renderConfession({ id: ++tempId, content, created_at: new Date().toISOString(), mine: true }, { pending: true });
  list.prepend(temp);
  refreshEmpty();
  form.reset();
  updateComposer();
  submitBtn.disabled = true;
  try {
    const saved = await createConfession(content);
    temp.replaceWith(renderConfession(saved));
  } catch (err) {
    temp.remove();
    refreshEmpty();
    contentEl.value = content;
    errorEl.textContent = err.message;
    errorEl.hidden = false;
    if (err.status === 401) { renderAuth(); location.href = '/login.html'; }
  } finally {
    updateComposer();
  }
});

setInterval(() => refreshTimes(list), 60_000);

renderAuth();
updateComposer();
load();
