import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class FrontendMediaNginxTest(unittest.TestCase):
    CONFIGS = ('frontend/nginx.conf', 'frontend/nginx.prod.conf')

    def test_video_and_modern_image_extensions_are_immutably_cached(self):
        for rel in self.CONFIGS:
            with self.subTest(config=rel):
                text = (ROOT / rel).read_text()
                match = re.search(r'location\s+~\*\s+\\\.\(\?:([^)]+)\)\$\s*\{([^}]+)\}', text)
                self.assertIsNotNone(match, f'Static asset cache block missing in {rel}')
                extensions = set(match.group(1).split('|'))
                for ext in ('mp4', 'webm', 'm4v', 'webp', 'avif'):
                    self.assertIn(ext, extensions, f'{ext} missing in static cache block of {rel}')
                block = match.group(2)
                self.assertIn('immutable', block)
                self.assertIn('max-age=31536000', block)

    def test_csp_allows_cloudinary_media_and_api_allows_35m_uploads(self):
        for rel in self.CONFIGS:
            with self.subTest(config=rel):
                text = (ROOT / rel).read_text()
                self.assertIn("media-src 'self' https://res.cloudinary.com blob:;", text)
                self.assertIn('sendfile on;', text)
                self.assertIn('tcp_nopush on;', text)
                api_block = re.search(r'location\s+/api/\s*\{([^}]+)\}', text)
                self.assertIsNotNone(api_block)
                self.assertIn('client_max_body_size 35m;', api_block.group(1))

    def test_nginx_prod_conf_has_world_readable_mode(self):
        mode = (ROOT / 'frontend/nginx.prod.conf').stat().st_mode
        self.assertTrue(mode & 0o004)
        self.assertFalse(mode & 0o022)


if __name__ == '__main__':
    unittest.main()
