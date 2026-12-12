#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CDA Level 1 冲刺提分系统后端 v2.0
- 零第三方依赖（Python 标准库）
- 静态资源服务（模块化前端 + JSON 题库/速查库，自动 gzip）
- 进度/FSRS/错因/模考诊断/打卡 REST API + JSON 原子持久化
- 保护机制：全局写锁、空数据防覆盖、滚动 .prev 备份、fsync 落盘、向后兼容 v1 data.json
"""
import email.utils
import gzip
import json
import os
import re
import sys
import threading
from datetime import date
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

BASE = os.path.dirname(os.path.abspath(__file__))
APP_DIR = os.path.normpath(os.path.join(BASE, "..", "app"))
DATA_FILE = os.path.join(BASE, "data.json")
PREV_FILE = DATA_FILE + ".prev"

_LOCK = threading.Lock()
_DATE_RE = re.compile(r"^\d{4}-\d{1,2}-\d{1,2}$")
_MAX_CHECKINS = 400


def load_db():
    if os.path.exists(DATA_FILE):
        try:
            with open(DATA_FILE, encoding="utf-8") as f:
                db = json.load(f)
            db.setdefault("progress", None)
            db.setdefault("checkins", {})
            return db
        except Exception:
            pass
    return {"progress": None, "checkins": {}}


def save_db(db):
    try:
        if os.path.exists(DATA_FILE):
            with open(DATA_FILE, "rb") as src, open(PREV_FILE, "wb") as dst:
                dst.write(src.read())
    except Exception:
        pass
    tmp = DATA_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(db, f, ensure_ascii=False, indent=1)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, DATA_FILE)


def merge_progress(old, new):
    """时间戳新者优先；拦截新设备空数据覆盖老数据；保护 v1/v2 字段不丢失。"""
    if not isinstance(new, dict):
        return old
    if not old:
        return new

    def _ts(value):
        try:
            return int(value)
        except (TypeError, ValueError, OverflowError):
            return 0

    if _ts(new.get("updatedAt")) < _ts(old.get("updatedAt")):
        return old
    if new.get("_reset"):
        return {k: v for k, v in new.items() if k != "_reset"}

    merged = dict(new)
    # 保护旧版客户端同步时不覆盖 v2 新增字段
    for key in ("seen", "fsrs", "mistakeTags", "mockHistory", "examDate", "dailyGoal"):
        if key not in merged and key in old:
            merged[key] = old[key]

    old_ans = old.get("ans") or {}
    new_ans = merged.get("ans") or {}
    if not new_ans and old_ans:
        merged["ans"] = old_ans
        merged["days"] = old.get("days") or {}
        if not merged.get("wrong") and old.get("wrong"):
            merged["wrong"] = old["wrong"]
        if not merged.get("fsrs") and old.get("fsrs"):
            merged["fsrs"] = old["fsrs"]
    return merged


class Handler(SimpleHTTPRequestHandler):
    server_version = "CDA/2.0"
    protocol_version = "HTTP/1.1"

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=APP_DIR, **kw)

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _send_body(self, body, ctype, code=200, extra_headers=None):
        accept = self.headers.get("Accept-Encoding", "") or ""
        compressed = False
        if len(body) > 1024 and "gzip" in accept:
            body = gzip.compress(body, 6)
            compressed = True
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", ctype)
        if compressed:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        if extra_headers:
            for hk, hv in extra_headers.items():
                self.send_header(hk, hv)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_static(self, data, ctype, st, path_str):
        ims = self.headers.get("If-Modified-Since")
        mtime = int(st.st_mtime)
        last_mod = email.utils.formatdate(mtime, usegmt=True)
        if ims:
            try:
                ims_dt = email.utils.parsedate_to_datetime(ims)
                if ims_dt and int(ims_dt.timestamp()) >= mtime:
                    self.send_response(304)
                    self._cors()
                    self.send_header("Last-Modified", last_mod)
                    self.end_headers()
                    return
            except Exception:
                pass
        cache = "no-cache" if path_str.endswith((".html", ".js", ".css")) else "public, max-age=300"
        self._send_body(data, ctype, 200, {"Last-Modified": last_mod, "Cache-Control": cache})

    def _json(self, obj, code=200):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self._send_body(raw, "application/json; charset=utf-8", code, {"Cache-Control": "no-store"})

    def _read_body(self, limit=4 * 1024 * 1024):
        try:
            n = int(str(self.headers.get("Content-Length", "0")).strip())
        except (TypeError, ValueError):
            return None
        if n <= 0 or n > limit:
            return None
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return None

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, BrokenPipeError, ConnectionAbortedError)):
            return
        super().handle_error(request, client_address)

    def log_message(self, fmt, *args):
        # 精简访问日志，避免静态资源刷屏
        if args and str(args[0]).startswith(("PUT ", "POST ")):
            super().log_message(fmt, *args)

    def do_GET(self):
        p = urlparse(self.path).path
        if p == "/favicon.ico":
            body = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">🎯</text></svg>'.encode("utf-8")
            return self._send_body(body, "image/svg+xml; charset=utf-8")
        if p == "/api/progress":
            with _LOCK:
                db = load_db()
            return self._json({"data": db["progress"]})
        if p == "/api/checkins":
            with _LOCK:
                db = load_db()
            return self._json({"data": db["checkins"]})
        if p == "/api/health":
            with _LOCK:
                db = load_db()
            prog = db.get("progress") or {}
            return self._json({
                "ok": True,
                "version": "2.0",
                "today": date.today().isoformat(),
                "answered_kinds": len(prog.get("ans") or {}),
                "wrong_count": len(prog.get("wrong") or []),
                "fsrs_cards": len(prog.get("fsrs") or {}),
                "checkin_days": len(db.get("checkins") or {}),
            })

        path = self.translate_path(self.path)
        if os.path.isdir(path):
            path = os.path.join(path, "index.html")
        if os.path.isfile(path):
            try:
                with open(path, "rb") as f:
                    data = f.read()
                    st = os.fstat(f.fileno())
            except OSError:
                return self.send_error(404)
            ctype = self.guess_type(path)
            if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
                ctype += "; charset=utf-8"
            return self._send_static(data, ctype, st, path)
        return self.send_error(404)

    def do_PUT(self):
        p = urlparse(self.path).path
        if p == "/api/progress":
            body = self._read_body()
            if not isinstance(body, dict):
                return self._json({"error": "body 必须是 JSON 对象"}, 400)
            with _LOCK:
                db = load_db()
                db["progress"] = merge_progress(db["progress"], body)
                save_db(db)
            return self._json({"ok": True})
        return self._json({"error": "not found"}, 404)

    def do_POST(self):
        p = urlparse(self.path).path
        if p == "/api/checkin":
            body = self._read_body()
            if not isinstance(body, dict) or not _DATE_RE.match(str(body.get("date", ""))):
                return self._json({"error": "需要合法字段 date（YYYY-M-D）"}, 400)
            with _LOCK:
                db = load_db()
                db["checkins"][body["date"]] = body
                if len(db["checkins"]) > _MAX_CHECKINS:
                    for k in sorted(db["checkins"])[: len(db["checkins"]) - _MAX_CHECKINS]:
                        db["checkins"].pop(k, None)
                save_db(db)
            return self._json({"ok": True})
        return self._json({"error": "not found"}, 404)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8090
    srv = Server(("0.0.0.0", port), Handler)
    print(f"CDA 冲刺提分后端 v2.0 已启动：http://0.0.0.0:{port}/")
    print(f"静态目录：{APP_DIR}")
    print(f"数据文件：{DATA_FILE}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
