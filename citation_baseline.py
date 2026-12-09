"""Read the manuscript's citation keys and BibTeX without changing either file."""

from pathlib import Path
import re


COMMENTS = re.compile(r"(?<!\\)(?:\\\\)*%[^\r\n]*")
VERBATIM = re.compile(r"\\begin\{(verbatim\*?|lstlisting|minted|comment)\}.*?\\end\{\1\}", re.DOTALL)
INLINE_VERB = re.compile(r"\\verb\*?([^\s\w]).*?\1")
CITES = re.compile(
    r"\\(cite(?:p|t|alp|alt|author|year|yearpar|num|text)?|parencite|textcite|nocite)\*?"
    r"\s*(?:\[[^\]]*\]\s*){0,2}\{([^{}]+)\}"
)
INCLUDES = re.compile(r"\\(?:input|include)\s*\{([^{}]+)\}")


def manuscript_keys(root, entry):
    visited = set()
    keys = set()
    unresolved = []
    all_entries = False

    def visit(path):
        nonlocal all_entries
        path = path.resolve()
        if path in visited:
            return
        if not path.is_relative_to(root) or not path.is_file():
            unresolved.append(path.name)
            return
        visited.add(path)
        source = path.read_text(encoding="utf-8-sig")
        source = COMMENTS.sub("", INLINE_VERB.sub("", VERBATIM.sub("", source)))
        source = source.split("\\end{document}", 1)[0]
        for command, references in CITES.findall(source):
            cited = {part.strip() for part in references.split(",") if part.strip()}
            all_entries |= command == "nocite" and "*" in cited
            keys.update(cited - {"*"})
        for target in INCLUDES.findall(source):
            name = Path(target.strip())
            name = name if name.suffix else name.with_suffix(".tex")
            # TeX looks relative to the entry workflow's working directory.
            visit(root / name if (root / name).is_file() else path.parent / name)

    visit(entry)
    return {"keys": sorted(keys), "all": all_entries, "unresolved": sorted(set(unresolved))}


def current_bibliography(bib, entry):
    result = {"filename": bib.name, "label": bib.name, "text": bib.read_text(encoding="utf-8-sig")}
    if entry is not None:
        entry = entry.resolve()
        result.update(manuscript=entry.name, cited=manuscript_keys(entry.parent, entry))
    return result
