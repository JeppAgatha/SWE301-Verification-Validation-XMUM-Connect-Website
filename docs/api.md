# XMUM Connect — API Contract

This is the agreement between frontend and backend. The real server
(`server/main.cpp`) and the mock server (`dev/mock-server.mjs`) must both
follow it. **Change this file first**, then update both sides.

Labels used in this file:

- **NOT IMPLEMENTED YET**: needed by the frontend, but `server/main.cpp` does not have it.
- **PROPOSED**: a shape the frontend suggests; not yet agreed with the backend.
- Anything without a label is implemented in `server/main.cpp` as described.

## General

- Base URL: same origin as the frontend (`http://localhost:8080`). The server also serves `public/` as static files.
- Request bodies are JSON (`Content-Type: application/json`) unless stated otherwise.
- Authenticated endpoints (🔒) need the header `Authorization: Bearer <token>`.
  The token comes from `POST /api/login` and is valid for **7 days**.
- Timestamps are ISO 8601 strings ending in `Z`, e.g. `"2026-12-06T08:30:00Z"`.
  ⚠️ The server formats the MySQL `created_at` value and adds `Z`, but `created_at`
  defaults to the MySQL session time zone. If MySQL is not running in UTC, the
  times will be shifted (ask backend).

## Error format

Every non-2xx response except 204 has this body:

```json
{ "error": "Human-readable message" }
```

The frontend shows `error` to the user as is.

| Status | Meaning                                                       |
|--------|---------------------------------------------------------------|
| 400    | Invalid input (missing, wrong type, too long, bad format)     |
| 401    | Not logged in, bad or expired token, or wrong login           |
| 403    | Logged in but not allowed (not the author)                    |
| 404    | Not found. Unknown `/api/...` routes return `{"error":"Not found"}` |
| 409    | Conflict: username or email already registered                |
| 413    | Upload too large                                              |
| 500    | Server error: `{"error":"Server error"}`                      |

## Objects

### User
```json
{
  "id": 1,
  "username": "alice",
  "display_name": "Alice Tan",
  "email": "SWE2409151@xmu.edu.my",
  "avatar_url": "/uploads/avatars/alice-avatar.jpg",
  "bio": "Software Engineering student.",
  "hobbies": "Gaming, coding, photography"
}
```

- `email` is the user's registered XMUM email.
- `avatar_url` is a URL path or `null` if no avatar has been uploaded.
- `bio` is a string or `null`, with a maximum of 500 characters.
- `hobbies` is a string or `null`, with a maximum of 500 characters.
- `email` is returned in private user profile responses, but is never
  included in public post author objects.
- `password_hash` is never returned.

### Post
```json
{
  "id": 12,
  "author": {
    "id": 1,
    "username": "alice",
    "display_name": "Alice Tan",
    "avatar_url": "/uploads/avatars/alice-avatar.jpg"
  },
  "content": "Hello XMUM!",
  "image_url": "/uploads/example.jpg",
  "created_at": "2026-12-13T01:00:00Z"
}
```
`image_url` is `null` when the post has no image.

- `author` contains the post author's public information.
- `avatar_url` is a URL path or `null` if no avatar has been uploaded.
- The public post author object does not include the user's email or password hash.

---

## Endpoints

### `POST /api/register`
Creates an account. No login needed. **Does not log the user in** (no token is returned).

Request:
```json
{
  "username": "charlie",
  "display_name": "Charlie Ng",
  "email": "SWE2409151@xmu.edu.my",
  "password": "<password>",
  "confirm_password": "<same password>"
}
```

All five fields must be present and must be strings. The server checks them in this order and returns the first error:

