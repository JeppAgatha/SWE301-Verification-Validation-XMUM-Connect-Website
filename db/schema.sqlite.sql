-- XMUM Connect database schema (SQLite)
-- Create the database:  sqlite3 xmum-connect.db < db/schema.sql

PRAGMA foreign_keys = ON;

DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS posts;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,      -- e.g. student ID or XMUM email
    display_name  TEXT    NOT NULL,
    password_hash TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE posts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content    TEXT    NOT NULL CHECK (length(content) BETWEEN 1 AND 1000),
    image_url  TEXT,                            -- e.g. /uploads/abc123.jpg
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_posts_created_at ON posts(created_at DESC);

CREATE TABLE sessions (
    token      TEXT    PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT    NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT    NOT NULL
);

-- Demo data. The password for both demo users is "password123".
-- password_hash is the SHA-256 hex digest; replace with a salted hash
-- (bcrypt/argon2) before any real deployment.
INSERT INTO users (username, display_name, password_hash) VALUES
    ('alice', 'Alice Tan', 'ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f'),
    ('bob',   'Bob Lim',   'ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f');

INSERT INTO posts (user_id, content) VALUES
    (1, 'Welcome to XMUM Connect!'),
    (2, 'Anyone up for badminton at the sports complex tonight?');
