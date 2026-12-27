// Profile page: profile.html?id=<userId>. Picture, bio, programme and intake,
// hobbies, clubs, follower/following counts and the user's posts.
// Own profile: edit bio and hobbies (dialog) and upload a picture. Others: Follow.
//
// Real server today: PUT /api/profile and POST /api/profile/avatar exist, but
// GET /api/users/:id and GET /api/users/:id/posts are still PROPOSED. Until
// they exist, your own profile is filled from GET /api/me and other people's
// profiles say they are not available yet.
// Every request goes through api.js; user text is only ever set with textContent.
import {
  getUser, me as fetchMe, getProfile, listUserPosts, updateProfile, uploadAvatar,
  updateStoredUser, isMissingRoute,
} from './api.js';
import { renderNav } from './nav.js';
import { avatar, refreshTimes, studentInfo, intakeLabel, canDecodeImage } from './ui.js';
import {
  el, renderPost, followButton, onFollowChange, handleAuthError, profileUrl,
} from './posts.js';

const PAGE_SIZE = 20;
// Same limits as the server (docs/api.md, PUT /api/profile and POST /api/profile/avatar).
const MAX_AVATAR = 2 * 1024 * 1024;                                    // XC-10: 2 MB, same as the server
const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']; // XC-10: WebP added
const LIMITS = { bio: 500, hobbies: 500 };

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
// hobbies is one string on the server ("Badminton, Cooking"); shown as chips.
const splitList = (s) => [...new Set((s || '').split(',').map((x) => x.trim()).filter(Boolean))];
// clubs is still PROPOSED (an array); accept a string too.
const asList = (v) => (Array.isArray(v) ? v : splitList(v));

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

// Major, intake and year of study. On your own profile major and intake come
// from your campus email (the server sends it only to you); for other people
// only from `major` / `intake_year` if the server sends them (PROPOSED).
function renderFacts(p) {
  const email = p.email || (isMe() ? me().email : undefined);
  const info = studentInfo({ ...p, email });
  const rows = [
    ['major', info.major],
    ['intake', intakeLabel(info)],
    ['study-year', p.study_year ? `Year ${p.study_year}` : ''],
  ];
  let shown = 0;
  for (const [key, value] of rows) {
    const dd = $(`profile-${key}`);
    // Own profile: always show major and intake, "Not available" when unknown.
    const show = !!value || (isMe() && key !== 'study-year');
    dd.textContent = value || 'Not available';
    dd.classList.toggle('is-unknown', !value);
    $(`profile-${key}-row`).hidden = !show;
    if (show) shown++;
  }
  $('profile-facts').hidden = !shown;
  $('profile-facts-hint').hidden = !(isMe() && (!info.major || !info.intake_year));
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
  if (empty && isMe() && emptyOwn) list.append(el('li', 'chip chip-empty', emptyOwn));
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

  renderFacts(p);

  const bio = $('profile-bio');
  bio.textContent = p.bio || (isMe() ? 'Add a short bio so people know who you are.' : '');
  bio.classList.toggle('is-placeholder', !p.bio);
  bio.hidden = !p.bio && !isMe();

  // Counts come from the PROPOSED GET /api/users/:id; hide each one the server did not send.
  [['post-count', p.post_count], ['follower-count', p.follower_count], ['following-count', p.following_count]]
    .forEach(([id, n]) => {
      $(id).textContent = String(n ?? 0);
      $(id).parentElement.hidden = n === undefined;
    });
  card.querySelector('.profile-stats').hidden = [p.post_count, p.follower_count, p.following_count]
    .every((n) => n === undefined);

  renderChips('profile-hobbies', 'profile-hobbies-group', splitList(p.hobbies), 'hobby', 'Add your hobbies');
  // Clubs cannot be edited yet (not on the server), so no "add" hint for them.
  const clubs = asList(p.clubs);
  renderChips('profile-clubs', 'profile-clubs-group', clubs, 'club', '');
  $('profile-clubs-group').hidden = !clubs.length;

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
  } catch (err) {
    if (!isMissingRoute(err)) {
      if (err.status === 404) setPageState('missing');
      else setPageState('error', `Could not load this profile: ${err.message}`);
      return;
    }
    // The server has no GET /api/users/:id yet: your own profile comes from /api/me.
    if (me()?.id !== userId) {
      setPageState('error', "Other people's profiles aren't available yet: the server doesn't support them.");
      return;
    }
    try {
      profile = await fetchMe();
      updateStoredUser({ email: profile.email });   // older sessions stored no email
    } catch (meErr) {
      if (handleAuthError(meErr)) return;
      setPageState('error', `Could not load this profile: ${meErr.message}`);
      return;
    }
  }
  setPageState('ready');
  renderProfile();
  loadPosts({ reset: true });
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
    if (isMissingRoute(err)) {            // no GET /api/users/:id/posts on the server yet
      setPostsState('empty', "Posts can't be listed on profiles yet.");
      $('profile-first-post').hidden = true;
      return;
    }
    setPostsState('error', `Could not load posts: ${err.message}`);
  }
}
loadMoreBtn.addEventListener('click', () => loadPosts());
$('profile-posts-retry').addEventListener('click', () => loadPosts({ reset: !postsList.children.length }));
setInterval(() => refreshTimes(postsList), 60_000);