| Check | Status | `error` |
|---|---|---|
| Body is not a JSON object, or a field is missing or not a string | 400 | `All registration fields are required` |
| `username` matches `^[A-Za-z0-9]{3,30}$` (not trimmed) | 400 | `Username must be 3-30 characters and contain only letters and numbers` |
| `display_name` is 1–100 **bytes** (UTF-8) | 400 | `Display name is required and must not exceed 100 characters` |
| `email` matches `^[A-Za-z]{3}[0-9]{7}@xmu\.edu\.my$` (case-insensitive) | 400 | `Please enter a valid email address` |
| `password` is at least 8 bytes, has a digit and has a character that is not a letter, digit or space | 400 | `Password must contain at least 8 characters, 1 number and 1 special character` |
| `password` equals `confirm_password` | 400 | `Passwords do not match` |
| Username not taken (case-insensitive) | 409 | `Username is already taken` |
| Email not taken (case-insensitive) | 409 | `Email is already registered` (or `Username or email is already registered` when the stored email differs only in letter case) |

201:
```json
{
  "message": "Registration successful",
  "user": {
    "id": 3,
    "username": "charlie",
    "display_name": "Charlie Ng",
    "email": "SWE2409151@xmu.edu.my",
    "avatar_url": null,
    "bio": null,
    "hobbies": null
  }
}
```

### `POST /api/login`
Request:
```json
{ "username": "alice", "password": "<password>" }
```
200:
```json
{
  "token": "example-session-token",
  "user": {
    "id": 1,
    "username": "alice",
    "display_name": "Alice Tan",
    "email": "SWE2409151@xmu.edu.my",
    "avatar_url": "/uploads/avatars/alice-avatar.jpg",
    "bio": "Software Engineering student.",
    "hobbies": "Gaming, coding, photography"
  }
}
```
- 400 `Username and password are required`: body is not valid JSON, or a field is missing or not a string.
- 401 `Wrong username or password`.

### `POST /api/logout`
Deletes the session for the token in the `Authorization` header.
Always **204**, no body, even with no token or an unknown token (no 401).

### `GET /api/me` 🔒
200: the current `User`.
401 `Not logged in` if the token is missing, unknown or expired.

### `PUT /api/profile` 🔒
Updates the authenticated user's bio and hobbies.

Request:
```json
{
  "bio": "Software Engineering student.",
  "hobbies": "Gaming, coding, photography"
}
```

Both fields are required and must be strings.

| Check | Status | `error` |
|---|---|---|
| Invalid JSON | 400 | `Invalid JSON` |
| Bio or hobbies missing or not a string | 400 | `Bio and hobbies must be strings` |
| Bio or hobbies exceeds 500 characters | 400 | `Bio and hobbies must not exceed 500 characters` |
| User is not authenticated | 401 | `Not logged in` |

Empty strings are allowed to clear the bio or hobbies. Values are stored as sent
(not trimmed); length is counted in characters, not bytes. The body is checked
**before** the login, so a logged-out request with a bad body gets 400, not 401.

200: returns the updated `User` object.

The frontend sends `hobbies` as one comma-separated string (`"Badminton, Cooking"`)
and shows it as chips.

### `POST /api/profile/avatar` 🔒
Uploads or replaces the authenticated user's profile avatar.

Request: `multipart/form-data`

| Field | Type | Required | Description |
|---|---|---|---|
| `image` | File | Yes | Avatar image |

**Validation rules:**
- JPEG, PNG, WebP and GIF images are accepted.
- The uploaded bytes must decode as the format declared by the part's `Content-Type`.
- Animated GIF uploads are accepted when decodable.
- Maximum file size is 2,097,152 bytes (2 MiB).
- User must be authenticated.

| Check | Status | `error` |
|---|---|---|
| Request is not multipart/form-data | 400 | `Expected multipart/form-data` |
| Image field is missing | 400 | `Avatar image is required` |
| Image filename or content is empty | 400 | `Avatar image is empty` |
| Unsupported image type | 400 | `Avatar must be JPEG, PNG, WebP or GIF` |
| Image content is empty | 400 | `Avatar image is empty` |
| Image content is corrupt or does not match its declared type | 400 | `Avatar content is not a valid JPEG, PNG, WebP or GIF` |
| Image exceeds 2,097,152 bytes | 413 | `Avatar must be 2 MB or smaller` |
| User is not authenticated | 401 | `Not logged in` |

200: returns the updated `User` object, including the new `avatar_url`.

The image file is saved in `public/uploads/avatars/`. The database stores its URL path, for example `/uploads/avatars/example.jpg`.

