import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class FrontendMediaNginxTest(unittest.TestCase):
    CONFIGS = ('frontend/nginx.conf', 'frontend/nginx.prod.conf')
    SECURITY_HEADERS = (
        'Content-Security-Policy',
        'Referrer-Policy',
        'X-Content-Type-Options',
        'X-Frame-Options',
    )

    def _assert_has_security_headers(self, block: str, label: str):
        for header in self.SECURITY_HEADERS:
            self.assertIn(f'add_header {header}', block, f'{header} missing in {label}')

    def test_immutable_caching_is_scoped_to_hashed_assets_and_security_headers_preserved(self):
        for rel in self.CONFIGS:
            with self.subTest(config=rel):
                text = (ROOT / rel).read_text()

                assets_match = re.search(r'location\s+\^~\s+/assets/\s*\{([^}]+)\}', text)
                self.assertIsNotNone(assets_match, f'/assets/ location block missing in {rel}')
                assets_block = assets_match.group(1)
                self.assertIn('immutable', assets_block)
                self.assertIn('max-age=31536000', assets_block)
                self._assert_has_security_headers(assets_block, f'{rel} /assets/')

                static_match = re.search(r'location\s+~\*\s+\\\.\(\?:([^)]+)\)\$\s*\{([^}]+)\}', text)
                self.assertIsNotNone(static_match, f'Static asset cache block missing in {rel}')
                extensions = set(static_match.group(1).split('|'))
                for ext in ('mp4', 'webm', 'm4v', 'webp', 'avif'):
                    self.assertIn(ext, extensions, f'{ext} missing in static cache block of {rel}')
                static_block = static_match.group(2)
                self.assertNotIn('immutable', static_block)
                self.assertIn('max-age=86400', static_block)
                self.assertIn('stale-while-revalidate', static_block)
                self._assert_has_security_headers(static_block, f'{rel} static')

                root_match = re.search(r'location\s+/\s*\{([^}]+)\}', text)
                self.assertIsNotNone(root_match, f'Root location block missing in {rel}')
                root_block = root_match.group(1)
                self.assertIn('Cache-Control "no-cache"', root_block)
                self._assert_has_security_headers(root_block, f'{rel} /')

    def test_csp_allows_cloudinary_media_direct_upload_and_api_allows_35m_uploads(self):
        for rel in self.CONFIGS:
            with self.subTest(config=rel):
                text = (ROOT / rel).read_text()
                self.assertIn("media-src 'self' https://res.cloudinary.com blob:;", text)
                self.assertIn('https://api.cloudinary.com', text)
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
