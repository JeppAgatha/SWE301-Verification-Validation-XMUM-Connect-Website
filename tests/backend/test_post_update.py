"""Integration tests for PUT /api/posts/:id.

Configure XMUM_API_BASE_URL, XMUM_OWNER_TOKEN, XMUM_OTHER_TOKEN,
XMUM_TEXT_POST_ID, and XMUM_PHOTO_POST_ID, then run:
    python3 tests/backend/test_post_update.py

The configured posts must belong to XMUM_OWNER_TOKEN's user. The text post
must have no image; the photo post must have an image. Content changes made by
successful owner tests are restored after each test.
"""

import json
import os
import unittest
import urllib.error
import urllib.parse
import urllib.request
import uuid


BASE_URL = os.environ.get("XMUM_API_BASE_URL", "http://localhost:8080").rstrip("/")


def api_request(path, method="GET", token=None, body=None):
    headers = {}
    data = None
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")

    request = urllib.request.Request(
        BASE_URL + path, data=data, headers=headers, method=method
    )
    try:
        response = urllib.request.urlopen(request)
    except urllib.error.HTTPError as error:
        response = error

    payload = response.read()
    parsed = json.loads(payload) if payload else None
    return response.code, parsed


class PostUpdateApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        required = (
            "XMUM_OWNER_TOKEN",
            "XMUM_OTHER_TOKEN",
            "XMUM_TEXT_POST_ID",
            "XMUM_PHOTO_POST_ID",
        )
        missing = [key for key in required if not os.environ.get(key)]
        if missing:
            raise RuntimeError("Set required test environment variables: " + ", ".join(missing))

        cls.owner_token = os.environ["XMUM_OWNER_TOKEN"]
        cls.other_token = os.environ["XMUM_OTHER_TOKEN"]
        cls.text_post_id = int(os.environ["XMUM_TEXT_POST_ID"])
        cls.photo_post_id = int(os.environ["XMUM_PHOTO_POST_ID"])

        status, owner = api_request("/api/me", token=cls.owner_token)
        if status != 200:
            raise RuntimeError("XMUM_OWNER_TOKEN is not valid")
        status, other = api_request("/api/me", token=cls.other_token)
        if status != 200 or other["id"] == owner["id"]:
            raise RuntimeError("XMUM_OTHER_TOKEN must belong to another valid user")

        cls.owner_id = owner["id"]
        cls.posts = cls.fetch_all_posts()
        cls.posts_by_id = {post["id"]: post for post in cls.posts}
        if cls.text_post_id == cls.photo_post_id:
            raise RuntimeError("Text and photo post IDs must be different")
        if cls.text_post_id not in cls.posts_by_id or cls.photo_post_id not in cls.posts_by_id:
            raise RuntimeError("Both configured posts must be returned by GET /api/posts")

        text_post = cls.posts_by_id[cls.text_post_id]
        photo_post = cls.posts_by_id[cls.photo_post_id]
        if text_post["author"]["id"] != cls.owner_id or text_post["image_url"] is not None:
            raise RuntimeError("Configured text post must be a text post owned by XMUM_OWNER_TOKEN")
        if photo_post["author"]["id"] != cls.owner_id or not photo_post["image_url"]:
            raise RuntimeError("Configured photo post must be an image post owned by XMUM_OWNER_TOKEN")

    @classmethod
    def fetch_all_posts(cls):
        posts = []
        before = None
        while True:
            query = {"limit": 100}
            if before is not None:
                query["before"] = before
            status, result = api_request(
                "/api/posts?" + urllib.parse.urlencode(query)
            )
            if status != 200:
                raise RuntimeError("Could not retrieve posts")
            page = result["posts"]
            if not page:
                break
            posts.extend(page)
            if len(page) < 100:
                break
            before = min(post["id"] for post in page)
        return posts

    def setUp(self):
        self.before_posts = {
            post["id"]: post for post in self.fetch_all_posts()
        }

    def update_content(self, post_id, content, token):
        return api_request(
            f"/api/posts/{post_id}",
            method="PUT",
            token=token,
            body={"content": content},
        )

    def assert_other_posts_unchanged(self, before, after, excluded_id):
        before_other = {key: value for key, value in before.items() if key != excluded_id}
        after_other = {key: value for key, value in after.items() if key != excluded_id}
        self.assertEqual(before_other, after_other)

    def assert_post_unchanged(self, post_id):
        current = {post["id"]: post for post in self.fetch_all_posts()}
        self.assertEqual(self.before_posts[post_id], current[post_id])

    def restore_content(self, post_id):
        original = self.before_posts[post_id]["content"]
        status, _ = self.update_content(post_id, original, self.owner_token)
        if status != 200:
            raise AssertionError(f"Could not restore post {post_id}")

    def test_AT_FR03_006_owner_edits_text_post(self):
        post_id = self.text_post_id
        updated_content = "XC05 text edit " + uuid.uuid4().hex
        self.addCleanup(self.restore_content, post_id)

        status, updated = self.update_content(
            post_id, updated_content, self.owner_token
        )
        self.assertEqual(status, 200)
        self.assertEqual(updated["content"], updated_content)
        self.assertEqual(updated["id"], post_id)
        self.assertEqual(updated["author"]["id"], self.owner_id)
        self.assertIsNone(updated["image_url"])

        after = {post["id"]: post for post in self.fetch_all_posts()}
        self.assertEqual(after[post_id]["content"], updated_content)
        self.assert_other_posts_unchanged(self.before_posts, after, post_id)

    def test_AT_FR03_007_owner_edits_photo_caption(self):
        post_id = self.photo_post_id
        original_image = self.before_posts[post_id]["image_url"]
        updated_content = "XC05 photo caption edit " + uuid.uuid4().hex
        self.addCleanup(self.restore_content, post_id)

        status, updated = self.update_content(
            post_id, updated_content, self.owner_token
        )
        self.assertEqual(status, 200)
        self.assertEqual(updated["content"], updated_content)
        self.assertEqual(updated["id"], post_id)
        self.assertEqual(updated["author"]["id"], self.owner_id)
        self.assertEqual(updated["image_url"], original_image)

        after = {post["id"]: post for post in self.fetch_all_posts()}
        self.assertEqual(after[post_id]["content"], updated_content)
        self.assertEqual(after[post_id]["image_url"], original_image)
        self.assert_other_posts_unchanged(self.before_posts, after, post_id)

    def test_AT_FR03_008_other_user_cannot_edit_text_post(self):
        status, result = self.update_content(
            self.text_post_id, "Unauthorized text edit", self.other_token
        )
        self.assertEqual(status, 403)
        self.assertEqual(result["error"], "You can only edit your own posts")
        self.assert_post_unchanged(self.text_post_id)

    def test_AT_FR03_009_other_user_cannot_edit_photo_post(self):
        status, result = self.update_content(
            self.photo_post_id, "Unauthorized caption edit", self.other_token
        )
        self.assertEqual(status, 403)
        self.assertEqual(result["error"], "You can only edit your own posts")
        self.assert_post_unchanged(self.photo_post_id)

    def test_overlength_update_is_rejected_without_changing_post(self):
        status, result = self.update_content(
            self.text_post_id, "x" * 501, self.owner_token
        )
        self.assertEqual(status, 400)
        self.assertEqual(result["error"], "Post must be 1-500 characters")
        self.assert_post_unchanged(self.text_post_id)

    def test_unauthenticated_edit_is_rejected(self):
        status, result = self.update_content(
            self.text_post_id, "Unauthenticated edit", None
        )
        self.assertEqual(status, 401)
        self.assertEqual(result["error"], "Not logged in")
        self.assert_post_unchanged(self.text_post_id)

    def test_missing_post_returns_404(self):
        missing_id = max(self.before_posts, default=0) + 1
        status, result = self.update_content(
            missing_id, "Missing post edit", self.owner_token
        )
        self.assertEqual(status, 404)
        self.assertEqual(result["error"], "Post not found")


if __name__ == "__main__":
    unittest.main()