⚠️ The server does not create `public/uploads/avatars/`, and `.gitignore` ignores
everything in `public/uploads/` except `.gitkeep`, so on a fresh clone every upload
fails with 500 `Could not save avatar` until the folder exists (ask backend to
create it at start-up, or to keep it with its own `.gitkeep`).

### `GET /api/posts`
Lists all posts, newest first (by `id`, descending). **Public**: no login needed, never returns 401.

Query parameters (optional):

| Name     | Default | Notes                                                        |
|----------|---------|--------------------------------------------------------------|
| `limit`  | 20      | Clamped to 1–100. A non-number gives the default.            |
| `before` | —       | Return posts with `id < before` (for paging). Ignored if not a positive number. |

200:
```json
{ "posts": [ Post, ... ] }
```

### `POST /api/posts` 🔒
Creates a post. Body is **`multipart/form-data`**:

| Field     | Required | Notes                                                        |
|-----------|----------|--------------------------------------------------------------|
| `content` | yes      | Trimmed (spaces, tabs, newlines). Then 1–500 characters (Unicode code points). |
| `image`   | no       | Decodable JPEG, PNG, WebP or GIF matching the part's `Content-Type`, max 2,097,152 bytes (2 MiB). Animated GIFs are accepted when decodable. A file part with an empty filename is ignored. |

201: the new `Post`.

The server checks in this order, **before** it checks the token:

| Check | Status | `error` |
|---|---|---|
| Whole request larger than 2 MB + 64 KB | 413 | `Request failed` |
| Not `multipart/form-data` | 400 | `Expected multipart/form-data` |
| `content` empty or over 500 characters | 400 | `Post must be 1-500 characters` |
| Image type not JPEG/PNG/WebP/GIF | 400 | `Image must be JPEG, PNG, WebP or GIF` |
| Image over 2,097,152 bytes | 400 | `Image must be 2 MB or smaller` |
| Image content is empty | 400 | `Image content is empty` |
| Image content is corrupt or does not match its declared type | 400 | `Image content is not a valid JPEG, PNG, WebP or GIF` |
| Not logged in | 401 | `Not logged in` |

So a logged-out user who sends an empty post gets 400, not 401.

Uploaded images are saved to `public/uploads/` and served at `/uploads/<file>`.

### `PUT /api/posts/:id` 🔒
Updates the text or caption of one of the authenticated user's posts. The
post's ID, author, and existing image are preserved.

Request body (`application/json`):
```json
{ "content": "Updated post text or photo caption" }
```

`content` is required, trimmed of spaces, tabs, and newlines at its ends, and
must contain 1–500 Unicode code points.

200: the updated `Post` object (same shape as `GET /api/posts`).

| Check | Status | `error` |
|---|---|---|
| Invalid JSON or non-object body | 400 | `Invalid JSON` |
| Missing or non-string `content` | 400 | `Post content is required` |
| `content` empty or over 500 characters | 400 | `Post must be 1-500 characters` |
| Not logged in | 401 | `Not logged in` |
| Post does not exist | 404 | `Post not found` |
| Post belongs to another user | 403 | `You can only edit your own posts` |

### `DELETE /api/posts/:id` 🔒
Deletes a post. Only its author may delete it. `:id` must be digits; anything else is an unknown route (404 `Not found`).

- 204 on success.
- 401 `Not logged in`.
- 404 `Post not found`.
- 403 `You can only delete your own posts`.

### `GET /api/posts/:id/comments`
Lists comments on a post in creation order. Public.

200: `{ "comments": [ Comment, ... ] }`. A `Comment` contains `id`, `post_id`,
`author` (`id`, `username`, `display_name`, `avatar_url`), `content`, and
`created_at`.

- 404 `Post not found`.

### `POST /api/posts/:id/comments` 🔒
Creates a comment. Request body (`application/json`): `{ "content": "..." }`.
Content is trimmed and must contain 1–500 Unicode code points.

- 201: the new `Comment`.
- 400 `Comment must be 1-500 characters`.
- 401 `Not logged in`.
- 404 `Post not found`.

