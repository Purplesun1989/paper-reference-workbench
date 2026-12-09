"""Serve the local reference workbench and exchange selections with agents."""

import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from threading import Lock
from urllib.error import URLError
from urllib.request import urlopen
from uuid import uuid4
import webbrowser


from build_figure_gallery import gallery_data, load_figures, render_gallery
from citation_baseline import current_bibliography
from rhetoric_corpus import index_finished_documents


HERE = Path(__file__).resolve().parent
EXAMPLES = HERE / "examples"
RHETORIC_PAGE = HERE / "rhetoric_workbench.html"
DEFAULT_STATE = HERE / "state"
HOST = "127.0.0.1"
PORT = 8765
SCHEMA = "reference-workbench.v1"


def read_json(path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        if default is None:
            raise
        return default


def save_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode="w", dir=path.parent, encoding="utf-8", delete=False) as stream:
        temporary = Path(stream.name)
        try:
            json.dump(value, stream, indent=2, ensure_ascii=False)
            stream.write("\n")
        except BaseException:
            stream.close()
            temporary.unlink(missing_ok=True)
            raise
    try:
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def text_field(value, limit):
    if not isinstance(value, str) or len(value) > limit:
        raise ValueError(f"Expected text of up to {limit} characters")
    return value.strip()


class Catalog:
    def __init__(self, state_dir, figure_index, rhetoric_corpus, source_root):
        figures = load_figures(figure_index)
        self.gallery = gallery_data(figures)
        self.images = dict(zip((row["image"] for row in self.gallery["figures"]),
                               (Path(ref.image) for ref in figures), strict=True))
        self.rhetoric_template = RHETORIC_PAGE.read_text(encoding="utf-8")
        self.baseline = read_json(rhetoric_corpus)
        self.source_root = source_root.resolve()
        self.corpus_dir = state_dir / "mineru-corpus"
        self.receipts = None
        self.figure_references = {
            ("figure", row["id"]): {"title": row["title"], "source": row["source"], "image": row["image"]}
            for row in self.gallery["figures"]
        }
        self.refresh_rhetoric()

    def refresh_rhetoric(self):
        receipts = tuple(sorted(self.corpus_dir.glob("*/record.json")))
        if receipts == self.receipts:
            return
        self.corpus_records = [read_json(receipt) for receipt in receipts]
        corpus, complete = index_finished_documents(self.baseline, self.corpus_records, self.source_root)
        self.rhetoric = corpus
        self.complete_papers = complete
        self.references = dict(self.figure_references)
        for ref in corpus["references"]:
            paper = corpus["papers"][ref["paper_id"]]
            self.references["rhetoric", ref["id"]] = {
                "title": paper["title"], "source": ref.get("source_markdown", paper["markdown"]), "lines": ref["lines"],
                "section": ref["section"], "quote": ref["quote"], "quote_sha256": ref["quote_sha256"],
            }
        self.receipts = receipts

    def rhetoric_page(self):
        payload = json.dumps(self.rhetoric, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
        return self.rhetoric_template.replace("__RHETORIC_CORPUS__", payload, 1)

    def key(self, item, *, require_available=True):
        if not isinstance(item, dict):
            raise ValueError("Each reference needs a kind and id")
        key = (text_field(item.get("kind"), 16), text_field(item.get("id"), 512))
        if require_available and key not in self.references:
            raise ValueError(f"Unknown reference: {key[0]} {key[1]}")
        return key

    def describe(self, item, *, local=False):
        details = self.references.get((item["kind"], item["id"]))
        if details is None:
            return {**item, "available": False}
        result = {**item, **details, "available": True}
        if local and item["kind"] == "figure":
            result["image"] = str(self.images[details["image"]])
        return result


class State:
    def __init__(self, directory, catalog):
        self.directory = directory
        self.catalog = catalog
        self.lock = Lock()

    def selection(self):
        return read_json(self.directory / "selection.json", {"items": []})["items"]

    def latest_proposal(self):
        candidates = sorted((self.directory / "proposals").glob("*.json"))
        return read_json(candidates[-1]) if candidates else None

    def mineru_progress(self, inventory):
        if not inventory:
            return None
        root = self.catalog.corpus_dir
        records = self.catalog.corpus_records
        processed = {record["sha256"] for record in records}
        counts = Counter(record["status"] for record in records)
        pending = next((item for item in inventory["entries"] if item["sha256"] not in processed), None)
        finished = read_json(root / "summary.json", {})
        log = root / pending["sha256"] / "worker.log" if pending else None
        last_batch_update = (root / "batch.log").stat().st_mtime if (root / "batch.log").is_file() else 0
        last_worker_update = log.stat().st_mtime if log and log.is_file() else 0
        last_activity = max(last_batch_update, last_worker_update)
        now = datetime.now(timezone.utc)
        phase = "finished" if finished else "running" if now.timestamp() - last_activity < 900 else "waiting"

        attempts = [record for record in records if record["operation"] == "mineru"]
        latest = sorted(attempts, key=lambda record: record.get("saved_at", ""))[-8:]
        pages_recent = sum(len(record["actual_pages"]) for record in latest)
        seconds_recent = sum(record.get("metrics", {}).get("seconds", 0) for record in latest)
        remaining = max(0, inventory["pages_to_read"] - sum(record["pages"] for record in attempts))
        rate = pages_recent * 60 / seconds_recent if seconds_recent else 0
        eta = None
        if phase == "running" and rate and remaining and len(latest) >= 3:
            completed_at = latest[-1].get("saved_at")
            anchor = datetime.fromisoformat(completed_at) if completed_at else now
            estimate = anchor + timedelta(minutes=remaining / rate)
            if estimate > now:
                eta = estimate.isoformat(timespec="seconds")
        return {
            "phase": phase, "total": inventory["distinct_pdfs"], "processed": len(records),
            "complete": counts["ok"], "partial": counts["partial"],
            "other": len(records) - counts["ok"] - counts["partial"], "remaining_pages": remaining,
            "current": Path(pending["paper"]).stem if pending else None,
            "current_started": bool(last_worker_update), "pages_per_minute": round(rate, 1) if rate else None,
            "updated_at": datetime.fromtimestamp(last_activity, timezone.utc).isoformat(timespec="seconds") if last_activity else None,
            "finished_at": finished.get("finished_at"), "eta": eta,
        }

    def snapshot(self, *, local=False):
        self.catalog.refresh_rhetoric()
        describe = lambda item: self.catalog.describe(item, local=local)
        proposal = self.latest_proposal()
        if proposal:
            proposal["items"] = [describe(item) for item in proposal["items"]]
            proposal["review"] = read_json(self.directory / "reviews" / f"{proposal['id']}.json", {}) or None
        corpus = self.catalog.rhetoric
        inventory = read_json(self.catalog.corpus_dir / "inventory.json", {})
        return {"schema": SCHEMA, "selection": [describe(item) for item in self.selection()], "proposal": proposal,
                "mineru": self.mineru_progress(inventory),
                "corpus": {"version": corpus["corpus_version"], "papers": len(corpus["papers"]),
                           "references": len(corpus["references"]), "complete_papers": self.catalog.complete_papers,
                           "target_papers": inventory.get("distinct_pdfs")}}

    def select(self, item):
        selected = item.get("selected") if isinstance(item, dict) else None
        if not isinstance(selected, bool):
            raise ValueError("selected must be true or false")
        kind, ident = self.catalog.key(item, require_available=selected)
        note = text_field(item.get("note", ""), 500)
        items = {(ref["kind"], ref["id"]): ref for ref in self.selection()}
        if selected:
            items[kind, ident] = {"kind": kind, "id": ident, "note": note}
        else:
            items.pop((kind, ident), None)
        self.save_selection(list(items.values()))

    def save_selection(self, items):
        save_json(self.directory / "selection.json", {"updated_at": timestamp(), "items": items})

    def clear_selection(self, _):
        self.save_selection([])

    def propose(self, value):
        if not isinstance(value, dict):
            raise ValueError("Expected an object with title and items")
        title = text_field(value.get("title"), 240)
        items = value.get("items")
        if not title or not isinstance(items, list) or not items:
            raise ValueError("A proposal needs a title and at least one item")
        items_by_key = {}
        for item in items:
            kind, ident = self.catalog.key(item)
            if (kind, ident) in items_by_key:
                raise ValueError(f"Duplicate reference: {ident}")
            items_by_key[kind, ident] = {
                "kind": kind, "id": ident, "reason": text_field(item.get("reason", ""), 500),
            }
        created_at = timestamp()
        ident = f"{created_at.replace(':', '').replace('+', '-')}--{uuid4().hex[:10]}"
        packet = {"id": ident, "title": title, "created_at": created_at, "items": list(items_by_key.values())}
        save_json(self.directory / "proposals" / f"{ident}.json", packet)
        return packet

    def review(self, value):
        proposal = self.latest_proposal()
        if not isinstance(value, dict) or not proposal or value.get("id") != proposal["id"]:
            raise ValueError("The proposal changed; reopen it before submitting a review")
        items = value.get("accepted")
        if not isinstance(items, list):
            raise ValueError("accepted must list the chosen references")
        accepted = {self.catalog.key(item) for item in items}
        proposed = {(item["kind"], item["id"]) for item in proposal["items"]}
        if not accepted <= proposed or len(accepted) != len(items):
            raise ValueError("Only unique references from this proposal can be accepted")
        results = [
            {"kind": item["kind"], "id": item["id"],
             "accepted": (item["kind"], item["id"]) in accepted}
            for item in proposal["items"]
        ]
        save_json(self.directory / "reviews" / f"{proposal['id']}.json",
                  {"reviewed_at": timestamp(), "items": results})


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_body(self, data, content_type, status=HTTPStatus.OK):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.end_headers()
        self.wfile.write(data)

    def send_json(self, value, status=HTTPStatus.OK):
        self.send_body(json.dumps(value, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8", status)

    def do_GET(self):
        if self.headers.get("Host") != self.server.authority:
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        if self.path == "/api/state":
            with self.server.state.lock:
                state = self.server.state.snapshot()
            self.send_json(state)
            return
        if self.path == "/rhetoric":
            with self.server.state.lock:
                catalog = self.server.state.catalog
                catalog.refresh_rhetoric()
                page = themed_page(catalog.rhetoric_page(), "rhetoric", self.server.theme, script=self.server.rhetoric_bridge)
            self.send_body(page.encode("utf-8"), "text/html; charset=utf-8")
            return
        if self.path == "/citations":
            try:
                bibliography = current_bibliography(self.server.bib, self.server.manuscript)
            except (OSError, UnicodeError):
                bibliography = {"error": "无法读取项目引用库，请载入 .bib 文件。"}
            payload = json.dumps(bibliography, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
            page = self.server.citation_template.replace("__CITATION_BASELINE__", payload, 1)
            self.send_body(page.encode("utf-8"), "text/html; charset=utf-8")
            return
        if self.path in self.server.pages:
            self.send_body(self.server.pages[self.path], "text/html; charset=utf-8")
            return
        image = self.server.state.catalog.images.get(self.path)
        if image and image.is_file():
            self.send_body(image.read_bytes(), mimetypes.guess_type(image)[0] or "application/octet-stream")
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_POST(self):
        if (self.headers.get("Host") != self.server.authority
                or self.headers.get("Origin") != self.server.origin):
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        state = self.server.state
        update = {"/api/select": state.select, "/api/selection/clear": state.clear_selection,
                  "/api/review": state.review}.get(self.path)
        if update is None:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 1024 * 1024 or self.headers.get_content_type() != "application/json":
                raise ValueError("Expected a JSON request of up to 1 MiB")
            body = json.loads(self.rfile.read(size))
            with state.lock:
                update(body)
                snapshot = state.snapshot()
        except ValueError as error:
            self.send_json({"error": str(error)}, HTTPStatus.BAD_REQUEST)
        except OSError:
            self.send_json({"error": "Could not save to the shared workspace"}, HTTPStatus.INTERNAL_SERVER_ERROR)
        else:
            self.send_json(snapshot)


def themed_page(page, surface, theme, *, script=""):
    page = page.replace("</head>", f"<style>{theme}</style></head>", 1)
    page = page.replace("<body>", f'<body class="workbench-{surface}">', 1)
    return page.replace("</body>", f"<script>{script}</script></body>", 1) if script else page


def serve(state, port, open_browser, bib, manuscript):
    try:
        server = ThreadingHTTPServer((HOST, port), Handler)
    except OSError:
        origin = f"http://{HOST}:{port}"
        try:
            with urlopen(origin + "/api/state", timeout=2) as existing:
                ready = json.load(existing).get("schema") == SCHEMA
        except (OSError, URLError, ValueError):
            ready = False
        if not ready or not open_browser:
            raise
        webbrowser.open(origin)
        return

    with server:
        server.authority = f"{HOST}:{server.server_port}"
        server.origin = "http://" + server.authority
        server.state = state
        server.bib = bib
        server.manuscript = manuscript
        catalog = state.catalog
        theme = (HERE / "workbench.css").read_text(encoding="utf-8")
        server.theme = theme
        server.rhetoric_bridge = (HERE / "rhetoric_bridge.js").read_text(encoding="utf-8")
        citation_script = "\n".join((HERE / name).read_text(encoding="utf-8")
                                    for name in ("citation_bibtex.js", "citation_check.js"))
        citation_html = (HERE / "citation_check.html").read_text(encoding="utf-8")
        server.citation_template = themed_page(citation_html, "citations", theme, script=citation_script)
        server.pages = {
            "/": themed_page((HERE / "workbench.html").read_text(encoding="utf-8"), "home", theme).encode("utf-8"),
            "/figures": themed_page(render_gallery(catalog.gallery), "figures", theme).encode("utf-8"),
        }
        print(f"Reference workbench: {server.origin}", flush=True)
        if open_browser:
            webbrowser.open(server.origin)
        server.serve_forever()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state-dir", type=Path, default=DEFAULT_STATE)
    parser.add_argument("--figures", type=Path, default=EXAMPLES / "figures.json",
                        help="use a local figure index JSON")
    parser.add_argument("--rhetoric-corpus", type=Path, default=EXAMPLES / "rhetoric.json",
                        help="use a corpus built from your own Markdown files")
    parser.add_argument("--source-root", type=Path, default=HERE,
                        help="resolve relative Markdown paths in optional MinerU records")
    subcommands = parser.add_subparsers(dest="command", required=True)
    start = subcommands.add_parser("serve", help="start the local page")
    start.add_argument("--port", type=int, default=PORT)
    start.add_argument("--open", action="store_true")
    start.add_argument("--bib", type=Path, default=EXAMPLES / "references.bib")
    start.add_argument("--manuscript", type=Path, help="TeX entry point for citation-use filters")
    subcommands.add_parser("status", help="read the user's selections and latest proposal review")
    subcommands.add_parser("rhetoric-index", help="get the current expanded rhetoric index")
    subcommands.add_parser("figure-index", help="get available figure IDs and titles")
    propose = subcommands.add_parser("propose", help="publish a proposal from a JSON file")
    propose.add_argument("file", type=Path)
    args = parser.parse_args()
    if sys.stdout is not None:
        sys.stdout.reconfigure(encoding="utf-8")
    try:
        state = State(args.state_dir, Catalog(args.state_dir, args.figures, args.rhetoric_corpus, args.source_root))
        if args.command == "serve":
            serve(state, args.port, args.open, args.bib, args.manuscript)
        else:
            if args.command == "propose":
                result = state.propose(read_json(args.file))
            elif args.command == "rhetoric-index":
                result = state.catalog.rhetoric
            elif args.command == "figure-index":
                result = state.catalog.gallery["figures"]
            else:
                result = state.snapshot(local=True)
            print(json.dumps(result, ensure_ascii=False, indent=2))
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
