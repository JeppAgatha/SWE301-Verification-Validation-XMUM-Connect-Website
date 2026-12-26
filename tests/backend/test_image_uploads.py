"""HTTP integration tests for post-photo and avatar image validation.

Configure XMUM_API_BASE_URL and XMUM_OWNER_TOKEN, then run:
    python3 tests/backend/test_image_uploads.py

Set XMUM_UPLOAD_DIR if the server does not store files in this checkout's
public/uploads directory. Successful post cases are removed after each test.
Avatar tests change the configured user's avatar; use a disposable account.
The failed-avatar-retention test requires an existing avatar.
"""

import base64
import json
import os
from pathlib import Path
import struct
import unittest
import urllib.error
import urllib.request
import uuid
import zlib


ROOT = Path(__file__).resolve().parents[2]
BASE_URL = os.environ.get("XMUM_API_BASE_URL", "http://localhost:8080").rstrip("/")
UPLOAD_DIR = Path(os.environ.get("XMUM_UPLOAD_DIR", ROOT / "public" / "uploads"))


def png_of_size(png, size):
    iend_start = png.rfind(b"IEND") - 4
    if iend_start < 0:
        raise ValueError("Expected PNG IEND chunk")

    text = b"Comment\0" + b"x" * (size - len(png) - 12 - len(b"Comment\0"))
    chunk_data = b"tEXt" + text
    chunk = (
        struct.pack(">I", len(text))
        + chunk_data
        + struct.pack(">I", zlib.crc32(chunk_data) & 0xFFFFFFFF)
    )
    result = png[:iend_start] + chunk + png[iend_start:]
    if len(result) != size:
        raise ValueError("Could not construct PNG of requested size")
    return result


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


def multipart_request(path, token, content, filename, image_type, image_data):
    boundary = "----XMUMConnect" + uuid.uuid4().hex
    fields = [
        (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="content"\r\n'
            "Content-Type: text/plain; charset=utf-8\r\n\r\n"
        ).encode("ascii"),
        content.encode("utf-8"),
        b"\r\n",
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="image"; filename="{filename}"\r\n'
            f"Content-Type: {image_type}\r\n\r\n"
        ).encode("ascii"),
        image_data,
        f"\r\n--{boundary}--\r\n".encode("ascii"),
    ]
    return api_request(
        path,
        method="POST",
        token=token,
        body=b"".join(fields),
        content_type=f"multipart/form-data; boundary={boundary}",
    )


class ImageUploadTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.token = os.environ.get("XMUM_OWNER_TOKEN")
        if not cls.token:
            raise RuntimeError("Set required test environment variable XMUM_OWNER_TOKEN")

        status, _ = api_request("/api/me", token=cls.token)
        if status != 200:
            raise RuntimeError("XMUM_OWNER_TOKEN is not valid")

        cls.png = base64.b64decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAERlWElm"
            "TU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAaAD"
            "AAQAAAABAAAAAQAAAAD5Ip3+AAAADUlEQVQIHWPY2BA8DQAFhQIbZ/nCxAAAAABJRU5ErkJg"
            "gg=="
        )
        cls.jpeg = base64.b64decode(
            "/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAA"
            "AAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAaADAAQAAAABAAAAAQAAAAD/wAARCAABAAED"
            "ASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIE"
            "AwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRol"
            "JicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eHl6goOEhYaHiImK"
            "kpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq"
            "8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQD"
            "BAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcY"
            "GRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWmNkZWZnaGlqc3R1dnd4eHl6goOEhYaHiImK"
            "kpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq"
            "8vP09fb3+Pn6/9sAQwACAgICAgIDAgIDBQMDAwUGBQUFBQYIBgYGBgYICggICAgICAoKCgoK"
            "CgoKDAwMDAwMDg4ODg4PDw8PDw8PDw8P/9sAQwECAgIEBAQHBAQHEAsJCxAQEBAQEBAQEBAQ"
            "EBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ/90ABAAB/9oADAMBAAIR"
            "AxEAPwD7oooor83P0Q//2Q=="
        )
        cls.gif = bytes.fromhex(
            "47494638396101000100800000000000ffffff21f90401000000002c"
            "00000000010001000002024401003b"
        )
        cls.animated_gif = bytes.fromhex(
            "47494638396101000100800000000000ffffff"
            "21f90401000000002c0000000001000100000202440100"
            "21f90401000000002c0000000001000100000202440100"
            "3b"
        )
        cls.webp = base64.b64decode(
            "UklGRhwAAABXRUJQVlA4TA8AAAAvAAAAAAcQ/Y/+ByKi/wEA"
        )

    def setUp(self):
        self.created_posts = []

    def tearDown(self):
        for post_id, image_url in self.created_posts:
            status, _ = api_request(
                f"/api/posts/{post_id}", method="DELETE", token=self.token
            )
            self.assertEqual(status, 204)
            if image_url:
                image_path = UPLOAD_DIR / Path(image_url).name
                if image_path.is_file():
                    image_path.unlink()

    def snapshot_uploads(self, directory=UPLOAD_DIR):
        if not directory.exists():
            return set()
        return {
            path.relative_to(directory)
            for path in directory.rglob("*")
            if path.is_file()
        }

    def posts_with_content(self, content):
        status, result = api_request(
            "/api/posts?limit=100", token=self.token
        )
        self.assertEqual(status, 200)
        return [post for post in result["posts"] if post["content"] == content]

    def post_image(self, image_data, filename, image_type, content=None):
        content = content or "XC08 image test " + uuid.uuid4().hex
        status, result = multipart_request(
            "/api/posts", self.token, content, filename, image_type, image_data
        )
        if status == 201:
            self.created_posts.append((result["id"], result["image_url"]))
        return content, status, result

    def test_invalid_post_images_are_rejected_without_storage(self):
        cases = (
            ("empty PNG", "empty.png", "image/png", b"", "Image content is empty"),
            (
                "plain text renamed PNG",
                "text.png",
                "image/png",
                b"this is not a PNG image",
                "Image content is not a valid JPEG, PNG, WebP or GIF",
            ),
            (
                "truncated PNG",
                "truncated.png",
                "image/png",
                self.png[:-12],
                "Image content is not a valid JPEG, PNG, WebP or GIF",
            ),
            (
                "PNG declared as JPEG",
                "mismatch.jpg",
                "image/jpeg",
                self.png,
                "Image content is not a valid JPEG, PNG, WebP or GIF",
            ),
        )

        for label, filename, image_type, data, error in cases:
            with self.subTest(case=label):
                content_marker = "XC08 invalid " + uuid.uuid4().hex
                before_files = self.snapshot_uploads()
                content, status, result = self.post_image(
                    data, filename, image_type, content_marker
                )
                self.assertEqual(status, 400)
                self.assertEqual(result["error"], error)
                self.assertEqual(self.posts_with_content(content), [])
                self.assertEqual(self.snapshot_uploads(), before_files)

    def test_valid_png_jpeg_webp_and_gif_are_accepted(self):
        cases = (
            ("valid.png", "image/png", self.png),
            ("valid.jpg", "image/jpeg", self.jpeg),
            ("valid.webp", "image/webp", self.webp),
            ("valid.gif", "image/gif", self.gif),
            ("animated.gif", "image/gif", self.animated_gif),
        )
        for filename, image_type, data in cases:
            with self.subTest(image=filename):
                content, status, result = self.post_image(
                    data, filename, image_type
                )
                self.assertEqual(status, 201)
                self.assertEqual(result["content"], content)
                self.assertTrue(result["image_url"])
                self.assertEqual(len(self.posts_with_content(content)), 1)

    def test_post_image_size_limit_is_preserved(self):
        max_bytes = 2 * 1024 * 1024
        at_limit = png_of_size(self.png, max_bytes)
        content, status, result = self.post_image(
            at_limit, "limit.png", "image/png"
        )
        self.assertEqual(status, 201)
        self.assertEqual(len(self.posts_with_content(content)), 1)
        self.assertEqual(
            (UPLOAD_DIR / Path(result["image_url"]).name).stat().st_size,
            max_bytes,
        )

        too_large = png_of_size(self.png, max_bytes + 1)
        content_marker = "XC08 oversized " + uuid.uuid4().hex
        before_files = self.snapshot_uploads()
        content, status, result = self.post_image(
            too_large, "oversized.png", "image/png", content_marker
        )
        self.assertEqual(status, 400)
        self.assertEqual(result["error"], "Image must be 2 MB or smaller")
        self.assertEqual(self.posts_with_content(content), [])
        self.assertEqual(self.snapshot_uploads(), before_files)

    def test_valid_avatar_formats_are_accepted(self):
        cases = (
            ("valid.jpg", "image/jpeg", self.jpeg),
            ("valid.png", "image/png", self.png),
            ("valid.webp", "image/webp", self.webp),
            ("valid.gif", "image/gif", self.gif),
            ("animated.gif", "image/gif", self.animated_gif),
        )
        for filename, image_type, data in cases:
            with self.subTest(image=filename):
                status, result = multipart_request(
                    "/api/profile/avatar",
                    self.token,
                    "",
                    filename,
                    image_type,
                    data,
                )
                self.assertEqual(status, 200)
                self.assertTrue(result["avatar_url"].endswith(Path(filename).suffix))
                saved_path = UPLOAD_DIR / "avatars" / Path(result["avatar_url"]).name
                self.assertEqual(saved_path.read_bytes(), data)

    def test_avatar_at_limit_is_accepted_and_over_limit_preserves_it(self):
        max_bytes = 2 * 1024 * 1024
        at_limit = png_of_size(self.png, max_bytes)
        status, accepted = multipart_request(
            "/api/profile/avatar",
            self.token,
            "",
            "limit.png",
            "image/png",
            at_limit,
        )
        self.assertEqual(status, 200)
        self.assertEqual(
            (UPLOAD_DIR / "avatars" / Path(accepted["avatar_url"]).name).stat().st_size,
            max_bytes,
        )

        before_files = self.snapshot_uploads(UPLOAD_DIR / "avatars")
        too_large = png_of_size(self.png, max_bytes + 1)
        status, result = multipart_request(
            "/api/profile/avatar",
            self.token,
            "",
            "oversized.png",
            "image/png",
            too_large,
        )
        self.assertEqual(status, 413)
        self.assertEqual(result["error"], "Avatar must be 2 MB or smaller")

        status, after = api_request("/api/me", token=self.token)
        self.assertEqual(status, 200)
        self.assertEqual(after["avatar_url"], accepted["avatar_url"])
        self.assertEqual(self.snapshot_uploads(UPLOAD_DIR / "avatars"), before_files)

    def test_invalid_avatar_uploads_preserve_existing_avatar(self):
        status, before = api_request("/api/me", token=self.token)
        self.assertEqual(status, 200)
        if not before["avatar_url"]:
            self.skipTest("Use a test account with an existing avatar")

        cases = (
            (
                "empty",
                "empty.png",
                "image/png",
                b"",
                "Avatar image is empty",
            ),
            (
                "unsupported",
                "unsupported.bmp",
                "image/bmp",
                self.png,
                "Avatar must be JPEG, PNG, WebP or GIF",
            ),
            (
                "plain text",
                "text.png",
                "image/png",
                b"not an image",
                "Avatar content is not a valid JPEG, PNG, WebP or GIF",
            ),
            (
                "corrupt",
                "corrupt.png",
                "image/png",
                self.png[:-12],
                "Avatar content is not a valid JPEG, PNG, WebP or GIF",
            ),
            (
                "MIME mismatch",
                "mismatch.jpg",
                "image/jpeg",
                self.png,
                "Avatar content is not a valid JPEG, PNG, WebP or GIF",
            ),
        )
        for label, filename, image_type, data, expected_error in cases:
            with self.subTest(case=label):
                avatar_dir = UPLOAD_DIR / "avatars"
                before_files = self.snapshot_uploads(avatar_dir)
                status, result = multipart_request(
                    "/api/profile/avatar",
                    self.token,
                    "",
                    filename,
                    image_type,
                    data,
                )
                self.assertEqual(status, 400)
                self.assertEqual(result["error"], expected_error)

                status, after = api_request("/api/me", token=self.token)
                self.assertEqual(status, 200)
                self.assertEqual(after["avatar_url"], before["avatar_url"])
                self.assertEqual(self.snapshot_uploads(avatar_dir), before_files)


if __name__ == "__main__":
    unittest.main()
