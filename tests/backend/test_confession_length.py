"""Integration tests for POST /api/confessions content-length validation.

Configure XMUM_API_BASE_URL and XMUM_OWNER_TOKEN, then run:
    python3 tests/backend/test_confession_length.py

Successful test cases create confessions, so run against a disposable or
dedicated test database.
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
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")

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


class ConfessionLengthTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.owner_token = os.environ.get("XMUM_OWNER_TOKEN")
        if not cls.owner_token:
            raise RuntimeError("Set required test environment variable XMUM_OWNER_TOKEN")

        status, _ = api_request("/api/me", token=cls.owner_token)
        if status != 200:
            raise RuntimeError("XMUM_OWNER_TOKEN is not valid")

    def content_of_length(self, length, filler="x"):
        prefix = "XC07-" + uuid.uuid4().hex + "-"
        content = prefix + filler * (length - len(prefix))
        self.assertEqual(len(content), length)
        return content

    def submit(self, content):
        return api_request(
            "/api/confessions",
            method="POST",
            token=self.owner_token,
            body={"content": content},
        )

    def fetch_all_confessions(self):
        confessions = []
        before = None
        while True:
            query = {"limit": 100}
            if before is not None:
                query["before"] = before
            status, result = api_request(
                "/api/confessions?" + urllib.parse.urlencode(query),
                token=self.owner_token,
            )
            self.assertEqual(status, 200)
            page = result["confessions"]
            if not page:
                break
            confessions.extend(page)
            if len(page) < 100:
                break
            before = min(confession["id"] for confession in page)
        return confessions

    def assert_saved_once_with_content(self, content):
        saved = [
            confession for confession in self.fetch_all_confessions()
            if confession["content"] == content
        ]
        self.assertEqual(len(saved), 1)
        self.assertEqual(saved[0]["content"], content)

    def assert_not_saved(self, content):
        saved = [
            confession for confession in self.fetch_all_confessions()
            if confession["content"] == content
        ]
        self.assertEqual(saved, [])

    def test_AT_FR04_004_501_characters_rejected_without_record(self):
        content = self.content_of_length(501)
        status, result = self.submit(content)

        self.assertEqual(status, 400)
        self.assertEqual(result["error"], "Confession must be 1-500 characters")
        self.assert_not_saved(content)

    def test_AT_FR04_005_500_characters_saved_unchanged(self):
        content = self.content_of_length(500)
        status, result = self.submit(content)

        self.assertEqual(status, 201)
        self.assertEqual(result["content"], content)
        self.assert_saved_once_with_content(content)

    def test_AT_FR04_009_rejected_then_corrected_submission_saves_once(self):
        rejected = self.content_of_length(501)
        corrected = rejected[:500]

        status, result = self.submit(rejected)
        self.assertEqual(status, 400)
        self.assertEqual(result["error"], "Confession must be 1-500 characters")
        self.assert_not_saved(rejected)

        status, result = self.submit(corrected)
        self.assertEqual(status, 201)
        self.assertEqual(result["content"], corrected)
        self.assert_not_saved(rejected)
        self.assert_saved_once_with_content(corrected)

    def test_500_chinese_characters_are_counted_as_characters(self):
        content = self.content_of_length(500, filler="漢")
        self.assertGreater(len(content.encode("utf-8")), 500)

        status, result = self.submit(content)
        self.assertEqual(status, 201)
        self.assertEqual(result["content"], content)
        self.assert_saved_once_with_content(content)

    def test_501_chinese_characters_are_rejected(self):
        content = self.content_of_length(501, filler="漢")
        self.assertGreater(len(content.encode("utf-8")), 501)

        status, result = self.submit(content)
        self.assertEqual(status, 400)
        self.assertEqual(result["error"], "Confession must be 1-500 characters")
        self.assert_not_saved(content)


if __name__ == "__main__":
    unittest.main()
