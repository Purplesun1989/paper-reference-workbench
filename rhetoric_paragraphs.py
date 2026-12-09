"""Identify complete prose paragraphs and assign manuscript sections."""

import re


HEADING = re.compile(r'^(#{1,6})\s+(.*\S)\s*$')


NUMBERED = re.compile(r'^(\d+(?:\.\d+)*|[A-Z])(?:[.)])?\s+(\S.*)$')


WORD = re.compile(r"[A-Za-z]+(?:[-'’][A-Za-z]+)*|\d+(?:\.\d+)?%?")


def classify(heading, parent):
    h = heading.lower()
    if re.search(r'\b(?:conclusions?|concluding remarks)\b', h):
        return 'Conclusion'
    if re.search(r'\b(?:results?|analysis|ablation|findings|insights|performance|agreement|human evaluation|rankings|comparison on|error types|slot errors|limitations of exact span match)\b', h):
        return 'Results / Analysis'
    if re.search(r'\b(?:discussion|limitations?|ethics|future work)\b', h):
        return 'Discussion / Limitations'
    if h == 'abstract' or h.startswith('introduction'):
        return 'Abstract' if h == 'abstract' else 'Introduction'
    if re.search(r'\b(?:related works?|background|preliminar(?:y|ies)|prior work)\b', h):
        return 'Related Work / Background'
    if re.search(r'\b(?:experimental|experiments?|implementation|baselines|evaluation (?:criteria|metrics|settings?)|benchmark setup|evaluation setup)\b', h):
        return 'Experimental Setup'
    if re.search(r'\b(?:method\w*|framework|approach|benchmark|dataset|data|models?|annotation|generation|construction|metric)\b', h):
        if parent == 'Experimental Setup' and re.search(r'\b(?:dataset|data|models?)\b', h):
            return parent
        return 'Method / Data'
    return parent


def paragraphs(text):
    group = []
    section, top_section, heading = '', '', ''
    excluded = False
    in_markup = False
    for line_no, line in enumerate([*text.splitlines(), ''], start=1):
        line = line.strip()
        if in_markup:
            if re.search(r'</(?:details|table)>', line, re.I) or line.startswith('```'):
                in_markup = False
            continue
        if (re.match(r'<(?:details|table)\b', line, re.I) and not re.search(r'</(?:details|table)>', line, re.I)) or line.startswith('```'):
            in_markup = True
            line = ''
        candidate = HEADING.fullmatch(line)
        if candidate or not line:
            if group and section and not excluded:
                start = group[0][0]
                block = ' '.join(value for _, value in group)
                if (not re.match(r'^(?:!\[|<|\$\$|[-*•]\s|\d+[.)]\s|\||```|(?:Fig(?:ure)?\.?|Table|Algorithm)\s+[\w.]+\s*[:.]|(?:Input|Output|Text|Answer):)', block, re.I)
                        and len(WORD.findall(block)) >= 10
                        and (section == 'Abstract' or re.search(r'[.!?][”\)\]]?$', block))):
                    inline_results = re.match(r'^(?:Results and Discussion\b|The results are presented in (?:Table|Fig))', block, re.I)
                    yield 'Results / Analysis' if inline_results else section, heading, start, group[-1][0], block
            group = []
        if candidate:
            raw = candidate[2].strip('* ')
            numbered = NUMBERED.fullmatch(raw)
            if candidate[1] == '#' and not section:
                continue
            if numbered and re.fullmatch(r'[A-Z]', numbered[1]):
                if section in ('Conclusion', 'Discussion / Limitations'):
                    break
                numbered = None
            title = numbered[2] if numbered else raw
            if re.fullmatch(r'(?:references|bibliography|appendix)(?:\b.*)?', title, re.I):
                break
            heading = title
            if (numbered and '.' not in numbered[1]) or title.lower() in ('abstract', 'limitations', 'acknowledgments', 'acknowledgements'):
                top_section = classify(title, 'Method / Data' if numbered else top_section)
                section = top_section
            else:
                section = classify(title, top_section or section)
            excluded = bool(re.search(r'^(?:acknowledg\w*|input|output|evaluation:|prompt:|example:|ethics statement)', title, re.I))
        elif line:
            group.append((line_no, line))
