// Home page: "For You" / "Following" feeds of normal posts (confessions live on confessions.html).
// Every request goes through api.js; user text is only ever set with textContent.
import { getUser, listPosts, createPost, listSuggestions } from './api.js';
import { renderNav } from './nav.js';
import { avatar, refreshTimes, toast, canDecodeImage } from './ui.js';
import {
  el, requireLogin, handleAuthError, reduceMotion, renderPost as renderCard,
  paintLike, setCount, followButton, authorLine, profileLink,
} from './posts.js';

const PAGE_SIZE = 20;
const MAX_CHARS = 500;
const NEAR_LIMIT = 450;                       // counter turns red from here (styling only)
const MAX_IMAGE = 2 * 1024 * 1024;            // XC-04 / HB-02 fixed: 2 MB = 2,097,152 bytes (was 2 * 1000 * 1000)
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']; // AT-FR03-025: GIF added, same as the server
const POLL_MS = 45_000;

const $ = (id) => document.getElementById(id);
const page = $('feed-page');
const feed = $('feed');
const form = $('post-form');
const contentEl = $('post-content');
const imageEl = $('post-image');
const previewWrap = $('image-preview-wrap');
const previewEl = $('image-preview');
const charCount = $('char-count');
const postError = $('post-error');
const submitBtn = $('post-submit');
const loadMoreBtn = $('load-more');
const statusEl = $('feed-status');
const retryBtn = $('feed-retry');
const emptyLink = $('feed-empty-link');
const newPostsBtn = $('new-posts');
const tabs = [...document.querySelectorAll('.feed-tab')];

let tab = 'for-you';
let oldestId = null;          // paging cursor for "Load more"
let newestId = 0;             // highest post id shown, for polling
let loadToken = 0;            // ignores responses from a tab the user already left
let queued = [];              // new posts found by polling, shown when the pill is clicked
let tempId = 0;

const me = () => getUser();

// Post cards come from posts.js; a deleted card may leave the feed empty.
const renderPost = (post, opts = {}) => renderCard(post, { ...opts, onRemoved: refreshEmpty });

// ---- Page states ----------------------------------------------------------------
// data-state drives the skeleton / empty art / error styling in style.css.
function setState(state, message = '') {
  page.dataset.state = state;
  statusEl.textContent = message;
  retryBtn.hidden = state !== 'error';
  emptyLink.hidden = !(state === 'empty' && tab === 'following');
}

function emptyMessage() {
  return tab === 'following'
    ? "You're not following anyone yet"
    : 'Nothing here yet. Follow people to fill your feed.';
}

function refreshEmpty() {
  if (!feed.children.length) setState('empty', emptyMessage());
  else if (page.dataset.state === 'empty') setState('ready');
}

// ---- Auth-dependent parts (the navigation itself is drawn by nav.js) ------------
function renderAuth() {
  const user = me();
  form.hidden = !user;
  $('login-prompt').hidden = !!user;
  $('composer-avatar').replaceChildren(...(user ? [avatar(user.display_name, 'md', '', user.avatar_url)] : []));
  renderNav();
}

// ---- Loading the feed --------------------------------------------------------------
function trackNewest(posts) {
  for (const p of posts) if (typeof p.id === 'number' && p.id > newestId) newestId = p.id;
}

async function loadPosts({ reset = false } = {}) {
  const token = ++loadToken;
  if (reset) {
    feed.replaceChildren();
    oldestId = null;
    newestId = 0;
    queued = [];
    newPostsBtn.hidden = true;
  }
  setState('loading', 'Loading…');
  loadMoreBtn.hidden = true;
  try {
    const { posts } = await listPosts({ limit: PAGE_SIZE, before: oldestId, feed: tab === 'following' ? 'following' : undefined });
    if (token !== loadToken) return;                   // the user switched tabs meanwhile
    posts.forEach((p) => feed.append(renderPost(p)));
    if (posts.length) oldestId = posts[posts.length - 1].id;
    trackNewest(posts);
    loadMoreBtn.hidden = posts.length < PAGE_SIZE;
    if (feed.children.length) setState('ready'); else setState('empty', emptyMessage());
  } catch (err) {
    if (token !== loadToken) return;
    if (handleAuthError(err)) return;
    setState('error', `Could not load posts: ${err.message}`);
  }
}

