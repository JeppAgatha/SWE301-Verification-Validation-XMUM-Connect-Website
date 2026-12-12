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
{ "id": 1, "username": "alice", "display_name": "Alice Tan" }
```
`email` and `password_hash` are never returned.

### Post
```json
{
  "id": 12,
  "author": { "id": 1, "username": "alice", "display_name": "Alice Tan" },
  "content": "Hello XMUM!",
  "image_url": "/uploads/1733473800000-ab12cd34.jpg",
  "created_at": "2026-12-06T08:30:00Z"
}
```
`image_url` is `null` when the post has no image.

---

## Endpoints

### `POST /api/register`
Creates an account. No login needed. **Does not log the user in** (no token is returned).

Request:
```json
{
  "username": "charlie",
  "display_name": "Charlie Ng",
  "email": "charlie@example.com",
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
| `email` matches `^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$` (any domain) | 400 | `Please enter a valid email address` |
| `password` is at least 8 bytes, has a digit and has a character that is not a letter, digit or space | 400 | `Password must contain at least 8 characters, 1 number and 1 special character` |
| `password` equals `confirm_password` | 400 | `Passwords do not match` |
| Username not taken (case-insensitive) | 409 | `Username is already taken` |
| Email not taken (case-insensitive) | 409 | `Email is already registered` (or `Username or email is already registered` when the stored email differs only in letter case) |

201:
```json
{
  "message": "Registration successful",
  "user": { "id": 3, "username": "charlie", "display_name": "Charlie Ng" }
}
```

The server does not check for a campus email domain. A campus-only rule would
need a backend change (ask backend).

**PROPOSED: campus email only.** Campus emails are the student ID followed by
`@xmu.edu.my`, e.g. `SWE2409151@xmu.edu.my`. The register page already
enforces this in the browser with
`^[A-Za-z]+[0-9]+@xmu\.edu\.my$` (case-insensitive: programme letters, then digits).
Proposed server rule, checked after the general email format:

| Check | Status | `error` |
|---|---|---|
| `email` matches `^[A-Za-z]+[0-9]+@xmu\.edu\.my$` (case-insensitive) | 400 | `Please use your campus email (student ID followed by @xmu.edu.my)` |

Until the server does this, an API client that skips the page can still register
with any email address. The mock server matches the real server and also accepts any domain.

### `POST /api/login`
Request:
```json
{ "username": "alice", "password": "<password>" }
```
200:
```json
{ "token": "9f1c...e2", "user": { "id": 1, "username": "alice", "display_name": "Alice Tan" } }
```
- 400 `Username and password are required`: body is not valid JSON, or a field is missing or not a string.
- 401 `Wrong username or password`.

### `POST /api/logout`
Deletes the session for the token in the `Authorization` header.
Always **204**, no body, even with no token or an unknown token (no 401).

### `GET /api/me` 🔒
200: the current `User`.
401 `Not logged in` if the token is missing, unknown or expired.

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
| `content` | yes      | Trimmed (spaces, tabs, newlines). Then 1–1000 characters (Unicode code points). |
| `image`   | no       | JPEG, PNG or GIF, max 5 MB. The type is taken from the part's `Content-Type`. A file part with an empty filename is ignored. |

201: the new `Post`.

The server checks in this order, **before** it checks the token:

| Check | Status | `error` |
|---|---|---|
| Whole request larger than 5 MB + 64 KB | 413 | `Request failed` |
| Not `multipart/form-data` | 400 | `Expected multipart/form-data` |
| `content` empty or over 1000 characters | 400 | `Post must be 1-1000 characters` |
| Image type not JPEG/PNG/GIF | 400 | `Image must be JPEG, PNG or GIF` |
| Image over 5 MB | 413 | `Image must be 5 MB or smaller` |
| Not logged in | 401 | `Not logged in` |

So a logged-out user who sends an empty post gets 400, not 401.

Uploaded images are saved to `public/uploads/` and served at `/uploads/<file>`.

### `DELETE /api/posts/:id` 🔒
Deletes a post. Only its author may delete it. `:id` must be digits; anything else is an unknown route (404 `Not found`).

- 204 on success.
- 401 `Not logged in`.
- 404 `Post not found`.
- 403 `You can only delete your own posts`.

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

The frontend scope needs the features below. `server/main.cpp` and
`db/schema.sql` have nothing for them yet (no tables, no routes, no fields).
Endpoint shapes are added here as **PROPOSED** when the page that needs them is built.

| Feature | What is missing |
|---|---|
| User profiles | See PROPOSED below (`GET /api/users/:id`, `GET /api/users/:id/posts`) |
| Edit own profile | See PROPOSED below (`PUT /api/me/profile`, `POST /api/me/avatar`) |
| A user's posts | Filter posts by author |
| Edit a post | No `PUT`/`PATCH /api/posts/:id` |
| Anonymous posts | No "anonymous" flag on posts |
| Confessions | Implemented: see `GET /api/confessions` and `POST /api/confessions` above |
| Likes | See PROPOSED below |
| Comments | List and add: see PROPOSED below. Delete a comment: not proposed yet |
| Follow | See PROPOSED below (follow/unfollow; counts are in the Profile object) |
| Personalised feed | See PROPOSED below (`?feed=following`) |
| Suggestions | See PROPOSED below |

---

## PROPOSED (used by the Home and Profile pages)

Everything in this section is implemented in `dev/mock-server.mjs` only.
**None of it exists in `server/main.cpp`** — please review and implement.
Until then, on the real server: the extra fields are missing (the frontend
falls back to 0 / hidden), and these routes return 404, which the frontend
shows as an error and rolls back.

Errors use the same `{ "error": "..." }` format. 🔒 = needs the Bearer token.
"Viewer" means the logged-in user making the request (none if logged out).

### PROPOSED: extra User fields
```json
{ "id": 2, "username": "bob", "display_name": "Bob Lim",
  "major": "Software Engineering", "intake_year": 2024, "avatar_url": null,
  "followed_by_me": false }
```
- `major` (string or null), `intake_year` (number or null), `avatar_url` (string or null).
- `followed_by_me`: does the viewer follow this user? Only in post authors and suggestions; `false` when logged out.
- Needs new `users` columns: `major`, `intake_year`, `avatar_url`.

### PROPOSED: extra Post fields
```json
{ "id": 12, "author": { ...User with the fields above... },
  "content": "Hello XMUM!", "image_url": null, "created_at": "2026-12-06T08:30:00Z",
  "like_count": 3, "liked_by_me": false, "comment_count": 2 }
```
`liked_by_me` is `false` when logged out. Needs new tables `likes (post_id, user_id)` and `comments`.

### PROPOSED: `GET /api/posts?feed=following` 🔒
Same as `GET /api/posts` (same `limit`/`before` paging, newest first) but only
posts by users the viewer follows. 401 if not logged in. Without `feed`, the
list is unchanged (all posts). Needs a `follows (follower_id, followee_id)` table.

### PROPOSED: `POST /api/posts/:id/like` 🔒 and `DELETE /api/posts/:id/like` 🔒
Like / unlike. Both are idempotent (liking twice is fine).
200: `{ "liked": true, "like_count": 4 }`. 401 not logged in. 404 `Post not found`.

### PROPOSED: `GET /api/posts/:id/comments`
Public. Oldest first. 200: `{ "comments": [ Comment, ... ] }`. 404 `Post not found`.
```json
{ "id": 7, "post_id": 12, "author": { "id": 2, "username": "bob", "display_name": "Bob Lim",
  "major": "Software Engineering", "intake_year": 2024, "avatar_url": null },
  "content": "Count me in!", "created_at": "2026-12-06T09:00:00Z" }
```

### PROPOSED: `POST /api/posts/:id/comments` 🔒
Body `{ "content": "..." }`, trimmed, 1–500 characters.
201: the new Comment. 400 `Comment must be 1-500 characters`. 401. 404 `Post not found`.

### PROPOSED: `POST /api/users/:id/follow` 🔒 and `DELETE /api/users/:id/follow` 🔒
Follow / unfollow. Idempotent. 200: `{ "following": true }`.
400 `You cannot follow yourself`. 401. 404 `User not found`.

### PROPOSED: `GET /api/users/suggestions?limit=5`
"People you may know". Public. `limit` 1–10 (default 5). Users the viewer does not
follow yet, never the viewer. 200: `{ "users": [ User, ... ] }`.

### PROPOSED: Profile (used by `profile.html`)
New columns on `users` (all optional): `bio` (≤ 300 characters), `study_year`
(1–6), `hobbies` and `clubs` (lists of up to 10 short strings, each ≤ 40
characters; e.g. a JSON column or two small tables). `major`, `intake_year` and
`avatar_url` are the extra User fields above.

**Profile object** = User (with the extra fields) plus:
```json
{
  "id": 1, "username": "alice", "display_name": "Alice Tan",
  "major": "Computer Science", "intake_year": 2023, "avatar_url": null, "followed_by_me": false,
  "bio": "Coffee-powered CS student.", "study_year": 2,
  "hobbies": ["Coding", "Bouldering"], "clubs": ["Computer Science Society"],
  "follower_count": 2, "following_count": 2, "post_count": 1
}
```
Empty fields are `null` (`bio`, `major`, `intake_year`, `study_year`, `avatar_url`)
or `[]` (`hobbies`, `clubs`).

#### PROPOSED: `GET /api/users/:id`
Public. 200: Profile. 404 `User not found`. `followed_by_me` is `false` when logged out.

#### PROPOSED: `GET /api/users/:id/posts?limit=20&before=<id>`
Public. That user's normal posts (never confessions), newest first, same paging
and Post shape as `GET /api/posts`. 200: `{ "posts": [ Post, ... ] }`. 404 `User not found`.

#### PROPOSED: `PUT /api/me/profile` 🔒
Replaces the logged-in user's editable fields. JSON body (the page always sends all of them):
```json
{ "display_name": "Alice Tan", "bio": "...", "major": "Computer Science",
  "intake_year": 2023, "study_year": 2, "hobbies": ["Coding"], "clubs": ["Hiking Club"] }
```
Strings are trimmed; `""` and `null` clear a field. Duplicate list items are dropped.

| Check (in this order) | Status | `error` |
|---|---|---|
| Valid token | 401 | `Not logged in` |
| `display_name` is 1–100 bytes (same rule as register) | 400 | `Display name is required and must not exceed 100 characters` |
| `bio` ≤ 300 characters | 400 | `Bio must be 300 characters or fewer` |
| `major` ≤ 100 characters | 400 | `Major must be 100 characters or fewer` |
| `intake_year` is `null` or an integer 2000–2100 | 400 | `Intake year must be between 2000 and 2100` |
| `study_year` is `null` or an integer 1–6 | 400 | `Study year must be between 1 and 6` |
| `hobbies`: ≤ 10 strings, each ≤ 40 characters | 400 | `Hobbies: up to 10, each up to 40 characters` |
| `clubs`: ≤ 10 strings, each ≤ 40 characters | 400 | `Clubs: up to 10, each up to 40 characters` |

200: the updated Profile.

#### PROPOSED: `POST /api/me/avatar` 🔒
`multipart/form-data` with one file field `avatar`. Replaces the profile picture.

| Check (in this order) | Status | `error` |
|---|---|---|
| Valid token | 401 | `Not logged in` |
| A file was sent in `avatar` | 400 | `Please choose a picture` |
| Type is JPEG, PNG or WebP | 400 | `Picture must be JPEG, PNG or WebP` |
| Size ≤ 2 MB | 413 | `Picture must be 2 MB or smaller` |

200: `{ "avatar_url": "/uploads/avatar-1-1765400000000.png" }`. After this, every
User/author object for this user should carry the new `avatar_url`.

### PROPOSED: images and post length
- Accept `image/webp` in `POST /api/posts` (today: JPEG, PNG, GIF → WebP gets 400).
- The frontend now limits posts to **500** characters and images to **2 MB**
  (JPEG, PNG or WebP). The server's 1000 / 5 MB limits still apply and are
  looser, so nothing breaks; lowering them on the server would make the rule
  hold for every client (ask backend).
