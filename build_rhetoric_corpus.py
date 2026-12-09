"""Build a local rhetoric index from UTF-8 Markdown papers."""

import argparse
import json
from pathlib import Path
import re

from rhetoric_corpus import digest
from rhetoric_paragraphs import WORD, paragraphs


def build_corpus(source):
    papers = {}
    references = []
    for markdown in sorted(source.rglob("*.md")):
        path = markdown.relative_to(source).as_posix()
        content = markdown.read_bytes()
        text = content.decode("utf-8-sig")
        lines = text.splitlines()
        paper_id = "md-" + digest(path.encode("utf-8"))[:20]
        title = re.search(r"^#\s+(.+)$", text, re.MULTILINE)
        for section, heading, start, end, block in paragraphs(text):
            quote = "\n".join(lines[start - 1:end])
            quote_sha = digest(quote.encode("utf-8"))
            references.append({
                "id": f"{paper_id}:L{start}-{end}:{quote_sha[:12]}",
                "paper_id": paper_id,
                "section": section,
                "heading": heading,
                "lines": [start, end],
                "words": len(WORD.findall(block)),
                "quote": quote,
                "quote_sha256": quote_sha,
            })
            if paper_id not in papers:
                papers[paper_id] = {
                    "title": title[1].strip() if title else markdown.stem,
                    "markdown": path,
                    "markdown_sha256": digest(content),
                }
    if not references:
        raise ValueError(f"No indexed paragraphs in {source}. Check Markdown headings and paragraph breaks.")
    corpus = {"papers": papers, "references": references}
    payload = json.dumps(corpus, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    corpus["corpus_version"] = digest(payload.encode("utf-8"))
    return corpus


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="folder containing one Markdown file per paper")
    parser.add_argument("output", type=Path, help="path for the resulting JSON index")
    args = parser.parse_args()
    try:
        if not args.source.is_dir() or args.output.suffix.lower() != ".json":
            raise ValueError("Expected an existing Markdown folder and a .json output path")
        corpus = build_corpus(args.source)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(corpus, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print(f"Indexed {len(corpus['papers'])} documents and {len(corpus['references'])} paragraphs.")


if __name__ == "__main__":
    main()
