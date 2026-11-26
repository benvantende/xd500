#!/usr/bin/env bash
# Start xd500 on http://localhost:8151 (or the port you give: ./serve.sh 8080).
# xd500 keeps its own port: an installed PWA belongs to its address, so it must not share
# localhost:8000 with other projects. (0x51 is the minilogue xd's MIDI ID.)
# Web MIDI only works on localhost or https, and ES modules need a web server,
# so opening index.html directly won't work.
# This server tells the browser never to cache, so you always run the latest files.
cd "$(dirname "$(readlink -f "$0")")" || exit 1  # works when started through a link too
PORT="${1:-8151}"
URL="http://localhost:$PORT"
echo "xd500 $(grep -o "VERSION = '[^']*'" js/version.js | cut -d"'" -f2) → $URL   (Ctrl+C to stop)"
( sleep 1; command -v xdg-open >/dev/null && xdg-open "$URL" >/dev/null 2>&1 ) &
exec python3 - "$PORT" <<'PY'
import http.server, sys
class NoCache(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), NoCache).serve_forever()
PY
