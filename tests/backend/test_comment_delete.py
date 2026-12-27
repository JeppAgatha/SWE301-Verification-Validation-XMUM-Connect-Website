"""Integration tests for comment creation, listing, and deletion.

Configure XMUM_API_BASE_URL, XMUM_OWNER_TOKEN, XMUM_OTHER_TOKEN, and
XMUM_COMMENT_POST_ID, then run:
    python3 tests/backend/test_comment_delete.py

The test creates a fresh comment for each case and cleans it up if it remains.
"""

import json
import os
import unittest
import urllib.error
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


class CommentDeleteApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        required = (
            "XMUM_OWNER_TOKEN",
            "XMUM_OTHER_TOKEN",
            "XMUM_COMMENT_POST_ID",
        )
        missing = [key for key in required if not os.environ.get(key)]
        if missing:
            raise RuntimeError("Set required test environment variables: " + ", ".join(missing))

        cls.owner_token = os.environ["XMUM_OWNER_TOKEN"]
        cls.other_token = os.environ["XMUM_OTHER_TOKEN"]
        cls.post_id = int(os.environ["XMUM_COMMENT_POST_ID"])

        status, owner = api_request("/api/me", token=cls.owner_token)
        if status != 200:
            raise RuntimeError("XMUM_OWNER_TOKEN is not valid")
        status, other = api_request("/api/me", token=cls.other_token)
        if status != 200 or other["id"] == owner["id"]:
            raise RuntimeError("XMUM_OTHER_TOKEN must belong to another valid user")

        cls.owner_id = owner["id"]

    def setUp(self):
        status, before = api_request(f"/api/posts/{self.post_id}/comments")
        if status != 200:
            self.fail(f"Configured comment post is unavailable: {before}")
        self.comments_before = before["comments"]

        status, created = api_request(
            f"/api/posts/{self.post_id}/comments",
            method="POST",
            token=self.owner_token,
            body={"content": "XC06 test " + uuid.uuid4().hex},
        )
        self.assertEqual(status, 201)
        self.comment = created
        self.assertEqual(created["author"]["id"], self.owner_id)

        status, current = api_request(f"/api/posts/{self.post_id}/comments")
        self.assertEqual(status, 200)
        self.comments_before_delete = current["comments"]

    def tearDown(self):
        status, result = api_request(f"/api/posts/{self.post_id}/comments")
        if status == 200 and any(c["id"] == self.comment["id"] for c in result["comments"]):
            status, _ = api_request(
                f"/api/comments/{self.comment['id']}",
                method="DELETE",
                token=self.owner_token,
            )
            self.assertEqual(status, 204)

    def fetch_comments(self):
        status, result = api_request(f"/api/posts/{self.post_id}/comments")
        self.assertEqual(status, 200)
        return result["comments"]

    def assert_other_comments_unchanged(self, after):
        comment_id = self.comment["id"]
        before_other = {
            c["id"]: c for c in self.comments_before_delete if c["id"] != comment_id
        }
        after_other = {c["id"]: c for c in after if c["id"] != comment_id}
        self.assertEqual(before_other, after_other)

    def test_AT_FR06_004_owner_deletes_own_comment(self):
        status, body = api_request(
            f"/api/comments/{self.comment['id']}",
            method="DELETE",
            token=self.owner_token,
        )
        self.assertEqual(status, 204)
        self.assertIsNone(body)

        after = self.fetch_comments()
        self.assertNotIn(self.comment["id"], {c["id"] for c in after})
        self.assert_other_comments_unchanged(after)

    def test_AT_FR06_005_another_user_cannot_delete_comment(self):
        status, result = api_request(
            f"/api/comments/{self.comment['id']}",
            method="DELETE",
            token=self.other_token,
        )
        self.assertEqual(status, 403)
        self.assertEqual(result["error"], "You can only delete your own comments")
        after = self.fetch_comments()
        self.assertIn(self.comment["id"], {c["id"] for c in after})
        self.assert_other_comments_unchanged(after)

    def test_AT_FR06_006_deleted_comment_is_no_longer_available(self):
        status, _ = api_request(
            f"/api/comments/{self.comment['id']}",
            method="DELETE",
            token=self.owner_token,
        )
        self.assertEqual(status, 204)
        after = self.fetch_comments()
        self.assertNotIn(self.comment["id"], {c["id"] for c in after})
        self.assert_other_comments_unchanged(after)

    def test_unauthenticated_delete_is_rejected(self):
        status, result = api_request(
            f"/api/comments/{self.comment['id']}", method="DELETE"
        )
        self.assertEqual(status, 401)
        self.assertEqual(result["error"], "Not logged in")
        self.assertIn(self.comment["id"], {c["id"] for c in self.fetch_comments()})

    def test_deleted_comment_returns_404(self):
        status, _ = api_request(
            f"/api/comments/{self.comment['id']}",
            method="DELETE",
            token=self.owner_token,
        )
        self.assertEqual(status, 204)

        status, result = api_request(
            f"/api/comments/{self.comment['id']}",
            method="DELETE",
            token=self.owner_token,
        )
        self.assertEqual(status, 404)
        self.assertEqual(result["error"], "Comment not found")


if __name__ == "__main__":
    unittest.main()
