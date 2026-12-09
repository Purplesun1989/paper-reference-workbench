if (parent !== window && parent.referenceWorkbench) {
  const bridge = parent.referenceWorkbench;
  const candidateList = document.getElementById('candidate-list');
  const corpusStatus = document.createElement('div');
  corpusStatus.className = 'corpus-status';
  const corpusLabel = document.createElement('span');
  corpusLabel.textContent = `${Object.keys(corpus.papers).length} 篇论文 · ${corpus.references.length} 段`;
  const fullTextProgress = document.createElement('span');
  fullTextProgress.hidden = true;
  const reloadCorpus = document.createElement('button');
  reloadCorpus.className = 'text-button';
  reloadCorpus.type = 'button';
  reloadCorpus.hidden = true;
  reloadCorpus.addEventListener('click', () => location.reload());
  corpusStatus.append(corpusLabel, fullTextProgress, reloadCorpus);
  document.querySelector('.intro > div').append(corpusStatus);

  const resultsTitle = document.querySelector('.results-title');
  if (resultsTitle && !resultsTitle.querySelector('.auto-sync-pill')) {
    const syncPill = document.createElement('span');
    syncPill.className = 'auto-sync-pill';
    syncPill.textContent = '勾选自动同步至工作台';
    resultsTitle.append(syncPill);
  }

  for (const fieldId of ['target', 'task-note']) {
    const field = document.getElementById(fieldId);
    field?.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        document.getElementById('search-form')?.requestSubmit();
      }
    });
  }

  function syncCorpusBanner() {
    const latest = bridge.corpusInfo();
    if (!latest) return;
    if (latest.target_papers) {
      fullTextProgress.hidden = false;
      fullTextProgress.textContent = `MinerU 全文 ${latest.complete_papers}/${latest.target_papers} 篇`;
    }
    reloadCorpus.hidden = latest.version === corpus.corpus_version;
    reloadCorpus.textContent = `发现新语料 · 更新至 ${latest.papers} 篇 / ${latest.references} 段`;
  }

  function enhanceCard(card, ref) {
    const why = card.querySelector('.why');
    if (why && !why.dataset.tokenized) {
      const parts = why.textContent.split(' · ').map(s => s.trim()).filter(Boolean);
      if (parts.length) {
        why.replaceChildren(...parts.map(part => {
          const chip = document.createElement('span');
          chip.className = 'why-chip';
          chip.textContent = part;
          return chip;
        }));
      }
      why.dataset.tokenized = '1';
    }

    const source = card.querySelector('.source');
    if (source && !card.querySelector('.card-footer-bar')) {
      const bar = document.createElement('div');
      bar.className = 'card-footer-bar';
      source.before(bar);
      bar.append(source);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-quote-btn';
      copyBtn.textContent = '复制原文';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(ref.quote);
          copyBtn.textContent = '已复制 ✓';
          bridge.notify?.('已复制英文原文');
          setTimeout(() => { copyBtn.textContent = '复制原文'; }, 1500);
        } catch {
          bridge.notify?.('剪贴板受限，请直接选中段落复制', 'warm');
        }
      });
      bar.append(copyBtn);
    }

    const noteBox = card.querySelector('.selection-note');
    if (noteBox && !noteBox.querySelector('.note-label-row')) {
      const label = noteBox.querySelector('label');
      if (label) {
        const row = document.createElement('div');
        row.className = 'note-label-row';
        const badge = document.createElement('span');
        badge.className = 'note-sync-badge';
        badge.textContent = '自动同步';
        label.before(row);
        row.append(label, badge);
      }
    }
  }

  function syncRhetoricPicks() {
    const shared = bridge.selections('rhetoric');
    for (const card of candidateList.querySelectorAll('[data-ref-id]')) {
      const id = card.dataset.refId;
      const ref = refs.get(id);
      if (!ref) continue;
      if (ref.source_markdown) {
        card.querySelector('.source code').textContent = `${ref.source_markdown} · 第 ${ref.lines.join('–')} 行`;
      }
      enhanceCard(card, ref);
      const checkbox = card.querySelector('input[type=checkbox]');
      const note = card.querySelector('input[type=text]');
      const selected = shared.has(id);
      checkbox.checked = selected;
      card.dataset.selected = String(selected);
      card.querySelector('.selection-note').hidden = !selected;
      if (selected) picks.set(id, shared.get(id));
      else picks.delete(id);
      if (document.activeElement !== note) note.value = shared.get(id) ?? '';
    }
    syncControls();
  }

  const noteTimers = new WeakMap();

  candidateList.addEventListener('input', (event) => {
    const input = event.target;
    if (!input.matches('input[type=text]')) return;
    const card = input.closest('[data-ref-id]');
    if (!card) return;
    const checkbox = card.querySelector('input[type=checkbox]');
    if (!checkbox?.checked) return;
    const badge = card.querySelector('.note-sync-badge');
    if (badge) badge.textContent = '待保存…';
    clearTimeout(noteTimers.get(input));
    noteTimers.set(input, setTimeout(async () => {
      const ok = await bridge.select('rhetoric', card.dataset.refId, true, input.value);
      if (badge) badge.textContent = ok ? '已同步 ✓' : '同步失败';
    }, 450));
  });

  candidateList.addEventListener('change', async (event) => {
    const input = event.target;
    const card = input.closest('[data-ref-id]');
    if (!card || !input.matches('input')) return;
    const checkbox = card.querySelector('input[type=checkbox]');
    const noteInput = card.querySelector('input[type=text]');
    if (input.type === 'text') {
      if (!checkbox.checked) return;
      clearTimeout(noteTimers.get(input));
    }
    const ok = await bridge.select('rhetoric', card.dataset.refId, checkbox.checked, noteInput.value);
    if (input.type === 'checkbox' && ok) {
      bridge.notify?.(checkbox.checked ? '已勾选修辞范例' : '已取消勾选修辞范例');
    } else if (input.type === 'text' && ok) {
      const badge = card.querySelector('.note-sync-badge');
      if (badge) badge.textContent = '已同步 ✓';
    }
    syncRhetoricPicks();
  });

  const importLegacyReference = importData;
  importData = (data) => {
    if (['rhetoric-selection.v1', 'rhetoric-candidates.v1'].includes(data?.schema) &&
        Array.isArray(data.candidates) && data.candidates.every(item => refs.has(item?.id))) {
      data = {...data, corpus_version: corpus.corpus_version};
    }
    importLegacyReference(data);
    if (data.schema === 'rhetoric-selection.v1') {
      for (const item of data.selected) bridge.select('rhetoric', item.id, true, item.note);
    }
  };

  new MutationObserver(syncRhetoricPicks).observe(candidateList, {childList: true});
  parent.addEventListener('reference-selection', syncRhetoricPicks);
  parent.addEventListener('reference-corpus', syncCorpusBanner);

  const draftCacheKey = 'reference-workbench:current-rhetoric-draft';
  const persistLegacy = persist;
  persist = () => {
    persistLegacy();
    try {
      const task = formTask();
      sessionStorage.setItem(draftCacheKey, JSON.stringify({version: corpus.corpus_version, task,
        draft: el('draft').value, draftTarget, searched: Boolean(run && sameSearch(run.task, task))}));
    } catch { /* The existing JSON export remains available. */ }
  };
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftCacheKey));
    if (saved && saved.version !== corpus.corpus_version) {
      fillForm(saved.task);
      el('draft').value = saved.draft;
      draftTarget = saved.draftTarget;
      if (saved.searched) runSearch();
      else syncControls();
      persist();
    }
  } catch { /* Ignore old session data with an incompatible format. */ }
  syncRhetoricPicks();
  syncCorpusBanner();
}