### `DELETE /api/comments/:id` 🔒
Deletes a comment. Only its author may delete it. `:id` must be digits.

- 204 on success (no response body).
- 401 `Not logged in`.
- 403 `You can only delete your own comments`.
- 404 `Comment not found`.

---

### `GET /api/confessions`
Implemented in `server/main.cpp` (table `confessions` in `db/schema.sql`).
Anonymous posts, kept separate from normal posts (they never appear in `GET /api/posts`).
Public. Same paging as posts: `limit` 1–100 (default 20), `before=<id>`, newest first.
The author is stored but **never returned**; `mine` says whether the viewer wrote it
(`false` when logged out).

200:
```json
{ "confessions": [
  { "id": 5, "content": "I still get lost in block B.", "created_at": "2026-12-06T08:30:00Z", "mine": false }
] }
```

### `POST /api/confessions` 🔒
Request: `{ "content": "..." }` (JSON). `content` is trimmed (spaces, tabs, CR, LF)
and counted in characters, not bytes.

Checks, in the server's order (the body is checked **before** the login):

| Check | Status | `error` |
|---|---|---|
| Body is a JSON object with a string `content` | 400 | `Confession content is required` |
| Trimmed `content` is 1–500 characters | 400 | `Confession must be 1-500 characters` |
| Valid token | 401 | `Not logged in` |

201: the new confession, `{ "id": 6, "content": "...", "created_at": "...", "mine": true }`.


## NOT IMPLEMENTED YET

The following features are not yet implemented in the backend. Proposed
endpoint designs are documented in the PROPOSED section below.

| Feature | What is missing |
|---|---|
| Public user profiles | No `GET /api/users/:id` endpoint |
| A user's posts | No endpoint to filter posts by author |
| Edit a post | No `PUT`/`PATCH /api/posts/:id` |
| Anonymous posts | No "anonymous" flag on regular posts |
| Confessions | Implemented: see `GET /api/confessions` and `POST /api/confessions` above |
| Likes | See PROPOSED below |
| Comments | Create, list, and delete: see the implemented comment endpoints below |
| Follow | See PROPOSED below |
| Personalised feed | See PROPOSED below (`?feed=following`) |
| Suggestions | See PROPOSED below |

---

## PROPOSED (used by the Home and Profile pages)
Some features in this section are still proposed and have not yet been
implemented in `server/main.cpp`.

The backend already supports user avatars, bio and hobbies. These implemented
profile features are documented in the main API sections above.

The remaining proposals cover additional User/Post fields, likes, following,
personalised feeds and suggestions.

Errors use the same `{ "error": "..." }` format. 🔒 = needs the Bearer token.

"Viewer" means the logged-in user making the request (none if logged out).


### PROPOSED: extra User fields
The following additional fields are not yet implemented in the backend:

```json
{
  "major": "Software Engineering",
  "intake_year": 2024,
  "followed_by_me": false
}
```

- `major` (string or null): derived from the first 3 letters of the XMUM email.
- `intake_year` (string or null): derived from the first 4 digits after the first 3 letters of the XMUM email.
- `followed_by_me` (boolean): whether the viewer follows this user. Only included in post authors and suggestions; `false` when logged out.

`major` and `intake_year` are derived by the frontend and do not require separate database columns.

⚠️ The frontend can only derive them where it has an email, and the server only
sends the email of the signed-in user (`/api/me`, login, profile updates). For
everyone else (post authors, other profiles, suggestions) there is nothing to
derive from. **PROPOSED:** the server includes `major` and `intake_year` in public
user objects, worked out from the email on the server. The frontend shows them
when present and otherwise derives them itself.

How the frontend derives them from `SWE2409151@xmu.edu.my`: programme code `SWE`
(shown as "Software Engineering"; unknown codes are shown as the code), then
`24` `09` = intake September 2024, so `intake_year` is the number `2024`.

`followed_by_me` requires the follow feature to be implemented.


### PROPOSED: extra Post fields

