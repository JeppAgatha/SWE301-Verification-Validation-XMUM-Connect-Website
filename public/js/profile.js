// Profile page: profile.html?id=<userId>. Picture, bio, major, intake and study
// year, hobbies, clubs, follower/following counts and the user's posts.
// Own profile: edit form (dialog) and picture upload. Other profiles: Follow.
// Every request goes through api.js; user text is only ever set with textContent.
import {
  getUser, getProfile, listUserPosts, updateProfile, uploadAvatar, updateStoredUser,
} from './api.js';
import { renderNav } from './nav.js';
import { avatar, refreshTimes } from './ui.js';
import {
  el, renderPost, followButton, onFollowChange, handleAuthError, profileUrl,
} from './posts.js';

const PAGE_SIZE = 20;
const MAX_AVATAR = 2 * 1024 * 1024;
const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const LIMITS = { bio: 300, major: 100, listItems: 10, itemChars: 40 };

const $ = (id) => document.getElementById(id);
const page = $('profile-page');
const card = $('profile-card');
const postsSection = $('profile-posts-section');
const postsList = $('profile-posts');
const postsStatus = $('profile-posts-status');
const loadMoreBtn = $('profile-load-more');
const dialog = $('edit-dialog');
const form = $('profile-form');
const formError = $('profile-form-error');
const avatarInput = $('avatar-input');
const avatarError = $('avatar-error');

const userId = Number(new URLSearchParams(location.search).get('id'));
let profile = null;
let oldestId = null;

const me = () => getUser();
const isMe = () => !!me() && !!profile && me().id === profile.id;
const chars = (s) => [...s].length;
const bytes = (s) => new TextEncoder().encode(s).length;

// No (valid) id in the address: show your own profile, or log in first.
if (!Number.isInteger(userId) || userId < 1) {
  const user = me();
  location.replace(user ? profileUrl(user.id) : '/login.html');
}

// ---- Profile header --------------------------------------------------------------
function setPageState(state, message = '') {
  page.dataset.profile = state;
  $('profile-skeleton').hidden = state !== 'loading';
  $('profile-missing').hidden = state !== 'missing';
  $('profile-load-error').hidden = state !== 'error';
  card.hidden = state !== 'ready';
  postsSection.hidden = state !== 'ready';
  $('profile-status').textContent = state === 'loading' ? 'Loading profile…' : '';
  if (state === 'error') $('profile-error-text').textContent = message;
}

function facts(p) {
  const parts = [];
  if (p.major) parts.push(p.major);
  if (p.intake_year) parts.push(`Intake ${p.intake_year}`);
  if (p.study_year) parts.push(`Year ${p.study_year}`);
  return parts.join(' · ');
}

function renderChips(listId, groupId, items, testid, emptyOwn) {
  const list = $(listId);
  list.replaceChildren(...items.map((text) => {
    const li = el('li', 'chip', text);
    li.dataset.testid = testid;
    return li;
  }));
  // Others: hide an empty group. Own profile: a hint to fill it in.
  const empty = !items.length;
  $(groupId).hidden = empty && !isMe();
  if (empty && isMe()) list.append(el('li', 'chip chip-empty', emptyOwn));
}

function renderAvatar(url = profile.avatar_url) {
  $('profile-avatar').replaceChildren(avatar(profile.display_name, 'xl', 'avatar-photo-ring', url));
}

function renderProfile() {
  const p = profile;
  document.title = `${p.display_name} · XMUM Connect`;
  renderAvatar();
  $('profile-name').textContent = p.display_name;
  $('profile-username').textContent = `@${p.username}`;

  const f = facts(p);
  $('profile-facts').textContent = f;
  $('profile-facts').hidden = !f;

  const bio = $('profile-bio');
  bio.textContent = p.bio || (isMe() ? 'Add a short bio so people know who you are.' : '');
  bio.classList.toggle('is-placeholder', !p.bio);
  bio.hidden = !p.bio && !isMe();

  $('post-count').textContent = String(p.post_count ?? 0);
  $('follower-count').textContent = String(p.follower_count ?? 0);
  $('following-count').textContent = String(p.following_count ?? 0);

  renderChips('profile-hobbies', 'profile-hobbies-group', p.hobbies || [], 'hobby', 'Add your hobbies');
  renderChips('profile-clubs', 'profile-clubs-group', p.clubs || [], 'club', 'Add your clubs');

  // Own profile: Edit + picture upload. Others: Follow (logged-out visitors are sent to login).
  $('edit-profile-btn').hidden = !isMe();
  $('avatar-label').hidden = !isMe();
  const actions = $('profile-actions');
  actions.querySelector('[data-testid="follow-button"]')?.remove();
  if (!isMe()) actions.append(followButton(p, 'btn-follow-lg'));
}

