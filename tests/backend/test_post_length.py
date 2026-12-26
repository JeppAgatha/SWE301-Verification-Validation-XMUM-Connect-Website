"""Integration tests for POST /api/posts content-length validation.

Configure XMUM_API_BASE_URL and XMUM_OWNER_TOKEN, then run:
    python3 tests/backend/test_post_length.py

Successful test cases create posts, so run against a disposable or dedicated
test database.
"""

import json
import os
import unittest
import urllib.error
import urllib.parse
import urllib.request
import uuid


BASE_URL = os.environ.get("XMUM_API_BASE_URL", "http://localhost:8080").rstrip("/")


def api_request(path, method="GET", token=None, body=None, content_type=None):
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if content_type:
        headers["Content-Type"] = content_type

    request = urllib.request.Request(
        BASE_URL + path, data=body, headers=headers, method=method
    )
    try:
        response = urllib.request.urlopen(request)
    except urllib.error.HTTPError as error:
        response = error

    payload = response.read()
    parsed = json.loads(payload) if payload else None
    return response.code, parsed


def multipart_post(content, token):
    boundary = "----XMUMConnect" + uuid.uuid4().hex
    body = b"".join(
        [
            (
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="content"\r\n'
                "Content-Type: text/plain; charset=utf-8\r\n\r\n"
            ).encode("ascii"),
            content.encode("utf-8"),
            f"\r\n--{boundary}--\r\n".encode("ascii"),
        ]
    )
    return api_request(
        "/api/posts",
        method="POST",
        token=token,
        body=body,
        content_type=f"multipart/form-data; boundary={boundary}",
    )


class PostLengthTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.owner_token = os.environ.get("XMUM_OWNER_TOKEN")
        if not cls.owner_token:
            raise RuntimeError("Set required test environment variable XMUM_OWNER_TOKEN")

        status, _ = api_request("/api/me", token=cls.owner_token)
        if status != 200:
            raise RuntimeError("XMUM_OWNER_TOKEN is not valid")

    def content_of_length(self, length, filler="x"):
        prefix = "XC09-" + uuid.uuid4().hex + "-"
        content = prefix + filler * (length - len(prefix))
        self.assertEqual(len(content), length)
        return content

    def fetch_all_posts(self):
        posts = []
        before = None
        while True:
            query = {"limit": 100}
            if before is not None:
                query["before"] = before
            status, result = api_request(
                "/api/posts?" + urllib.parse.urlencode(query),
                token=self.owner_token,
            )
            self.assertEqual(status, 200)
            page = result["posts"]
            if not page:
                break
            posts.extend(page)
            if len(page) < 100:
                break
            before = min(post["id"] for post in page)
        return posts

    def assert_saved_once_with_content(self, content):
        saved = [post for post in self.fetch_all_posts() if post["content"] == content]
        self.assertEqual(len(saved), 1)
        self.assertEqual(saved[0]["content"], content)

    def assert_not_saved(self, content):
        saved = [post for post in self.fetch_all_posts() if post["content"] == content]
        self.assertEqual(saved, [])

    def delete_post(self, post_id):
        status, _ = api_request(
            f"/api/posts/{post_id}", method="DELETE", token=self.owner_token
        )
        self.assertEqual(status, 204)

    def submit_and_check_saved(self, content):
        status, result = multipart_post(content, self.owner_token)
        self.assertEqual(status, 201)
        self.addCleanup(self.delete_post, result["id"])
        self.assertEqual(result["content"], content)
        self.assert_saved_once_with_content(content)

    def assert_rejected_and_not_saved(self, content):
        status, result = multipart_post(content, self.owner_token)
        self.assertEqual(status, 400)
        self.assertEqual(result["error"], "Post must be 1-500 characters")
        self.assert_not_saved(content)

    def test_500_ascii_characters_are_saved_completely_and_retrievable(self):
        self.submit_and_check_saved(self.content_of_length(500))

    def test_501_ascii_characters_are_rejected_without_insertion(self):
        self.assert_rejected_and_not_saved(self.content_of_length(501))

    def test_500_multibyte_characters_are_saved_completely_and_retrievable(self):
        content = self.content_of_length(500, filler="漢")
        self.assertGreater(len(content.encode("utf-8")), 500)
        self.submit_and_check_saved(content)

    def test_501_multibyte_characters_are_rejected_without_insertion(self):
        content = self.content_of_length(501, filler="漢")
        self.assertGreater(len(content.encode("utf-8")), 501)
        self.assert_rejected_and_not_saved(content)


if __name__ == "__main__":
    unittest.main()
