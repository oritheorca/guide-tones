#!/usr/bin/env python3
"""Dev server that disables caching.

python -m http.server sends Last-Modified but no Cache-Control, so browsers
heuristically reuse ES modules without revalidating. That makes edits look
like they did not apply.
"""
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class NoCache(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
    ThreadingHTTPServer(('127.0.0.1', port), NoCache).serve_forever()