async function loadProfile() {
  setPageState('loading');
  try {
    profile = await getProfile(userId);
    setPageState('ready');
    renderProfile();
    loadPosts({ reset: true });
  } catch (err) {
    if (err.status === 404) setPageState('missing');
    else setPageState('error', `Could not load this profile: ${err.message}`);
  }
}
$('profile-retry').addEventListener('click', loadProfile);

// Follower count follows the Follow button (also its rollback). On your own
// profile, following someone from elsewhere on the page changes "Following".
onFollowChange((id, following) => {
  if (!profile) return;
  const step = following ? 1 : -1;
  if (id === profile.id) {
    profile.follower_count = Math.max(0, (profile.follower_count ?? 0) + step);
    $('follower-count').textContent = String(profile.follower_count);
  } else if (isMe()) {
    profile.following_count = Math.max(0, (profile.following_count ?? 0) + step);
    $('following-count').textContent = String(profile.following_count);
  }
});

// ---- Posts --------------------------------------------------------------------------
function setPostsState(state, message = '') {
  postsSection.dataset.state = state;
  postsStatus.textContent = message;
  $('profile-posts-retry').hidden = state !== 'error';
  $('profile-first-post').hidden = !(state === 'empty' && isMe());
}

function emptyText() {
  return isMe() ? "You haven't posted anything yet." : `${profile.display_name} hasn't posted anything yet.`;
}

// After a delete on your own profile: one post fewer.
function onPostRemoved() {
  profile.post_count = Math.max(0, (profile.post_count ?? 1) - 1);
  $('post-count').textContent = String(profile.post_count);
  if (!postsList.children.length) setPostsState('empty', emptyText());
}

async function loadPosts({ reset = false } = {}) {
  if (reset) { postsList.replaceChildren(); oldestId = null; }
  setPostsState('loading', 'Loading…');
  loadMoreBtn.hidden = true;
  try {
    const { posts } = await listUserPosts(profile.id, { limit: PAGE_SIZE, before: oldestId });
    posts.forEach((p) => postsList.append(renderPost(p, { onRemoved: onPostRemoved })));
    if (posts.length) oldestId = posts[posts.length - 1].id;
    loadMoreBtn.hidden = posts.length < PAGE_SIZE;
    if (postsList.children.length) setPostsState('ready'); else setPostsState('empty', emptyText());
  } catch (err) {
    if (handleAuthError(err)) return;
    setPostsState('error', `Could not load posts: ${err.message}`);
  }
}
loadMoreBtn.addEventListener('click', () => loadPosts());
$('profile-posts-retry').addEventListener('click', () => loadPosts({ reset: !postsList.children.length }));
setInterval(() => refreshTimes(postsList), 60_000);

// ---- Edit profile (dialog) ------------------------------------------------------------
const field = {
  display_name: $('edit-display-name'),
  bio: $('edit-bio'),
  major: $('edit-major'),
  intake_year: $('edit-intake-year'),
  study_year: $('edit-study-year'),
  hobbies: $('edit-hobbies'),
  clubs: $('edit-clubs'),
};

function fillSelect(select, options) {
  select.replaceChildren(...options.map(([value, label]) => {
    const o = el('option', '', label);
    o.value = value;
    return o;
  }));
}
const thisYear = new Date().getFullYear();
fillSelect(field.intake_year, [['', 'Not set'], ...Array.from({ length: 12 }, (_, i) => {
  const y = thisYear + 1 - i;
  return [String(y), String(y)];
})]);
fillSelect(field.study_year, [['', 'Not set'], ...[1, 2, 3, 4, 5, 6].map((n) => [String(n), `Year ${n}`])]);

function updateBioCount() {
  $('edit-bio-count').textContent = `${chars(field.bio.value)} / ${LIMITS.bio}`;
}
field.bio.addEventListener('input', updateBioCount);

const splitList = (s) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))];

function openEditor() {
  const p = profile;
  field.display_name.value = p.display_name;
  field.bio.value = p.bio || '';
  field.major.value = p.major || '';
  // Keep a stored year that is outside the list selectable.
  if (p.intake_year && ![...field.intake_year.options].some((o) => o.value === String(p.intake_year))) {
    const o = el('option', '', String(p.intake_year));
    o.value = String(p.intake_year);
    field.intake_year.append(o);
  }
  field.intake_year.value = p.intake_year ? String(p.intake_year) : '';
  field.study_year.value = p.study_year ? String(p.study_year) : '';
  field.hobbies.value = (p.hobbies || []).join(', ');
  field.clubs.value = (p.clubs || []).join(', ');
  clearFormErrors();
  updateBioCount();
  dialog.showModal();
  field.display_name.focus();
}

