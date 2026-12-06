import { getUser, logout, listPosts, createPost, deletePost } from './api.js';

const PAGE_SIZE = 20;

const $ = (id) => document.getElementById(id);
const feed = $('feed');
const form = $('post-form');
const contentEl = $('post-content');
const imageEl = $('post-image');
const previewEl = $('image-preview');
const charCount = $('char-count');
const postError = $('post-error');
const submitBtn = $('post-submit');
const loadMoreBtn = $('load-more');
const statusEl = $('feed-status');

let oldestId = null;

// ---- Header / auth state --------------------------------------------------
function renderAuth() {
  const user = getUser();
  $('whoami').textContent = user ? `Hi, ${user.display_name}` : '';
  $('login-link').hidden = !!user;
  $('logout-btn').hidden = !user;
  form.hidden = !user;
  $('login-prompt').hidden = !!user;
}

$('logout-btn').addEventListener('click', async () => {
  await logout();
  renderAuth();
  reloadFeed();
});

// ---- Rendering ------------------------------------------------------------
function formatTime(iso) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

// Build DOM nodes with textContent (never innerHTML) so user text can't inject HTML.
function renderPost(post) {
  const el = document.createElement('article');
  el.className = 'card post';
  el.dataset.id = post.id;

  const header = document.createElement('div');
  header.className = 'post-header';

  const author = document.createElement('span');
  author.className = 'post-author';
  author.textContent = post.author.display_name;

  const time = document.createElement('time');
  time.className = 'muted';
  time.dateTime = post.created_at;
  time.textContent = formatTime(post.created_at);

  header.append(author, time);
  el.append(header);

  const content = document.createElement('p');
  content.className = 'post-content';
  content.textContent = post.content;
  el.append(content);

  if (post.image_url) {
    const img = document.createElement('img');
    img.className = 'post-image';
    img.src = post.image_url;
    img.alt = `Image posted by ${post.author.display_name}`;
    img.loading = 'lazy';
    el.append(img);
  }

  const user = getUser();
  if (user && user.id === post.author.id) {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'post-delete';
    del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      if (!confirm('Delete this post?')) return;
      try {
        await deletePost(post.id);
        el.remove();
      } catch (err) {
        alert(err.message);
      }
    });
    el.append(del);
  }

  return el;
}

// ---- Loading --------------------------------------------------------------
async function loadPosts() {
  statusEl.textContent = 'Loading…';
  loadMoreBtn.hidden = true;
  try {
    const { posts } = await listPosts({ limit: PAGE_SIZE, before: oldestId });
    posts.forEach((p) => feed.append(renderPost(p)));
    if (posts.length) oldestId = posts[posts.length - 1].id;
    loadMoreBtn.hidden = posts.length < PAGE_SIZE;
    statusEl.textContent = feed.children.length ? '' : 'No posts yet. Be the first!';
  } catch (err) {
    statusEl.textContent = `Could not load posts: ${err.message}`;
  }
}

function reloadFeed() {
  feed.replaceChildren();
  oldestId = null;
  loadPosts();
}

loadMoreBtn.addEventListener('click', loadPosts);

// ---- Post form ------------------------------------------------------------
contentEl.addEventListener('input', () => {
  charCount.textContent = `${contentEl.value.length} / 1000`;
});

imageEl.addEventListener('change', () => {
  const file = imageEl.files[0];
  if (previewEl.src) URL.revokeObjectURL(previewEl.src);
  previewEl.hidden = !file;
  if (file) previewEl.src = URL.createObjectURL(file);
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  postError.hidden = true;

  const content = contentEl.value.trim();
  if (!content) return;
  const file = imageEl.files[0];
  if (file && file.size > 5 * 1024 * 1024) {
    postError.textContent = 'Image must be 5 MB or smaller.';
    postError.hidden = false;
    return;
  }

  submitBtn.disabled = true;
  try {
    const post = await createPost(content, file);
    feed.prepend(renderPost(post));
    statusEl.textContent = '';
    form.reset();
    previewEl.hidden = true;
    charCount.textContent = '0 / 1000';
  } catch (err) {
    postError.textContent = err.message;
    postError.hidden = false;
    if (err.status === 401) renderAuth();
  } finally {
    submitBtn.disabled = false;
  }
});

// ---- Start ----------------------------------------------------------------
renderAuth();
loadPosts();
