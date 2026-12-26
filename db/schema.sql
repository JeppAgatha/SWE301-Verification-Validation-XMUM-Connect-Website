
-- XMUM Connect database schema (MySQL)

USE xmum_connect;

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(100) NOT NULL UNIQUE,
    display_name VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash CHAR(64) NOT NULL,
    avatar_url VARCHAR(2048) NULL,
    bio VARCHAR(500) NULL,
    hobbies VARCHAR(500) NULL,
    faculty VARCHAR(100) NULL,
    major VARCHAR(100) NULL,
    study_year TINYINT UNSIGNED NULL,
    clubs JSON NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS posts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    content VARCHAR(500) NOT NULL,
    image_url VARCHAR(2048),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_posts_created_at (created_at DESC),

    CONSTRAINT chk_post_content
        CHECK (CHAR_LENGTH(content) BETWEEN 1 AND 500),

    CONSTRAINT fk_posts_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS comments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    post_id INT NOT NULL,
    author_id INT NOT NULL,
    content VARCHAR(500) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_comments_post_id_id (post_id, id),

    CONSTRAINT chk_comment_content
        CHECK (CHAR_LENGTH(content) BETWEEN 1 AND 500),

    CONSTRAINT fk_comments_post
        FOREIGN KEY (post_id)
        REFERENCES posts(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_comments_author
        FOREIGN KEY (author_id)
        REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS confessions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    content VARCHAR(500) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_confessions_id (id DESC),

    CONSTRAINT chk_confession_content
        CHECK (CHAR_LENGTH(content) BETWEEN 1 AND 500),

    CONSTRAINT fk_confessions_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sessions (
    token VARCHAR(128) PRIMARY KEY,
    user_id INT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,

    CONSTRAINT fk_sessions_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;



-- Demo data. The password for both demo users is "password123".
-- password_hash is the SHA-256 hex digest; replace with a salted hash
-- (bcrypt/argon2) before any real deployment.
INSERT IGNORE INTO users
    (username, display_name, email, password_hash)
VALUES
    ('alice', 'Alice Tan', 'alice@example.com',
     'ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f'),
    ('bob', 'Bob Lim', 'bob@example.com',
     'ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f');


INSERT INTO posts (user_id, content)
SELECT id, 'Welcome to XMUM Connect!'
FROM users
WHERE username = 'alice'
AND NOT EXISTS (
    SELECT 1 FROM posts
    WHERE content = 'Welcome to XMUM Connect!'
);

INSERT INTO posts (user_id, content)
SELECT id, 'Anyone up for badminton at the sports complex tonight?'
FROM users
WHERE username = 'bob'
AND NOT EXISTS (
    SELECT 1 FROM posts
    WHERE content = 'Anyone up for badminton at the sports complex tonight?'
);
