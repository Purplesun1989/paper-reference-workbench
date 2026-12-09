"""Extend the audited rhetoric corpus with verified complete MinerU documents."""

from copy import deepcopy
import hashlib
import json
from pathlib import Path

from rhetoric_paragraphs import WORD, paragraphs


def digest(content):
    return hashlib.sha256(content).hexdigest()


def index_finished_documents(baseline, records, source_root):
    if not records:
        return baseline, 0
    corpus = deepcopy(baseline)
    papers = corpus["papers"]
    references = corpus["references"]
    paper_ids = {paper["pdf_sha256"]: ident for ident, paper in papers.items() if paper.get("pdf_sha256")}
    seen = {(ref["paper_id"], ref["quote_sha256"]) for ref in references}
    complete = 0
    for record in records:
        if record["status"] != "ok" or record["actual_pages"] != list(range(1, record["pages"] + 1)):
            continue
        path = (source_root / record["markdown"]).resolve()
        if not path.is_file():
            continue
        markdown = path.read_bytes()
        sha = digest(markdown)
        if sha != record["markdown_sha256"]:
            continue
        complete += 1
        source = path.relative_to(source_root).as_posix() if path.is_relative_to(source_root) else path.as_posix()
        pdf = Path(record["paper"])
        paper_id = paper_ids.get(record["sha256"], "a-" + record["sha256"][:20])
        paper = papers.setdefault(paper_id, {
            "title": pdf.stem, "pdf": pdf.as_posix(), "pdf_sha256": record["sha256"],
            "markdown": source, "markdown_sha256": sha,
        })
        text = markdown.decode("utf-8-sig")
        lines = text.splitlines()
        for section, heading, start, end, block in paragraphs(text):
            quote = "\n".join(lines[start - 1:end])
            quote_sha = digest(quote.encode("utf-8"))
            key = (paper_id, quote_sha)
            if key in seen:
                continue
            seen.add(key)
            reference = {
                "id": f"{paper_id}:L{start}-{end}:{quote_sha[:12]}", "paper_id": paper_id,
                "section": section, "heading": heading, "lines": [start, end],
                "words": len(WORD.findall(block)), "quote": quote, "quote_sha256": quote_sha,
            }
            if source != paper["markdown"]:
                reference.update(source_markdown=source, source_markdown_sha256=sha)
            references.append(reference)

    if complete:
        corpus.pop("corpus_version", None)
        payload = json.dumps(corpus, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        corpus["corpus_version"] = digest(payload.encode("utf-8"))
    return corpus, complete
