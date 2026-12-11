// Home page: "For You" / "Following" feeds of normal posts (confessions live on confessions.html).
// Every request goes through api.js; user text is only ever set with textContent.
import {
  getUser, listPosts, createPost, deletePost, likePost, unlikePost,
  listComments, addComment, followUser, unfollowUser, listSuggestions,
} from './api.js';
import { renderNav } from './nav.js';
import { avatar, icon, timeEl, refreshTimes, toast } from './ui.js';

const PAGE_SIZE = 20;
const MAX_CHARS = 500;
const NEAR_LIMIT = 450;                       // counter turns red from here (styling only)
const MAX_IMAGE = 2 * 1024 * 1024;            // 2 MB, checked here before upload
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const POLL_MS = 45_000;
const FADE_MS = 200;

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
const followState = new Map(); // userId -> following? (keeps every Follow button in sync)

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const me = () => getUser();

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Logged-out visitors can read but not act: send them to the login page.
function requireLogin() {
  if (me()) return true;
  location.href = '/login.html';
  return false;
}

// A 401 means the session expired (api.js has already cleared it).
function handleAuthError(err) {
  if (err.status === 401) { location.href = '/login.html'; return true; }
  return false;
}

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

// ---- Follow ----------------------------------------------------------------------
function paintFollow(btn, following) {
  btn.textContent = following ? 'Following' : 'Follow';
  btn.setAttribute('aria-pressed', String(following));
  btn.classList.toggle('is-following', following);
}

// Update every Follow button for this user (post headers and suggestions).
function setFollowing(userId, following) {
  followState.set(userId, following);
  document.querySelectorAll(`[data-follow-user="${userId}"]`).forEach((b) => paintFollow(b, following));
}

function followButton(user) {
  if (!followState.has(user.id)) followState.set(user.id, !!user.followed_by_me);
  const btn = el('button', 'btn btn-follow btn-xs');
  btn.type = 'button';
  btn.dataset.testid = 'follow-button';
  btn.dataset.followUser = user.id;
  btn.setAttribute('aria-label', `Follow ${user.display_name}`);
  paintFollow(btn, followState.get(user.id));
  btn.addEventListener('click', () => toggleFollow(user, btn));
  return btn;
}