// ---- Tabs ----------------------------------------------------------------------------
function selectTab(name, { focus = false } = {}) {
  if (name === 'following' && !requireLogin()) return;
  if (name === tab) return;
  tab = name;
  page.dataset.tab = name;
  for (const t of tabs) {
    const active = t.dataset.tab === name;
    t.setAttribute('aria-selected', String(active));
    t.tabIndex = active ? 0 : -1;
    if (active) { feed.setAttribute('aria-labelledby', t.id); if (focus) t.focus(); }
  }
  loadPosts({ reset: true });
}

tabs.forEach((t, i) => {
  t.addEventListener('click', () => selectTab(t.dataset.tab));
  t.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(next.dataset.tab, { focus: true });
  });
});

loadMoreBtn.addEventListener('click', () => loadPosts());
retryBtn.addEventListener('click', () => loadPosts({ reset: !feed.children.length }));

// ---- Auto-refresh (polling every 45 s while the tab is visible) ----------------------
function syncCounts(posts) {
  for (const p of posts) {
    const card = document.getElementById(`post-${p.id}`);
    if (!card) continue;
    const like = card.querySelector('[data-testid="like-button"]');
    if (like && !like.dataset.busy) {
      paintLike(like, !!p.liked_by_me);
      setCount(like.querySelector('[data-testid="like-count"]'), p.like_count);
    }
    const section = card.querySelector('.comments');
    if (section?.hidden) setCount(card.querySelector('[data-testid="comment-count"]'), p.comment_count);
  }
}

async function poll() {
  refreshTimes(feed);
  if (document.hidden || page.dataset.state === 'loading' || page.dataset.state === 'error') return;
  const token = loadToken;
  try {
    const { posts } = await listPosts({ limit: PAGE_SIZE, feed: tab === 'following' ? 'following' : undefined });
    if (token !== loadToken) return;
    syncCounts(posts);
    const seen = new Set(queued.map((p) => p.id));
    const fresh = posts.filter((p) => p.id > newestId && !seen.has(p.id) && !document.getElementById(`post-${p.id}`));
    if (!fresh.length) return;
    queued = [...fresh, ...queued].sort((a, b) => b.id - a.id);
    $('new-posts-label').textContent = queued.length === 1 ? 'Show 1 new post' : `Show ${queued.length} new posts`;
    newPostsBtn.hidden = false;
  } catch {
    // Quiet: polling failures don't interrupt reading. The next tick tries again.
  }
}

newPostsBtn.addEventListener('click', () => {
  const cards = queued.map((p) => renderPost(p));
  feed.prepend(...cards);
  trackNewest(queued);
  queued = [];
  newPostsBtn.hidden = true;
  refreshEmpty();
  page.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  cards[0]?.querySelector('.post-content')?.setAttribute('tabindex', '-1');
  cards[0]?.querySelector('.post-content')?.focus({ preventScroll: true });
});

setInterval(poll, POLL_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshTimes(feed); });

// ---- Composer --------------------------------------------------------------------------
function updateComposer() {
  const n = contentEl.value.length;
  charCount.textContent = `${n} / ${MAX_CHARS}`;
  charCount.classList.toggle('is-near-limit', n >= NEAR_LIMIT);
  submitBtn.disabled = !contentEl.value.trim();
}

function showPostError(message) {
  postError.textContent = message;
  postError.hidden = false;
}

function clearImage() {
  imageEl.value = '';
  if (previewEl.src) URL.revokeObjectURL(previewEl.src);
  previewEl.removeAttribute('src');
  previewEl.hidden = true;
  previewWrap.hidden = true;
}

function showPreview(file) {
  if (previewEl.src) URL.revokeObjectURL(previewEl.src);
  previewEl.src = URL.createObjectURL(file);
  previewEl.hidden = false;
  previewWrap.hidden = false;
}