function clearFormErrors() {
  formError.hidden = true;
  formError.textContent = '';
  Object.values(field).forEach((f) => f.removeAttribute('aria-invalid'));
}

// Quick checks for usability only (same rules as the server, docs/api.md);
// returns { fieldName: message } for every problem.
function checkProfile(v) {
  const errors = {};
  if (!v.display_name || bytes(v.display_name) > 100)
    errors.display_name = 'Display name is required and must not exceed 100 characters.';
  if (chars(v.bio) > LIMITS.bio) errors.bio = `Bio must be ${LIMITS.bio} characters or fewer.`;
  if (chars(v.major) > LIMITS.major) errors.major = `Major must be ${LIMITS.major} characters or fewer.`;
  const badList = (list) => list.length > LIMITS.listItems || list.some((x) => chars(x) > LIMITS.itemChars);
  if (badList(v.hobbies)) errors.hobbies = 'Hobbies: up to 10, each up to 40 characters.';
  if (badList(v.clubs)) errors.clubs = 'Clubs: up to 10, each up to 40 characters.';
  return errors;
}

// Guess which field a server message is about, to highlight it.
function fieldForServerMessage(message) {
  const m = message.toLowerCase();
  return ['display name', 'bio', 'major', 'intake', 'study', 'hobbies', 'clubs']
    .map((k, i) => (m.includes(k) ? Object.keys(field)[i] : null)).find(Boolean) || null;
}

$('edit-profile-btn').addEventListener('click', openEditor);
$('edit-cancel').addEventListener('click', () => dialog.close());
// Click on the dimmed backdrop closes the dialog too.
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearFormErrors();
  const values = {
    display_name: field.display_name.value.trim(),
    bio: field.bio.value.trim(),
    major: field.major.value.trim(),
    intake_year: field.intake_year.value ? Number(field.intake_year.value) : null,
    study_year: field.study_year.value ? Number(field.study_year.value) : null,
    hobbies: splitList(field.hobbies.value),
    clubs: splitList(field.clubs.value),
  };
  const errors = checkProfile(values);
  const bad = Object.keys(field).filter((k) => errors[k]);
  if (bad.length) {
    formError.textContent = bad.map((k) => errors[k]).join('\n');
    formError.hidden = false;
    bad.forEach((k) => field[k].setAttribute('aria-invalid', 'true'));
    field[bad[0]].focus();
    return;
  }

  const save = $('edit-save');
  save.disabled = true;
  save.setAttribute('aria-busy', 'true');
  try {
    profile = await updateProfile(values);
    updateStoredUser({ display_name: profile.display_name, major: profile.major, intake_year: profile.intake_year });
    renderNav();
    renderProfile();
    dialog.close();
    loadPosts({ reset: true });                 // post cards show the new name
  } catch (err) {
    if (handleAuthError(err)) return;
    formError.textContent = err.message;
    formError.hidden = false;
    const f = fieldForServerMessage(err.message);
    if (f) { field[f].setAttribute('aria-invalid', 'true'); field[f].focus(); }
  } finally {
    save.disabled = false;
    save.removeAttribute('aria-busy');
  }
});

// ---- Profile picture ---------------------------------------------------------------------
avatarInput.addEventListener('change', async () => {
  avatarError.hidden = true;
  const file = avatarInput.files[0];
  if (!file) return;
  const problem = !AVATAR_TYPES.includes(file.type) ? 'Picture must be JPEG, PNG or WebP.'
    : file.size > MAX_AVATAR ? 'Picture must be 2 MB or smaller.' : '';
  if (problem) {
    avatarInput.value = '';
    avatarError.textContent = problem;
    avatarError.hidden = false;
    return;
  }

  // Show the new picture straight away; put the old one back if the upload fails.
  const preview = URL.createObjectURL(file);
  renderAvatar(preview);
  const label = $('avatar-label');
  label.classList.add('is-busy');
  label.setAttribute('aria-busy', 'true');
  try {
    const { avatar_url } = await uploadAvatar(file);
    profile.avatar_url = avatar_url;
    updateStoredUser({ avatar_url });
    renderNav();
    renderAvatar();
    loadPosts({ reset: true });                 // post cards show the new picture
  } catch (err) {
    if (handleAuthError(err)) return;
    renderAvatar();
    avatarError.textContent = err.message;
    avatarError.hidden = false;
  } finally {
    URL.revokeObjectURL(preview);
    avatarInput.value = '';
    label.classList.remove('is-busy');
    label.removeAttribute('aria-busy');
  }
});

// ---- Start ---------------------------------------------------------------------------------
renderNav();
if (Number.isInteger(userId) && userId > 0) loadProfile();