async function toggleFollow(user, btn) {
  if (!requireLogin()) return;
  const was = followState.get(user.id);
  setFollowing(user.id, !was);                       // optimistic
  btn.disabled = true;
  try {
    const res = await (was ? unfollowUser(user.id) : followUser(user.id));
    setFollowing(user.id, !!res.following);
  } catch (err) {
    if (handleAuthError(err)) return;
    setFollowing(user.id, was);                      // roll back
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
}

// ---- Post card -------------------------------------------------------------------
function authorLine(author) {
  const parts = [author.major, author.intake_year].filter((x) => x !== null && x !== undefined && x !== '');
  return parts.join(' · ');
}

function countSpan(testid, n) {
  const span = el('span', 'action-count', String(n ?? 0));
  span.dataset.testid = testid;
  return span;
}

function renderPost(post, { pending = false } = {}) {
  const user = me();
  const own = !!user && user.id === post.author.id;

  const card = el('article', 'card post');
  card.id = pending ? `post-pending-${post.id}` : `post-${post.id}`;
  card.dataset.id = post.id;
  card.dataset.testid = 'post';
  if (pending) { card.classList.add('is-pending'); card.setAttribute('aria-busy', 'true'); }

  // Header: avatar, name + Follow, "major · intake year", time, Delete
  const header = el('div', 'post-header');
  const meta = el('div', 'post-meta');
  const nameRow = el('div', 'post-name-row');
  const name = el('span', 'post-author', post.author.display_name);
  name.dataset.testid = 'post-author';
  nameRow.append(name);
  if (!own && !pending) nameRow.append(followButton(post.author));
  const sub = el('div', 'post-sub');
  const info = authorLine(post.author);
  if (info) {
    const infoEl = el('span', 'meta post-info', info);
    sub.append(infoEl, el('span', 'meta meta-dot', '·'));
    sub.lastChild.setAttribute('aria-hidden', 'true');
  }
  sub.append(pending ? el('span', 'meta', 'Posting…') : timeEl(post.created_at));
  meta.append(nameRow, sub);
  header.append(avatar(post.author.display_name, 'md', 'avatar-ring', post.author.avatar_url), meta);
  card.append(header);

  const content = el('p', 'post-content', post.content);
  content.dataset.testid = 'post-content';
  card.append(content);

  if (post.image_url) {
    const img = el('img', 'post-image');
    img.src = post.image_url;
    img.alt = `Image posted by ${post.author.display_name}`;
    img.loading = 'lazy';
    img.decoding = 'async';
    card.append(img);
  }

  // Action row
  const actions = el('div', 'post-actions');

  const like = el('button', 'action-btn like-btn');
  like.type = 'button';
  like.dataset.testid = 'like-button';
  like.append(icon('heart', 'icon heart-icon'), el('span', 'sr-only', 'Like'), countSpan('like-count', post.like_count));
  paintLike(like, !!post.liked_by_me);
  like.addEventListener('click', () => toggleLike(post.id, like));

  const commentsId = `comments-${post.id}`;
  const commentBtn = el('button', 'action-btn comment-btn');
  commentBtn.type = 'button';
  commentBtn.dataset.testid = 'comment-toggle';
  commentBtn.setAttribute('aria-expanded', 'false');
  commentBtn.setAttribute('aria-controls', commentsId);
  commentBtn.setAttribute('aria-label', 'Comments');
  commentBtn.append(icon('comment'), countSpan('comment-count', post.comment_count));

  actions.append(like, commentBtn);

  if (own && !pending) {
    // Icon button; the text "Delete" stays in the DOM (screen-reader only) for tests.
    const del = el('button', 'icon-btn post-delete');
    del.type = 'button';
    del.dataset.testid = 'delete-button';
    del.setAttribute('aria-label', 'Delete post');
    del.append(icon('trash'), el('span', 'sr-only', 'Delete'));
    actions.append(del);
    card.append(actions, deleteConfirm(post, card, del));
  } else {
    card.append(actions);
  }

  if (pending) actions.querySelectorAll('button').forEach((b) => { b.disabled = true; });

  // Comments (loaded the first time the section opens)
  const section = el('section', 'comments');
  section.id = commentsId;
  section.hidden = true;
  section.setAttribute('aria-label', 'Comments');
  card.append(section);
  commentBtn.addEventListener('click', () => toggleComments(post, card, section, commentBtn));

  return card;
}

// ---- Likes -------------------------------------------------------------------------
function paintLike(btn, liked) {
  btn.classList.toggle('is-liked', liked);
  btn.setAttribute('aria-pressed', String(liked));
  btn.setAttribute('aria-label', liked ? 'Unlike' : 'Like');
}

function setCount(span, n) { span.textContent = String(Math.max(0, n)); }

async function toggleLike(postId, btn) {
  if (!requireLogin()) return;
  if (btn.dataset.busy) return;
  const countEl = btn.querySelector('[data-testid="like-count"]');
  const was = btn.classList.contains('is-liked');
  const before = Number(countEl.textContent) || 0;

  paintLike(btn, !was);                                 // optimistic
  setCount(countEl, before + (was ? -1 : 1));
  if (!was && !reduceMotion()) {
    btn.classList.remove('pop');
    void btn.offsetWidth;                               // restart the animation
    btn.classList.add('pop');
  }
  btn.dataset.busy = '1';
  try {
    const res = await (was ? unlikePost(postId) : likePost(postId));
    paintLike(btn, !!res.liked);
    setCount(countEl, res.like_count);
  } catch (err) {
    if (handleAuthError(err)) return;
    paintLike(btn, was);                                // roll back
    setCount(countEl, before);
    toast(err.message);
  } finally {
    delete btn.dataset.busy;
  }
}

// ---- Delete (confirm step inside the card) -----------------------------------------
function deleteConfirm(post, card, delBtn) {
  const bar = el('div', 'confirm-bar');
  bar.hidden = true;
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Confirm delete');
  const q = el('span', 'confirm-text', 'Delete this post?');
  const cancel = el('button', 'btn btn-ghost btn-sm', 'Cancel');
  cancel.type = 'button';
  cancel.dataset.testid = 'delete-cancel';
  const yes = el('button', 'btn btn-danger-solid btn-sm', 'Delete');
  yes.type = 'button';
  yes.dataset.testid = 'delete-confirm';
  const err = el('p', 'error confirm-error');
  err.setAttribute('role', 'alert');
  err.hidden = true;
  const btns = el('span', 'confirm-actions');
  btns.append(cancel, yes);
  bar.append(q, btns, err);

  delBtn.addEventListener('click', () => {
    bar.hidden = false;
    delBtn.setAttribute('aria-expanded', 'true');
    cancel.focus();
  });
  cancel.addEventListener('click', () => {
    bar.hidden = true;
    err.hidden = true;
    delBtn.setAttribute('aria-expanded', 'false');
    delBtn.focus();
  });
  yes.addEventListener('click', async () => {
    yes.disabled = cancel.disabled = true;
    err.hidden = true;
    try {
      await deletePost(post.id);
      removeCard(card);
    } catch (e) {
      if (handleAuthError(e)) return;
      err.textContent = e.message;
      err.hidden = false;
      yes.disabled = cancel.disabled = false;
    }
  });
  return bar;
}

// Fade the card out (200 ms) and then remove it.
function removeCard(card) {
  const done = () => { card.remove(); refreshEmpty(); };
  if (reduceMotion()) return done();
  card.classList.add('is-removing');
  setTimeout(done, FADE_MS);
}

// ---- Comments ----------------------------------------------------------------------
function renderComment(c, { pending = false } = {}) {
  const li = el('li', 'comment');
  li.id = pending ? `comment-pending-${c.id}` : `comment-${c.id}`;
  li.dataset.testid = 'comment';
  if (pending) li.classList.add('is-pending');
  const body = el('div', 'comment-body');
  const top = el('div', 'comment-top');
  top.append(el('span', 'comment-author', c.author.display_name),
    pending ? el('span', 'meta', 'Sending…') : timeEl(c.created_at));
  const text = el('p', 'comment-text', c.content);
  body.append(top, text);
  li.append(avatar(c.author.display_name, 'sm', '', c.author.avatar_url), body);
  return li;
}

function buildCommentSection(post, card, section) {
  const list = el('ul', 'comment-list');
  list.id = `comment-list-${post.id}`;
  list.dataset.testid = 'comment-list';
  const status = el('p', 'meta comment-status', 'Loading comments…');
  status.setAttribute('role', 'status');
  section.append(list, status);

  if (me()) {
    const f = el('form', 'comment-form');
    const label = el('label', 'sr-only', 'Write a comment');
    const input = el('input', 'comment-input');
    input.type = 'text';
    input.id = `comment-input-${post.id}`;
    input.name = 'content';
    input.maxLength = MAX_CHARS;
    input.placeholder = 'Write a comment…';
    input.autocomplete = 'off';
    input.dataset.testid = 'comment-input';
    label.htmlFor = input.id;
    const send = el('button', 'btn btn-primary btn-sm', 'Send');
    send.type = 'submit';
    send.id = `comment-submit-${post.id}`;
    send.dataset.testid = 'comment-submit';
    send.disabled = true;
    const err = el('p', 'error comment-error');
    err.id = `comment-error-${post.id}`;
    err.dataset.testid = 'comment-error';
    err.setAttribute('role', 'alert');
    err.hidden = true;
    f.append(label, input, send, err);
    input.addEventListener('input', () => { send.disabled = !input.value.trim(); });
    f.addEventListener('submit', (e) => { e.preventDefault(); submitComment(post, card, list, status, input, send, err); });
    section.append(f);
  } else {
    const p = el('p', 'meta comment-login');
    const a = el('a', '', 'Log in');
    a.href = '/login.html';
    p.append(a, ' to comment.');
    section.append(p);
  }
  return { list, status };
}

async function loadComments(post, list, status) {
  status.textContent = 'Loading comments…';
  status.hidden = false;
  try {
    const { comments } = await listComments(post.id);
    list.replaceChildren(...comments.map((c) => renderComment(c)));
    status.textContent = comments.length ? '' : 'No comments yet.';
    status.hidden = !!comments.length;
    list.dataset.loaded = '1';
  } catch (err) {
    status.textContent = `Could not load comments: ${err.message}`;
  }
}

function toggleComments(post, card, section, btn) {
  const open = section.hidden;
  if (open && !requireLogin()) return;
  section.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (!open) return;
  let list = section.querySelector('.comment-list');
  let status = section.querySelector('.comment-status');
  if (!list) ({ list, status } = buildCommentSection(post, card, section));
  if (!list.dataset.loaded) loadComments(post, list, status);
  section.querySelector('.comment-input')?.focus();
}

async function submitComment(post, card, list, status, input, send, err) {
  const content = input.value.trim();
  if (!content) return;
  err.hidden = true;
  const countEl = card.querySelector('[data-testid="comment-count"]');
  const user = me();
  const temp = renderComment({ id: ++tempId, author: user, content, created_at: new Date().toISOString() }, { pending: true });
  list.append(temp);                                   // shown instantly
  status.hidden = true;
  setCount(countEl, (Number(countEl.textContent) || 0) + 1);
  input.value = '';
  send.disabled = true;
  try {
    const saved = await addComment(post.id, content);
    temp.replaceWith(renderComment(saved));
  } catch (e) {
    if (handleAuthError(e)) return;
    temp.remove();                                      // roll back
    setCount(countEl, (Number(countEl.textContent) || 1) - 1);
    if (!list.children.length) { status.textContent = 'No comments yet.'; status.hidden = false; }
    input.value = content;
    send.disabled = false;
    err.textContent = e.message;
    err.hidden = false;
  }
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
  if (!IMAGE_TYPES.includes(file.type)) return 'Image must be JPEG, PNG or WebP.';
  if (file.size > MAX_IMAGE) return 'Image must be 2 MB or smaller.';
  return '';
}

contentEl.addEventListener('input', updateComposer);

imageEl.addEventListener('change', () => {
  postError.hidden = true;
  const file = imageEl.files[0];
  if (!file) { clearImage(); return; }
  const problem = imageProblem(file);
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
      text.append(el('span', 'suggest-name', u.display_name));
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
