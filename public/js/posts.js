// Post cards shared by the Home feed and profile pages: author line, Follow,
// like, comments and delete (with its confirm step inside the card).
// Every request goes through api.js; user text is only ever set with textContent.
import {
  getUser, deletePost, likePost, unlikePost, listComments, addComment, followUser, unfollowUser,
} from './api.js';
import { avatar, icon, timeEl, toast, studentInfo } from './ui.js';

const MAX_COMMENT = 500;
const FADE_MS = 200;

let tempId = 0;
const followState = new Map(); // userId -> following? (keeps every Follow button in sync)
const followListeners = [];

export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const me = () => getUser();

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Logged-out visitors can read but not act: send them to the login page.
export function requireLogin() {
  if (me()) return true;
  location.href = '/login.html';
  return false;
}

// A 401 means the session expired (api.js has already cleared it).
export function handleAuthError(err) {
  if (err.status === 401) { location.href = '/login.html'; return true; }
  return false;
}

export const profileUrl = (userId) => `/profile.html?id=${encodeURIComponent(userId)}`;

// Link to a user's profile with their name as text.
export function profileLink(user, className) {
  const a = el('a', className, user.display_name);
  a.href = profileUrl(user.id);
  return a;
}

// Called with (userId, following) whenever a follow state changes (e.g. to update counts).
export function onFollowChange(fn) { followListeners.push(fn); }

// ---- Follow ----------------------------------------------------------------------
export function paintFollow(btn, following) {
  btn.textContent = following ? 'Following' : 'Follow';
  btn.setAttribute('aria-pressed', String(following));
  btn.classList.toggle('is-following', following);
}

// Update every Follow button for this user (post headers and suggestions).
export function setFollowing(userId, following) {
  const before = followState.get(userId);
  followState.set(userId, following);
  if (before !== undefined && before !== following) followListeners.forEach((fn) => fn(userId, following));
  document.querySelectorAll(`[data-follow-user="${userId}"]`).forEach((b) => paintFollow(b, following));
}

export function followButton(user, extraClass = '') {
  if (!followState.has(user.id)) followState.set(user.id, !!user.followed_by_me);
  const btn = el('button', `btn btn-follow btn-xs ${extraClass}`.trim());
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
export function authorLine(author) {
  // Your own posts: the server sends your email only to you, so use the stored one.
  const self = me();
  const email = author.email || (self && self.id === author.id ? self.email : undefined);
  const { major, intake_year } = studentInfo({ ...author, email });
  const parts = [major, intake_year].filter((x) => x !== null && x !== undefined && x !== '');
  return parts.join(' · ');
}

function countSpan(testid, n) {
  const span = el('span', 'action-count', String(n ?? 0));
  span.dataset.testid = testid;
  return span;
}

export function renderPost(post, { pending = false, onRemoved } = {}) {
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
  const name = profileLink(post.author, 'post-author');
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
    card.append(actions, deleteConfirm(post, card, del, onRemoved));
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
export function paintLike(btn, liked) {
  btn.classList.toggle('is-liked', liked);
  btn.setAttribute('aria-pressed', String(liked));
  btn.setAttribute('aria-label', liked ? 'Unlike' : 'Like');
}

export function setCount(span, n) { span.textContent = String(Math.max(0, n)); }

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
function deleteConfirm(post, card, delBtn, onRemoved) {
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
      removeCard(card, onRemoved);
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
function removeCard(card, onRemoved) {
  const done = () => { card.remove(); onRemoved?.(); };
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
  top.append(profileLink(c.author, 'comment-author'),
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
    input.maxLength = MAX_COMMENT;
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

