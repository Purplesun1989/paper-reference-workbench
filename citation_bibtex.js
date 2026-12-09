// Parse BibTeX locally. TeX markup is data and is never passed to the DOM as HTML.
function splitBibtex(text, separator) {
  const parts = [];
  let start = 0;
  let braces = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\') { i += 1; continue; }
    if (ch === '{') braces += 1;
    else if (ch === '}') braces -= 1;
    else if (ch === '"' && braces === 0 && separator !== ' and ') quoted = !quoted;
    if (braces === 0 && !quoted && text.slice(i, i + separator.length).toLowerCase() === separator) {
      parts.push(text.slice(start, i));
      i += separator.length - 1;
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function bibEntryEnd(text, start, close) {
  let braces = 0;
  let quoted = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\') { i += 1; continue; }
    if (braces === 0 && !quoted && ch === close) return i;
    if (ch === '{') braces += 1;
    else if (ch === '}') braces -= 1;
    else if (ch === '"' && braces === 0) quoted = !quoted;
  }
  return -1;
}

function parseBibtex(text) {
  const entries = [];
  const notices = [];
  const macros = new Map(Object.entries({
    jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June',
    jul: 'July', aug: 'August', sep: 'September', oct: 'October', nov: 'November', dec: 'December',
  }).map(([name, value]) => [name, `{${value}}`]));
  const header = /@([a-z][\w-]*)\s*([({])|%[^\r\n]*/gi;
  for (let match; (match = header.exec(text));) {
    if (!match[1]) continue;
    const type = match[1].toLowerCase();
    const end = bibEntryEnd(text, header.lastIndex, match[2] === '{' ? '}' : ')');
    if (end < 0) throw new Error(`BibTeX 条目缺少右括号（第 ${text.slice(0, match.index).split('\n').length} 行）。`);
    const body = text.slice(header.lastIndex, end);
    header.lastIndex = end + 1;
    if (type === 'comment' || type === 'preamble') continue;
    const parts = splitBibtex(body, ',');
    const key = type === 'string' ? '' : parts.shift().trim();
    if (type !== 'string' && (!key || /[\s={}"()]/u.test(key))) throw new Error(`无效的引用键 ${key || '（空）'}。`);
    const fields = Object.create(null);
    const issues = [];
    for (const part of parts) {
      if (!part.trim()) continue;
      const field = part.match(/^\s*([\w-]+)\s*=\s*([\s\S]+)$/u);
      if (!field) throw new Error(`无法解析 ${key || '@string'} 的字段 ${part.trim().slice(0, 60)}。`);
      const name = field[1].toLowerCase();
      if (type === 'string') macros.set(name, field[2]);
      else if (Object.hasOwn(fields, name)) issues.push(`重复定义字段 ${name}`);
      else fields[name] = field[2];
    }
    if (type !== 'string') entries.push({key, type, fields, raw: text.slice(match.index, end + 1), issues});
  }

  function value(expression, issues, expanding = new Set()) {
    return splitBibtex(expression, '#').map(piece => {
      const token = piece.trim();
      if ((token.startsWith('{') && token.endsWith('}')) || (token.startsWith('"') && token.endsWith('"'))) {
        return token.slice(1, -1);
      }
      if (/^\d+$/.test(token)) return token;
      const name = token.toLowerCase();
      if (macros.has(name) && !expanding.has(name)) return value(macros.get(name), issues, new Set([...expanding, name]));
      issues.push(`未解析的 BibTeX 值 ${token || '（空）'}`);
      return token;
    }).join('').replace(/\s+/gu, ' ').trim();
  }

  const byKey = new Map();
  for (const entry of entries) {
    const {key, fields, issues} = entry;
    for (const name of Object.keys(fields)) fields[name] = value(fields[name], issues);
    if (byKey.has(key)) {
      notices.push(`重复引用键 ${key}`);
      entry.issues.push('重复引用键');
      byKey.get(key).issues.push('重复引用键');
    } else byKey.set(key, entry);
  }
  for (const entry of entries) {
    const {fields} = entry;
    if (!fields.crossref) continue;
    const parent = byKey.get(fields.crossref);
    if (!parent || parent.issues.length) entry.issues.push(`需要核查父条目 ${fields.crossref}`);
    else {
      fields.booktitle ||= parent.fields.booktitle || parent.fields.title || '';
      fields.year ||= parent.fields.year || '';
      fields.date ||= parent.fields.date || '';
    }
  }
  return {entries, notices};
}

function texText(value = '') {
  const latexNames = {latex: 'LaTeX', tex: 'TeX', ae: 'ae', oe: 'oe', ss: 'ss', o: 'o', l: 'l',
    i: 'i', j: 'j', aa: 'a', textemdash: '—', textendash: '–', textquotesingle: "'"};
  return value
    .replace(/\\(?:["'`^~=.]|[uvHckbdr](?=\s|\{))\s*\{?([A-Za-z])\}?/gu, '$1')
    .replace(/\\([a-zA-Z]+)(?![a-zA-Z])(?:\{\})?/gu, (full, name) => latexNames[name.toLowerCase()] ?? '')
    .replace(/\\([%&#_$])/gu, '$1')
    .replace(/[{}$]/g, '').replace(/~/g, ' ').replace(/\s+/gu, ' ').trim();
}

function normalized(value) {
  return texText(value).normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function authorName(value) {
  const pieces = splitBibtex(value.trim(), ',').map(part => part.trim());
  if (pieces.length > 1) {
    return {family: normalized(pieces[0]), given: normalized(pieces.at(-1)), suffix: pieces.length > 2 ? normalized(pieces[1]) : ''};
  }
  if (/^\{[\s\S]+\}$/u.test(value.trim())) return {family: normalized(value), given: '', suffix: ''};
  const words = texText(value).split(' ');
  const suffix = /^(?:Jr\.?|Sr\.?|II|III|IV)$/u.test(words.at(-1)) && words.length > 1 ? normalized(words.pop()) : '';
  let start = words.length - 1;
  while (start > 0 && /^\p{Ll}/u.test(words[start - 1])) start -= 1;
  return {family: normalized(words.slice(start).join(' ')), given: normalized(words.slice(0, start).join(' ')), suffix};
}

function authorCompare(left, right) {
  const names = (authors) => splitBibtex(authors, ' and ').map(authorName);
  const a = names(left);
  const b = names(right);
  const truncated = (authors) => authors.at(-1)?.family === 'others' && !authors.at(-1).given;
  const shortA = truncated(a);
  const shortB = truncated(b);
  if (shortA) a.pop();
  if (shortB) b.pop();
  if (a.length !== b.length && !(a.length < b.length ? shortA : shortB)) return 'different';
  let incomplete = shortA || shortB;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i].family !== b[i].family || (a[i].suffix && b[i].suffix && a[i].suffix !== b[i].suffix)) return 'different';
    if (a[i].suffix !== b[i].suffix) incomplete = true;
    if (a[i].given === b[i].given) continue;
    const aw = a[i].given.split(' ').filter(Boolean);
    const bw = b[i].given.split(' ').filter(Boolean);
    for (let k = 0; k < Math.min(aw.length, bw.length); k += 1) {
      if (aw[k] === bw[k]) continue;
      if (aw[k][0] !== bw[k][0] || (aw[k].length > 1 && bw[k].length > 1)) return 'different';
    }
    incomplete = true;
  }
  return incomplete ? 'incomplete' : 'match';
}

function doiOf(fields) {
  const doi = (fields.doi || fields.url?.match(/https?:\/\/(?:dx\.)?doi\.org\/(\S+)/i)?.[1] || '')
    .replace(/^\s*(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '').trim().toLowerCase();
  try { return decodeURIComponent(doi); } catch { return doi; }
}

function arxivOf(fields) {
  const fromUrl = fields.url?.match(/arxiv\.org\/(?:abs|pdf)\/([^?#\s]+?)(?:\.pdf)?(?:[?#\s]|$)/i)?.[1];
  const eprint = fields.eprint || '';
  const standardId = /^(?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?$/i;
  return (fromUrl || (standardId.test(eprint) ? eprint : '')).toLowerCase();
}

function compareCitations(local, scholar) {
  const a = local.fields;
  const b = scholar.fields;
  const value = (fields, ...keys) => keys.map(key => fields[key]).find(Boolean) || '';
  const year = (fields) => fields.year || fields.date?.match(/^\d{4}/)?.[0] || '';
  const venue = (fields) => value(fields, 'booktitle', 'journaltitle', 'journal', 'venue', 'school', 'institution');
  const plain = (left, right) => normalized(left) && normalized(left) === normalized(right) ? 'match' : 'different';
  const exact = (left, right) => left === right ? 'match' : 'different';
  const formal = /^(article|inproceedings|conference|inbook|incollection)$/u.test(local.type);
  const rows = [];
  function add(label, left, right, compare = plain, required = false) {
    const provided = Boolean(left || right || required);
    rows.push({label, left: left || '', right: right || '', status: left && right ? compare(left, right) : provided ? 'incomplete' : 'empty'});
  }
  add('题名', a.title, b.title, plain, true);
  add('作者与顺序', a.author, b.author, authorCompare, !a.editor && !b.editor);
  if (a.editor || b.editor) add('编者与顺序', a.editor, b.editor, authorCompare);
  add('年份', year(a), year(b), (left, right) => /^\d{4}$/.test(left) && /^\d{4}$/.test(right) ? exact(left, right) : 'incomplete', true);
  const type = (text) => text === 'conference' ? 'inproceedings' : text;
  add('条目类型', local.type, scholar.type, (left, right) => exact(type(left), type(right)));
  add('会议／期刊／机构', venue(a), venue(b), plain, formal);
  add('DOI', doiOf(a), doiOf(b), (left, right) => {
    const valid = /^10\.\d{4,9}\/\S+$/u;
    return valid.test(left) && valid.test(right) ? exact(left, right) : 'incomplete';
  });
  add('arXiv ID', arxivOf(a), arxivOf(b), (left, right) => left === right ? 'match' :
    left.replace(/v\d+$/, '') === right.replace(/v\d+$/, '') && (!/v\d+$/.test(left) || !/v\d+$/.test(right)) ? 'incomplete' : 'different');
  const pages = (text) => text.replace(/[–—-]+/g, '-').replace(/\s/g, '');
  add('页码', a.pages, b.pages, (left, right) => exact(pages(left), pages(right)));
  add('卷', a.volume, b.volume);
  add('期', a.number || a.issue, b.number || b.issue);
  add('出版方', a.publisher, b.publisher);
  const issues = [...local.issues, ...scholar.issues];
  const status = rows.some(row => row.status === 'different') ? 'different' :
    rows.some(row => row.status === 'incomplete') || issues.length ? 'incomplete' : 'match';
  return {status, rows, issues};
}