// ---- Edit profile (dialog): bio and hobbies, the fields PUT /api/profile saves ----
const field = { bio: $('edit-bio'), hobbies: $('edit-hobbies') };

function updateBioCount() {
  $('edit-bio-count').textContent = `${chars(field.bio.value)} / ${LIMITS.bio}`;
}
field.bio.addEventListener('input', updateBioCount);

function openEditor() {
  field.bio.value = profile.bio || '';
  field.hobbies.value = splitList(profile.hobbies).join(', ');
  clearFormErrors();
  updateBioCount();
  dialog.showModal();
  field.bio.focus();
}

function clearFormErrors() {
  formError.hidden = true;
  formError.textContent = '';
  Object.values(field).forEach((f) => f.removeAttribute('aria-invalid'));
}

// Quick checks for usability only (the server checks again);
// returns { fieldName: message } for every problem.
function checkProfile(v) {
  const errors = {};
  if (chars(v.bio) > LIMITS.bio) errors.bio = `Bio must be ${LIMITS.bio} characters or fewer.`;
  if (chars(v.hobbies) > LIMITS.hobbies) errors.hobbies = `Hobbies must be ${LIMITS.hobbies} characters or fewer.`;
  return errors;
}

$('edit-profile-btn').addEventListener('click', openEditor);
$('edit-cancel').addEventListener('click', () => dialog.close());
// Click on the dimmed backdrop closes the dialog too.
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearFormErrors();
  const values = {
    bio: field.bio.value.trim(),
    hobbies: splitList(field.hobbies.value).join(', '),   // tidy "a,  b ,,c" into "a, b, c"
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
    const user = await updateProfile(values);
    // The server answers with the User; keep the counts etc. we already have.
    profile = { ...profile, bio: user.bio, hobbies: user.hobbies };
    updateStoredUser({ bio: user.bio, hobbies: user.hobbies });
    renderProfile();
    dialog.close();
  } catch (err) {
    if (handleAuthError(err)) return;
    formError.textContent = err.message;
    formError.hidden = false;
    // "Bio and hobbies ..." messages are about both fields.
    const m = err.message.toLowerCase();
    const hit = Object.keys(field).filter((k) => m.includes(k));
    hit.forEach((k) => field[k].setAttribute('aria-invalid', 'true'));
    if (hit.length) field[hit[0]].focus();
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
  // XC-08: empty or corrupt files are caught here too (the old picture stays).
  const problem = !AVATAR_TYPES.includes(file.type) ? 'Picture must be JPEG, PNG, WebP or GIF.'
    : file.size === 0 ? 'Picture is empty.'
    : file.size > MAX_AVATAR ? 'Picture must be 2 MB or smaller.'
    : !(await canDecodeImage(file)) ? 'Picture is corrupt or can\'t be opened.' : '';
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
    const { avatar_url } = await uploadAvatar(file);   // the server returns the updated User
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