```json
{
  "id": 12,
  "author": {
    "id": 1,
    "username": "alice",
    "display_name": "Alice Tan",
    "avatar_url": "/uploads/avatars/alice-avatar.jpg"
  },
  "content": "Hello XMUM!",
  "image_url": null,
  "created_at": "2026-12-06T08:30:00Z",
  "like_count": 3,
  "liked_by_me": false,
  "comment_count": 2
}
```

- `like_count`: number of likes on the post.
- `liked_by_me`: whether the viewer has liked the post; `false` when logged out.
- `comment_count`: number of comments on the post.

These additional fields are not yet implemented.
They require likes and comments functionality.

### PROPOSED: `GET /api/posts?feed=following` 🔒
Same as `GET /api/posts` (same `limit`/`before` paging, newest first) but only
posts by users the viewer follows. 401 if not logged in. Without `feed`, the
list is unchanged (all posts). Needs a `follows (follower_id, followee_id)` table.

### PROPOSED: `POST /api/posts/:id/like` 🔒 and `DELETE /api/posts/:id/like` 🔒
Like / unlike. Both are idempotent (liking twice is fine).
200: `{ "liked": true, "like_count": 4 }`. 401 not logged in. 404 `Post not found`.

### PROPOSED: `POST /api/users/:id/follow` 🔒 and `DELETE /api/users/:id/follow` 🔒
Follow / unfollow. Idempotent. 200: `{ "following": true }`.
400 `You cannot follow yourself`. 401. 404 `User not found`.

### PROPOSED: `GET /api/users/suggestions?limit=5`
"People you may know". Public. `limit` 1–10 (default 5). Users the viewer does not
follow yet, never the viewer. 200: `{ "users": [ User, ... ] }`.


### Profile (partially implemented; remaining features proposed)

The backend currently supports the following profile fields:

| Field | Description |
|---|---|
| `id` | User ID |
| `username` | Registered username |
| `display_name` | Registered display name |
| `email` | Registered XMUM student email |
| `avatar_url` | Uploaded profile avatar URL or `null` |
| `bio` | User biography, maximum 500 characters |
| `hobbies` | User hobbies as a string, maximum 500 characters |

Implemented endpoints:
- `GET /api/me` — retrieves the authenticated user's profile.
- `PUT /api/profile` — updates bio and hobbies.
- `POST /api/profile/avatar` — uploads or replaces the profile avatar.

**Additional profile features are still proposed:**
- `major` — derived from the first 3 letters of the XMUM email.
- `intake_year` — derived from the first 4 digits after the first 3 letters of the XMUM email.
- `study_year` — user's current year of study.
- `clubs` — list of clubs joined.
- `followed_by_me` — whether the viewer follows this user.
- `follower_count` — number of followers.
- `following_count` — number of users followed.
- `post_count` — number of posts created.

`major` and `intake_year` are derived by the frontend from the email; they are not separate database fields.

The additional fields and public profile features have not yet been implemented in the backend.

#### PROPOSED: `GET /api/users/:id`
Public. 200: Profile. 404 `User not found`. `followed_by_me` is `false` when logged out.

Profile = the public User fields (no email) plus:
```json
{
  "id": 2, "username": "bob", "display_name": "Bob Lim", "avatar_url": null,
  "bio": "Badminton most evenings.", "hobbies": "Badminton, Cooking",
  "major": "Software Engineering", "intake_year": 2024,
  "study_year": 1, "clubs": ["Badminton Club"],
  "followed_by_me": false, "follower_count": 2, "following_count": 1, "post_count": 2
}
```
Until this exists, the profile page fills **your own** profile from `GET /api/me`
(no counts) and shows "not available yet" for other people's profiles.
`study_year` and `clubs` cannot be edited yet: `PUT /api/profile` only saves
`bio` and `hobbies`.

#### PROPOSED: `GET /api/users/:id/posts?limit=20&before=<id>`
Public. That user's normal posts (never confessions), newest first, same paging
and Post shape as `GET /api/posts`. 200: `{ "posts": [ Post, ... ] }`. 404 `User not found`.
Until this exists, the profile page says posts can't be listed on profiles yet.

### Image upload formats
Post photos and profile avatars accept decodable JPEG, PNG, WebP and GIF images,
up to 2,097,152 bytes per uploaded image.
