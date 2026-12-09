(() => {
  const el = (id) => document.getElementById(id);
  const baseline = JSON.parse(el('citation-baseline').textContent);
  const storageKey = 'reference-workbench:citation-check:v1';
  const statusName = {pending: '待核对', match: '字段一致', different: '有差异', incomplete: '待复核', 'not-found': '未找到'};
  const fieldStatus = {match: '一致', different: '有差异', incomplete: '缺项／需复核', empty: '均未提供'};
  const guidance = {
    match: '已比较的字段在格式归一化后相符。提交前仍需核对正式出版记录及正文中的引用用途。',
    different: '两份记录有差异。先确认是否是同一篇论文与同一发表版本，再用正式出版记录定稿。',
    incomplete: '题录有缺项、缩写或其他待核对内容。可到会议论文集、期刊或 DOI 页面补足。',
    'not-found': '这条已记为未找到。可改用作者、DOI 或出版方的论文集继续查证。',
  };
  let records = new Map();
  try { records = new Map(JSON.parse(localStorage.getItem(storageKey)) ?? []); } catch { /* Start with an empty ledger. */ }
  let library;
  let original;
  let entries = [];
  let active = null;
  let drafts = new Map();

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function identity(entry) { return JSON.stringify([library.label, entry.type, entry.key, entry.fields]); }
  function title(entry) { return texText(entry.fields.title) || '（缺少题名）'; }
  function saved(entry) { return records.get(identity(entry)); }
  function statusOf(entry) { return saved(entry)?.status ?? 'pending'; }

  function tag(status) {
    const element = node('span', statusName[status], 'tag');
    element.dataset.status = status;
    return element;
  }

  function filteredEntries() {
    const query = el('search').value.trim().toLowerCase();
    const filter = el('filter').value;
    return entries.filter(entry => {
      if (query && !`${entry.key} ${title(entry)}`.toLowerCase().includes(query)) return false;
      if (filter === 'cited') return entry.cited;
      if (filter === 'pending') return statusOf(entry) === 'pending';
      if (filter === 'match') return statusOf(entry) === 'match';
      if (filter === 'review') return ['different', 'incomplete', 'not-found'].includes(statusOf(entry));
      return true;
    });
  }

  function updateSummaryStrip(visibleCount) {
    const total = entries.length || 1;
    let match = 0, different = 0, incomplete = 0, notFound = 0, pending = 0, cited = 0, checked = 0, citedChecked = 0;
    for (const entry of entries) {
      const s = statusOf(entry);
      if (entry.cited) {
        cited++;
        if (saved(entry)) citedChecked++;
      }
      if (saved(entry)) checked++;
      if (s === 'match') match++;
      else if (s === 'different') different++;
      else if (s === 'incomplete') incomplete++;
      else if (s === 'not-found') notFound++;
      else pending++;
    }

    el('seg-match').style.width = `${(match / total) * 100}%`;
    el('seg-different').style.width = `${(different / total) * 100}%`;
    el('seg-incomplete').style.width = `${(incomplete / total) * 100}%`;
    el('seg-not-found').style.width = `${(notFound / total) * 100}%`;

    el('cnt-all').textContent = entries.length;
    el('cnt-cited').textContent = cited;
    el('cnt-pending').textContent = pending;
    el('cnt-match').textContent = match;
    el('cnt-review').textContent = different + incomplete + notFound;

    const currentFilter = el('filter').value;
    for (const chip of el('stat-chips').querySelectorAll('.stat-chip')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.filter === currentFilter));
      if (chip.dataset.filter === 'cited') chip.hidden = !library.cited;
    }

    const usedText = library.cited ? ` · 文稿引用 ${citedChecked}/${cited} 条` : '';
    el('coverage').textContent = `已核对 ${checked}/${entries.length} 条${usedText} · 显示 ${visibleCount} 条`;
    el('export-audit').disabled = !checked;
  }

  function renderList() {
    const visible = filteredEntries();
    const list = document.createDocumentFragment();
    for (const entry of visible) {
      const button = node('button', undefined, 'entry-button');
      button.type = 'button';
      button.dataset.key = entry.key;
      if (entry === active) button.setAttribute('aria-current', 'true');
      const metadata = node('span', undefined, 'entry-meta');
      const keyWrap = node('span', undefined, 'entry-key-wrap');
      keyWrap.append(node('span', entry.key, 'entry-key'));
      if (entry.cited) keyWrap.append(node('span', '正文', 'cited-pill'));
      metadata.append(keyWrap, tag(statusOf(entry)));
      button.append(node('strong', title(entry)), metadata);
      button.addEventListener('click', () => openEntry(entry));
      list.append(button);
    }
    el('entries').replaceChildren(list);
    el('list-empty').hidden = Boolean(visible.length);
    updateSummaryStrip(visible.length);
  }

  function usableLink(fields) {
    const doi = doiOf(fields);
    const candidates = [/^10\.\d{4,9}\/\S+$/u.test(doi) ? `https://doi.org/${doi}` : '', fields.url && texText(fields.url)];
    for (const candidate of candidates) {
      try {
        const link = new URL(candidate);
        if (['http:', 'https:'].includes(link.protocol)) return link.href;
      } catch { /* This bibliography field is not a URL. */ }
    }
    return '';
  }

  function nextPending() {
    const index = entries.indexOf(active);
    const sorted = [...entries.slice(index + 1), ...entries.slice(0, index)];
    const restrict = el('filter').value === 'cited';
    return sorted.find(entry => (!restrict || entry.cited) && !saved(entry));
  }

  function renderOutcome() {
    const result = saved(active);
    const status = result?.status ?? 'pending';
    el('entry-status').textContent = statusName[status];
    el('entry-status').dataset.status = status;
    el('outcome').hidden = !result;
    el('clear-entry').hidden = !result;
    el('field-rows').hidden = !result?.rows?.length;
    const next = nextPending();
    el('next-pending').disabled = !next;
    el('outcome-next').hidden = !next;
    const activeIndex = entries.indexOf(active);
    el('prev-entry').disabled = activeIndex <= 0;

    if (!result) return;
    el('outcome-banner').dataset.status = result.status;
    el('outcome-title').textContent = statusName[result.status];
    el('outcome-note').textContent = [guidance[result.status], ...result.issues].filter(Boolean).join(' ');
    el('comparison').replaceChildren(...result.rows.map(row => {
      const tr = node('tr');
      tr.dataset.status = row.status;
      const badgeCell = node('td');
      const badge = node('span', fieldStatus[row.status], 'tag');
      badge.dataset.status = row.status === 'empty' ? 'pending' : row.status;
      badgeCell.append(badge);
      tr.append(node('td', row.label), node('td', row.left || '—'), node('td', row.right || '—'), badgeCell);
      return tr;
    }));
  }

  function openEntry(entry) {
    if (active) drafts.set(identity(active), el('scholar-bib').value);
    active = entry;
    el('detail').hidden = !entry;
    if (entry) {
      const fields = entry.fields;
      el('entry-title').textContent = title(entry);
      el('entry-cited-pill').hidden = !entry.cited;
      el('entry-summary').textContent = [entry.key,
        texText(fields.author || fields.editor), fields.year || fields.date].filter(Boolean).join(' · ');
      el('entry-raw').textContent = entry.raw;
      const search = new URL('https://scholar.google.com/scholar');
      search.searchParams.set('q', `"${texText(fields.title)}"`);
      el('scholar-link').href = search.href;
      el('scholar-link').hidden = !fields.title;
      el('copy-title').disabled = !fields.title;
      el('copy-title').textContent = '复制题名';
      const link = usableLink(fields);
      el('reference-anchor').href = link;
      el('reference-anchor').hidden = !link;
      el('scholar-bib').value = drafts.get(identity(entry)) ?? saved(entry)?.scholar_bibtex ?? '';
      el('feedback').textContent = entry.issues.join(' · ');
      renderOutcome();
    }
    renderList();
  }

  function useBibliography(source) {
    if (!source.text) throw new Error(source.error || '请载入 .bib 文件。');
    const result = parseBibtex(source.text);
    if (!result.entries.length) throw new Error('没有读到 BibTeX 文献条目。');
    library = source;
    const cited = new Set(source.cited?.keys ?? []);
    const actualKeys = new Set(result.entries.map(entry => entry.key));
    const missing = [...cited].filter(key => !actualKeys.has(key));
    original = {notices: result.notices, missing, unresolved: source.cited?.unresolved ?? []};
    entries = result.entries.map(entry => ({...entry, cited: Boolean(source.cited?.all) || cited.has(entry.key)}))
      .sort((a, b) => Number(b.cited) - Number(a.cited));
    active = null;
    drafts = new Map();
    el('bib-source').textContent = source.label;
    el('restore-bib').hidden = source === baseline || !baseline.text;
    el('search').value = '';
    el('search-clear').hidden = true;
    el('filter').value = 'all';
    el('filter').querySelector('option[value=cited]').disabled = !source.cited;
    el('library-notice').textContent = [
      ...result.notices,
      missing.length ? `文稿中找不到 BibTeX 条目的键：${missing.join('、')}` : '',
      original.unresolved.length ? `有未读取的 LaTeX 引入文件：${original.unresolved.join('、')}` : '',
    ].filter(Boolean).join(' · ');
    openEntry(entries.find(entry => !saved(entry)) ?? entries[0]);
  }

  function saveLedger() {
    let notice = '';
    try { localStorage.setItem(storageKey, JSON.stringify([...records])); }
    catch { notice = '当前浏览器无法保存进度，请导出核对记录。'; }
    return notice;
  }

  function record(entry, result) {
    records.set(identity(entry), {...result, recorded_at: new Date().toISOString()});
    el('feedback').textContent = saveLedger();
    renderOutcome();
    renderList();
  }

  function runCheck() {
    if (!active) return;
    const text = el('scholar-bib').value.trim();
    try {
      const candidate = parseBibtex(text);
      if (candidate.entries.length !== 1) throw new Error('请从 Scholar 粘贴一条完整的 BibTeX。');
      const outcome = compareCitations(active, candidate.entries[0]);
      record(active, {...outcome, scholar_bibtex: text, scholar_key: candidate.entries[0].key});
    } catch (error) { el('feedback').textContent = error.message; }
  }

  function goToNextPending() {
    const entry = nextPending();
    if (!entry) return;
    if (!filteredEntries().includes(entry)) {
      el('search').value = '';
      el('search-clear').hidden = true;
      if (el('filter').value === 'review' || el('filter').value === 'match') el('filter').value = 'all';
    }
    openEntry(entry);
    el('entries').querySelector('[aria-current]')?.scrollIntoView({block: 'nearest'});
  }

  el('search').addEventListener('input', () => {
    el('search-clear').hidden = !el('search').value;
    renderList();
    if (active) el('next-pending').disabled = !nextPending();
  });

  el('search-clear').addEventListener('click', () => {
    el('search').value = '';
    el('search-clear').hidden = true;
    renderList();
    if (active) el('next-pending').disabled = !nextPending();
  });

  el('filter').addEventListener('change', () => {
    renderList();
    if (active) el('next-pending').disabled = !nextPending();
  });

  el('stat-chips').addEventListener('click', (event) => {
    const chip = event.target.closest('.stat-chip');
    if (!chip) return;
    const filterValue = chip.dataset.filter;
    if (filterValue === 'cited' && !library?.cited) return;
    el('filter').value = filterValue;
    renderList();
    if (active) el('next-pending').disabled = !nextPending();
  });

  el('load-bib').addEventListener('click', () => el('bib-file').click());
  el('restore-bib').addEventListener('click', () => useBibliography(baseline));
  el('bib-file').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try { useBibliography({filename: file.name, label: file.name, text: await file.text()}); }
    catch (error) { el('library-notice').textContent = error.message; }
    finally { event.target.value = ''; }
  });

  el('copy-title').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(texText(active.fields.title));
      el('copy-title').textContent = '已复制 ✓';
      el('feedback').textContent = '';
      setTimeout(() => { el('copy-title').textContent = '复制题名'; }, 1500);
    } catch {
      el('feedback').textContent = '请选中上方题名后手动复制。';
    }
  });

  el('copy-raw-bib').addEventListener('click', async () => {
    if (!active) return;
    try {
      await navigator.clipboard.writeText(active.raw);
      el('copy-raw-bib').textContent = '已复制 ✓';
      setTimeout(() => { el('copy-raw-bib').textContent = '复制原文 BibTeX'; }, 1500);
    } catch {
      el('feedback').textContent = '剪贴板受限，请手动复制下方代码块。';
    }
  });

  el('scholar-bib').addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      runCheck();
    }
  });

  el('check').addEventListener('click', runCheck);

  el('paste-and-check').addEventListener('click', async () => {
    if (!active) return;
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        el('feedback').textContent = '剪贴板为空，请先复制 Scholar BibTeX。';
        return;
      }
      el('scholar-bib').value = text;
      runCheck();
    } catch {
      el('feedback').textContent = '浏览器未授权读取剪贴板，请直接在框内按 Ctrl+V 粘贴后点击「比对字段」。';
      el('scholar-bib').focus();
    }
  });

  el('not-found').addEventListener('click', () => {
    if (!active) return;
    el('scholar-bib').value = '';
    record(active, {status: 'not-found', rows: [], issues: [], scholar_bibtex: ''});
  });

  el('clear-entry').addEventListener('click', () => {
    if (!active) return;
    records.delete(identity(active));
    drafts.delete(identity(active));
    el('scholar-bib').value = '';
    el('feedback').textContent = saveLedger();
    renderOutcome();
    renderList();
  });

  el('prev-entry').addEventListener('click', () => {
    const idx = entries.indexOf(active);
    if (idx > 0) openEntry(entries[idx - 1]);
  });

  el('next-pending').addEventListener('click', goToNextPending);
  el('outcome-next').addEventListener('click', goToNextPending);

  el('export-audit').addEventListener('click', () => {
    const output = {schema: 'bibtex-manual-check.v1', bibliography: library.label,
      manuscript: library.manuscript ?? null, exported_at: new Date().toISOString(), local_issues: original,
      entries: entries.map(entry => ({key: entry.key, title: title(entry), cited: entry.cited,
        local_bibtex: entry.raw, local_issues: entry.issues, check: saved(entry) ?? null}))};
    const objectUrl = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2)], {type: 'application/json'}));
    const link = node('a');
    link.href = objectUrl;
    link.download = `${library.filename.replace(/\.bib$/i, '')}-citation-check.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  });

  try { useBibliography(baseline); }
  catch (error) { el('library-notice').textContent = error.message; }
})();
