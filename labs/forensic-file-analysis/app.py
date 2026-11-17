"""Forensic File Analysis: a long log file with one encoded line.

The log is generated in memory at start, with this instance's flag hidden in it (ROT13).
"""
from http.server import BaseHTTPRequestHandler, HTTPServer
import codecs
import random

FLAG_PATH = "/run/ctf/flag"  # written by ctf-init.sh at start (per-instance flag)

SERVICES = ["sshd", "cron", "nginx", "kernel", "systemd", "postfix"]
MESSAGES = [
    "session opened for user backup by (uid=0)",
    "Accepted publickey for deploy from 10.0.4.12 port 51022 ssh2",
    "(root) CMD (/usr/local/bin/rotate-logs.sh)",
    "GET /healthz 200 0.002s",
    "Started Daily apt download activities.",
    "connect from mail.example.org[192.0.2.25]",
    "eth0: link up, 1000Mbps, full-duplex",
    "Failed password for invalid user admin from 203.0.113.7 port 40112 ssh2",
    "Reached target Timers.",
]


def build_log(flag):
    rng = random.Random()
    lines = ["This is a sample log file.", "It contains no useful information.", "Or does it?", ""]
    secret_at = rng.randint(120, 260)
    for i in range(400):
        ts = f"Mar 14 {9 + i // 120:02d}:{(i // 2) % 60:02d}:{(i * 7) % 60:02d}"
        if i == secret_at:
            note = codecs.encode("note to self: the key is " + flag, "rot13")
            lines.append(f"{ts} host7 backupd[2231]: {note}")
        else:
            svc = rng.choice(SERVICES)
            lines.append(f"{ts} host7 {svc}[{rng.randint(100, 9999)}]: {rng.choice(MESSAGES)}")
    return ("\n".join(lines) + "\n").encode()


with open(FLAG_PATH) as f:
    LOG = build_log(f.read().strip())


class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/log.txt":
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(LOG)
        else:
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b'<html><body><a href="/log.txt">Download log file</a></body></html>')

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("Log server on :80", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("0.0.0.0", 80), RequestHandler).serve_forever()