// Usability check only; the server validates again.
function imageProblem(file) {
  if (!IMAGE_TYPES.includes(file.type)) return 'Image must be JPEG, PNG, WebP or GIF.';
  if (file.size === 0) return 'Image is empty.';                       // XC-08
  if (file.size > MAX_IMAGE) return 'Image must be 2 MB or smaller.';
  return '';
}

contentEl.addEventListener('input', updateComposer);

imageEl.addEventListener('change', async () => {
  postError.hidden = true;
  const file = imageEl.files[0];
  if (!file) { clearImage(); return; }
  // XC-08: after the quick checks, make sure the file really opens as an image.
  const problem = imageProblem(file)
    || (await canDecodeImage(file) ? '' : 'Image is corrupt or can\'t be opened.');
  if (imageEl.files[0] !== file) return;        // a newer file was picked meanwhile
  if (problem) { clearImage(); showPostError(problem); return; }
  showPreview(file);
});

$('image-remove').addEventListener('click', () => {
  clearImage();
  imageEl.focus();
});

// Put a file back into the file input after a failed post (where the browser allows it).
function restoreFile(file) {
  try {
    const dt = new DataTransfer();
    dt.items.add(file);
    imageEl.files = dt.files;
    showPreview(file);
  } catch { /* older browsers: the user picks the photo again */ }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  postError.hidden = true;
  const user = me();
  if (!user) { requireLogin(); return; }

  const content = contentEl.value.trim();
  if (!content) return;
  if (content.length > MAX_CHARS) { showPostError(`Post must be ${MAX_CHARS} characters or fewer.`); return; }
  const file = imageEl.files[0];
  if (file) {
    const problem = imageProblem(file);
    if (problem) { showPostError(problem); return; }
  }

  // Optimistic: show the post at the top right away, then swap in the server's version.
  const localImage = file ? URL.createObjectURL(file) : null;
  const temp = renderPost({
    id: ++tempId, author: user, content, image_url: localImage,
    created_at: new Date().toISOString(), like_count: 0, comment_count: 0, liked_by_me: false,
  }, { pending: true });
  const showHere = tab === 'for-you';                  // the Following feed never lists your own posts
  if (showHere) { feed.prepend(temp); refreshEmpty(); }

  form.reset();
  clearImage();
  updateComposer();
  submitBtn.disabled = true;
  submitBtn.setAttribute('aria-busy', 'true');

  try {
    const post = await createPost(content, file);
    trackNewest([post]);
    if (showHere) temp.replaceWith(renderPost(post));
    else toast('Posted. You can see it in For You.');
  } catch (err) {
    temp.remove();                                     // roll back
    refreshEmpty();
    contentEl.value = content;
    if (file) restoreFile(file);
    updateComposer();
    showPostError(err.message);
    if (err.status === 401) renderAuth();
  } finally {
    if (localImage) URL.revokeObjectURL(localImage);
    submitBtn.removeAttribute('aria-busy');
    updateComposer();
  }
});

// ---- People you may know -----------------------------------------------------------------
async function loadSuggestions() {
  const list = $('suggestion-list');
  const status = $('suggestion-status');
  status.hidden = false;
  status.textContent = 'Loading…';
  try {
    const { users } = await listSuggestions(5);
    list.replaceChildren(...users.map((u) => {
      const li = el('li', 'suggest-item');
      li.id = `suggestion-${u.id}`;
      li.dataset.testid = 'suggestion';
      const text = el('div', 'suggest-text');
      text.append(profileLink(u, 'suggest-name'));
      const info = authorLine(u);
      if (info) text.append(el('span', 'meta suggest-major', info));
      li.append(avatar(u.display_name, 'md', '', u.avatar_url), text);
      if (!me() || me().id !== u.id) li.append(followButton(u));
      return li;
    }));
    status.hidden = !!users.length;
    status.textContent = users.length ? '' : "You're following everyone we know. Nice!";
  } catch (err) {
    list.replaceChildren();
    status.textContent = err.status === 404 ? 'Suggestions are not available yet.' : `Could not load suggestions: ${err.message}`;
  }
}

// ---- Start ---------------------------------------------------------------------------------
renderAuth();
updateComposer();
loadPosts();
loadSuggestions();
