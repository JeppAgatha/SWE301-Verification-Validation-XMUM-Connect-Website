# Induced defects (answer key)

This branch (`induced-defects`) contains defects seeded on purpose for the
SWE301 verification and validation exercise. Normal use of the site still
works; each defect shows up only at a boundary value.

## Frontend

| ID | Feature | File | Line | Correct code | Seeded code |
|---|---|---|---|---|---|
| FE-1 | Registration | `public/js/register.js` | 19 | `/^[A-Za-z0-9]{3,30}$/` | `/^[A-Za-z0-9]{2,30}$/` |
| FE-2 | Post (photo upload) | `public/js/feed.js` | 14 | `2 * 1024 * 1024` | `2 * 1000 * 1000` |

### FE-1: 2-character username passes the browser check

- **Requirement:** a username is 3–30 letters or numbers. The register page
  must reject a shorter one itself, without sending it to the server.
- **Defect:** the browser check accepts 2 characters (lower boundary off by one).
- **How to reproduce:** on `register.html` enter username `ab` and valid
  values in every other field, then click Create account.
- **Expected:** the page's own message `Username must be 3-30 characters and
  contain only letters and numbers.` (ends with a full stop), and no
  `POST /api/register` request.
- **Actual:** the form is sent; the server rejects it and its message is shown
  instead: `Username must be 3-30 characters and contain only letters and
  numbers` (no full stop). The account is still not created, so the site keeps
  working; only the client-side validation is wrong.
- **Test technique:** boundary value analysis on the username length (2, 3, 30).

### FE-2: photos just under 2 MB are rejected

- **Requirement:** a post photo may be up to 2 MB (2 × 1024 × 1024 =
  2,097,152 bytes).
- **Defect:** the limit uses decimal megabytes, 2,000,000 bytes, so photos
  from 2,000,001 to 2,097,152 bytes are wrongly refused.
- **How to reproduce:** log in, choose a JPEG or PNG of e.g. 2,050,000 bytes
  (or exactly 2,097,152 bytes) in the post composer.
- **Expected:** the photo preview appears and the post can be published.
- **Actual:** `Image must be 2 MB or smaller.` Smaller photos (e.g. 500 KB)
  work normally.
- **Test technique:** boundary value analysis on the photo size (exactly
  2 MB, just under, just over).

## Backend

Seeded by the backend developer in `server/main.cpp` (branch `induced-defect`,
commit `a2dd2b3`, merged here). `dev/mock-server.mjs` copies both on this branch
so they can also be seen with the mock.

| ID | Feature | File | Line | Correct code | Seeded code |
|---|---|---|---|---|---|
| BE-1 | Registration | `server/main.cpp` (`validPassword`) | 338 | `return hasNumber && hasSpecial;` | `return hasNumber;` (special-character check removed) |
| BE-2 | Anonymous (confessions) | `server/main.cpp` (`handleCreateConfession`) | 764 | count UTF-8 characters | `size_t chars = content.size();` (counts bytes) |

### BE-1: password without a special character is accepted by the server

- **Requirement:** a password needs at least 8 characters, 1 number and 1 special character.
- **Defect:** the server only checks length and a number.
- **How to reproduce:** the register page checks this itself, so send the request
  directly, e.g. `POST /api/register` with password and confirm_password `Secret123`
  (curl, Postman or the browser console).
- **Expected:** 400 `Password must contain at least 8 characters, 1 number and 1 special character`.
- **Actual:** 201, the account is created.
- **Test technique:** API / server-side validation testing, equivalence partitioning
  (password with and without a special character).

### BE-2: confessions are limited to 500 bytes instead of 500 characters

- **Requirement:** a confession is 1–500 characters.
- **Defect:** the server counts bytes. ASCII letters are 1 byte, but Chinese
  characters are 3 bytes and most emoji 4.
- **How to reproduce:** log in, open Confessions and post 200 Chinese characters
  (e.g. `我` 200 times). The page counter shows `200 / 500`.
- **Expected:** the confession is posted.
- **Actual:** `Confession must be 1-500 characters`. English confessions of up to
  500 letters work normally.
- **Test technique:** equivalence partitioning on character type (ASCII vs
  multi-byte), boundary value analysis at 500.
