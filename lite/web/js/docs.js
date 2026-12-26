/* EVD Workbench Lite — project files, document viewer and JP→VI translation workspace */
(function () {
  const EVD = window.EVD;
  const $ = EVD.$;
  const esc = EVD.esc;

  EVD.cache = EVD.cache || {};
  EVD.cache.workbooks = EVD.cache.workbooks || {};
  EVD.cache.docx = EVD.cache.docx || {};
  EVD.cache.pdfUrls = EVD.cache.pdfUrls || {};

  function pathCategory(path) {
    const segs = String(path).split('/').map((s) => s.toLowerCase());
    if (segs.some((s) => /単体|unit|(^|[_\-\s])ut([_\-\s]|$)/.test(s))) return 'ut';
    if (segs.some((s) => /結合|integration|(^|[_\-\s])it([_\-\s]|$)/.test(s))) return 'it';
    if (segs.some((s) => /要件|requirement|仕様|spec|(^|[_\-\s])req([_\-\s.]|$)/.test(s))) return 'req';
    return '';
  }
  EVD.pathCategory = pathCategory;

  function fileIcon(ext) {
    if (ext === 'xlsx' || ext === 'xls') return '📗';
    if (ext === 'csv' || ext === 'tsv') return '📊';
    if (ext === 'docx') return '📘';
    if (ext === 'pdf') return '📕';
    if (['txt', 'md', 'markdown', 'log', 'json', 'xml', 'yml', 'yaml'].includes(ext)) return '📄';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) return '🖼';
    return '📎';
  }
  EVD.fileIcon = fileIcon;

  function catLabel(c) {
    if (c === 'ut') return '<span class="fcat ut">UT</span>';
    if (c === 'it') return '<span class="fcat it">IT</span>';
    if (c === 'req') return '<span class="fcat req">要件</span>';
    return '';
  }
  EVD.catLabel = catLabel;

  EVD.addImportedFiles = function (items) {
    if (!items || !items.length) return;
    for (const it of items) {
      if (!it || !it.file) continue;
      const rawPath = (it.path || it.file.webkitRelativePath || it.file.name || 'file').replace(/^\/+/, '');
      const ext = EVD.extOf(rawPath || it.file.name);
      const rec = {
        path: rawPath,
        name: rawPath.split('/').pop(),
        file: it.file,
        ext,
        size: it.file.size || 0,
        category: pathCategory(rawPath),
      };
      const idx = EVD.state.files.findIndex((f) => f.path === rawPath);
      if (idx >= 0) EVD.state.files[idx] = rec;
      else EVD.state.files.push(rec);
      // xóa cache cũ nếu có
      delete EVD.cache.workbooks[rawPath];
      delete EVD.cache.docx[rawPath];
    }
    EVD.state.files.sort((a, b) => a.path.localeCompare(b.path, 'ja'));
    EVD.renderFileTree();
    EVD.refreshCaseDataUI();
  };

  EVD.renderFileTree = function () {
    const tree = $('#fileTree');
    const stats = $('#fileStats');
    if (!tree) return;
    const files = EVD.state.files;
    if (!files.length) {
      tree.innerHTML = '<div class="empty-folder">Chưa có file. Chọn thư mục hoặc kéo-thả vào đây.</div>';
      if (stats) stats.textContent = 'Chưa có file nào';
      return;
    }
    const root = { name: '', dirs: new Map(), files: [] };
    for (const f of files) {
      const segs = f.path.split('/').filter(Boolean);
      let node = root;
      for (let i = 0; i < segs.length - 1; i++) {
        if (!node.dirs.has(segs[i])) node.dirs.set(segs[i], { name: segs[i], dirs: new Map(), files: [] });
        node = node.dirs.get(segs[i]);
      }
      node.files.push(f);
    }
    const collapsed = EVD.ui.collapsedFolders;
    function renderNode(node, depth, parentPath) {
      const frag = document.createDocumentFragment();
      for (const [dirName, child] of Array.from(node.dirs.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ja'))) {
        const full = parentPath ? parentPath + '/' + dirName : dirName;
        const isCollapsed = collapsed.has(full);
        const row = EVD.el('div', { class: 'folder-row' + (isCollapsed ? ' collapsed' : '') }, EVD.el('span', { class: 'folder-caret', text: '▾' }), '📁 ', EVD.el('span', { text: dirName }));
        const children = EVD.el('div', { class: 'folder-children' + (isCollapsed ? ' collapsed' : '') });
        children.appendChild(renderNode(child, depth + 1, full));
        row.addEventListener('click', () => {
          if (collapsed.has(full)) collapsed.delete(full);
          else collapsed.add(full);
          EVD.renderFileTree();
        });
        frag.appendChild(row);
        frag.appendChild(children);
      }
      for (const f of node.files) {
        const row = EVD.el(
          'div',
          { class: 'file-row' + (EVD.state.active.docPath === f.path ? ' active' : ''), title: f.path },
          EVD.el('span', { class: 'ficon', text: fileIcon(f.ext) }),
          EVD.el('span', { class: 'fname', text: f.name }),
          EVD.el('span', { class: 'fcat ' + (f.category || ''), text: f.category === 'ut' ? 'UT' : f.category === 'it' ? 'IT' : f.category === 'req' ? '要件' : '' }),
        );
        if (!f.category) row.removeChild(row.lastChild);
        row.addEventListener('click', () => EVD.openFile(f.path));
        frag.appendChild(row);
      }
      return frag;
    }
    tree.innerHTML = '';
    tree.appendChild(renderNode(root, 0, ''));
    const counts = { req: 0, ut: 0, it: 0, other: 0 };
    for (const f of files) counts[f.category || 'other']++;
    if (stats) stats.textContent = `${files.length} file · 要件 ${counts.req} · UT ${counts.ut} · IT ${counts.it} · khác ${counts.other}`;
  };

  // ---------- pick folders / files / drag-drop ----------
  async function walkDirectoryHandle(dirHandle, prefix) {
    const out = [];
    const base = prefix ? prefix + '/' + dirHandle.name : dirHandle.name;
    for await (const [name, handle] of dirHandle.entries()) {
      if (handle.kind === 'file') {
        try {
          const file = await handle.getFile();
          out.push({ file, path: base + '/' + name });
        } catch (e) {
          console.warn('skip file', name, e);
        }
      } else if (handle.kind === 'directory') {
        const sub = await walkDirectoryHandle(handle, base);
        out.push(...sub);
      }
    }
    return out;
  }

  function walkEntry(entry, prefix, collected) {
    return new Promise((resolve) => {
      if (entry.isFile) {
        entry.file(
          (file) => {
            collected.push({ file, path: prefix + entry.name });
            resolve();
          },
          () => resolve(),
        );
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const readBatch = () => {
          reader.readEntries(
            async (entries) => {
              if (!entries.length) return resolve();
              for (const e of entries) await walkEntry(e, prefix + entry.name + '/', collected);
              readBatch();
            },
            () => resolve(),
          );
        };
        readBatch();
      } else resolve();
    });
  }

  function bindDropZone(el) {
    if (!el) return;
    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (el.id === 'dropZone') el.classList.add('dragover');
    });
    el.addEventListener('dragleave', (e) => {
      if (el.id === 'dropZone' && !el.contains(e.relatedTarget)) el.classList.remove('dragover');
    });
    el.addEventListener('drop', async (e) => {
      e.preventDefault();
      if (el.id === 'dropZone') el.classList.remove('dragover');
      const dt = e.dataTransfer;
      if (!dt) return;
      const entries = [];
      const items = Array.from(dt.items || []);
      for (const it of items) {
        const entry = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null;
        if (entry) entries.push(entry);
      }
      const collected = [];
      try {
        if (entries.length) {
          for (const entry of entries) await walkEntry(entry, '', collected);
          EVD.addImportedFiles(collected);
          EVD.toast(`Đã nạp ${collected.length} file từ kéo-thả`);
        } else if (dt.files && dt.files.length) {
          for (const f of Array.from(dt.files)) collected.push({ file: f, path: f.webkitRelativePath || f.name });
          EVD.addImportedFiles(collected);
          EVD.toast(`Đã nạp ${collected.length} file`);
        }
      } catch (err) {
        console.error(err);
        EVD.toast('Lỗi nạp file kéo-thả: ' + err.message, 'error');
      }
    });
  }

  // ---------- viewer ----------
  EVD.isTranslatable = function (ext) {
    return ['docx', 'txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'pdf'].includes(ext);
  };

  EVD.openFile = async function (path) {
    const rec = EVD.state.files.find((f) => f.path === path);
    if (!rec) return;
    EVD.state.active.docPath = path;
    EVD.state.active.viewMode = 'preview';
    EVD.ui.selectedSheet = EVD.ui.selectedSheet || {};
    EVD.renderFileTree();
    const titleEl = $('#docTitle');
    const metaEl = $('#docMeta');
    if (titleEl) titleEl.textContent = rec.name;
    const cat = rec.category === 'ut' ? 'UT' : rec.category === 'it' ? 'IT' : rec.category === 'req' ? '要件' : '';
    if (metaEl) metaEl.textContent = `${rec.path} · ${EVD.formatBytes(rec.size)}${cat ? ' · ' + cat : ''}`;
    $('#viewerEmpty').hidden = true;
    $('#viewerPreview').hidden = false;
    $('#viewerTranslate').hidden = true;
    const sw = $('#viewModeSwitch');
    if (sw) sw.hidden = !EVD.isTranslatable(rec.ext);
    EVD.$$('#viewModeSwitch [data-view-mode]').forEach((b) => b.classList.toggle('active', b.dataset.viewMode === 'preview'));
    await EVD.renderViewerPreview(path);
  };

  EVD.setViewMode = async function (mode) {
    const path = EVD.state.active.docPath;
    if (!path) return;
    EVD.state.active.viewMode = mode;
    EVD.$$('#viewModeSwitch [data-view-mode]').forEach((b) => b.classList.toggle('active', b.dataset.viewMode === mode));
    $('#viewerPreview').hidden = mode !== 'preview';
    $('#viewerTranslate').hidden = mode !== 'translate';
    if (mode === 'preview') await EVD.renderViewerPreview(path);
    else EVD.renderTranslateWorkspace(path);
  };

  async function getWorkbook(path, rec) {
    if (EVD.cache.workbooks[path]) return EVD.cache.workbooks[path];
    let wb;
    if (rec.ext === 'csv' || rec.ext === 'tsv') {
      const text = await EVD.smartReadText(rec.file);
      wb = XLSX.read(text, { type: 'string', FS: rec.ext === 'tsv' ? '\t' : undefined, raw: false });
    } else {
      const buf = await rec.file.arrayBuffer();
      wb = XLSX.read(buf, { type: 'array', cellDates: false });
    }
    EVD.cache.workbooks[path] = wb;
    return wb;
  }

  function sheetRows(sheet) {
    return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false, blankrows: false });
  }

  async function renderSheetPreview(container, path, rec) {
    let wb;
    try {
      wb = await getWorkbook(path, rec);
    } catch (e) {
      container.innerHTML = `<div class="muted-box">Không đọc được bảng: ${esc(e.message)}</div>`;
      return;
    }
    const names = wb.SheetNames || [];
    if (!EVD.ui.selectedSheet[path] || !names.includes(EVD.ui.selectedSheet[path])) EVD.ui.selectedSheet[path] = names[0];
    const current = EVD.ui.selectedSheet[path];
    const sheet = wb.Sheets[current];
    const rows = sheet ? sheetRows(sheet) : [];
    const maxCols = Math.min(40, rows.reduce((m, r) => Math.max(m, r.length), 0));
    const showRows = rows.slice(0, 250);
    const tabsHtml = names
      .map((n) => `<button type="button" class="sheet-tab${n === current ? ' active' : ''}" data-sheet="${esc(n)}">${esc(n)}</button>`)
      .join('');
    let table = '<div class="empty-state small"><p>Sheet trống.</p></div>';
    if (showRows.length) {
      const head = '<tr><th>#</th>' + Array.from({ length: maxCols }, (_, i) => `<th>C${i + 1}</th>`).join('') + '</tr>';
      const body = showRows
        .map(
          (r, ri) =>
            '<tr><td>' + (ri + 1) + '</td>' +
            Array.from({ length: maxCols }, (_, ci) => `<td>${esc(r[ci] ?? '')}</td>`).join('') +
            '</tr>',
        )
        .join('');
      table = `<div class="table-wrap"><table class="data-table"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
    }
    const note = rows.length > 250 ? `<p class="hint">Chỉ hiển thị 250/${rows.length} dòng đầu để xem trước; import testcase vẫn lấy toàn bộ.</p>` : '';
    container.innerHTML = `
      <div class="sheet-tabs">${tabsHtml}
        <button type="button" class="btn btn-primary btn-small" id="btnImportSheetCase">📥 Nhập testcase từ sheet này</button>
        <span class="hint" style="margin:0">${rows.length} dòng · ${maxCols} cột</span>
      </div>
      ${table}${note}
    `;
    EVD.$$('.sheet-tab', container).forEach((b) =>
      b.addEventListener('click', async () => {
        EVD.ui.selectedSheet[path] = b.dataset.sheet;
        await renderSheetPreview(container, path, rec);
      }),
    );
    const impBtn = container.querySelector('#btnImportSheetCase');
    if (impBtn) {
      impBtn.addEventListener('click', () => {
        EVD.openTestCaseMappingFromSheet(path, EVD.ui.selectedSheet[path], rows);
      });
    }
  }

  EVD.renderViewerPreview = async function (path) {
    const rec = EVD.state.files.find((f) => f.path === path);
    const holder = $('#viewerPreview');
    if (!rec || !holder) return;
    const ext = rec.ext;
    holder.innerHTML = '<div class="muted-box">Đang đọc file (local)…</div>';
    try {
      if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || ext === 'tsv') {
        await renderSheetPreview(holder, path, rec);
      } else if (ext === 'docx') {
        const buf = await rec.file.arrayBuffer();
        const res = await mammoth.convertToHtml({ arrayBuffer: buf });
        holder.innerHTML = `<div class="doc-html-preview">${res.value || '<p class="muted">(tài liệu không có nội dung)</p>'}</div>`;
      } else if (ext === 'pdf') {
        const url = URL.createObjectURL(rec.file);
        EVD.cache.pdfUrls = EVD.cache.pdfUrls || {};
        if (EVD.cache.pdfUrls[path]) URL.revokeObjectURL(EVD.cache.pdfUrls[path]);
        EVD.cache.pdfUrls[path] = url;
        holder.innerHTML = `<iframe class="pdf-frame" src="${url}" title="PDF preview"></iframe>
          <p class="hint">PDF xem trực tiếp bằng trình duyệt (không trích xuất chữ tự động). Muốn dịch: chuyển tab “Dịch JP→VI” rồi dán đoạn text JP vào.</p>`;
      } else if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) {
        const url = URL.createObjectURL(rec.file);
        holder.innerHTML = `<img class="img-preview" src="${url}" alt="${esc(rec.name)}" />`;
      } else if (['txt', 'md', 'markdown', 'log', 'json', 'xml', 'yml', 'yaml'].includes(ext)) {
        const text = await EVD.smartReadText(rec.file);
        holder.innerHTML = `<div class="doc-text-preview">${esc(text.slice(0, 300000))}</div>${text.length > 300000 ? '<p class="hint">Chỉ hiển thị 300k ký tự đầu.</p>' : ''}`;
      } else {
        holder.innerHTML = `<div class="muted-box">Chưa hỗ trợ xem trước định dạng <b>.${esc(ext || '?')}</b>. File vẫn nằm trong danh sách; có thể mở bằng ứng dụng khác.</div>`;
      }
    } catch (e) {
      console.error(e);
      holder.innerHTML = `<div class="muted-box">Lỗi đọc file: ${esc(e.message)}</div>`;
    }
  };

  // ---------- translation workspace ----------
  async function extractSourceBlocks(path, rec) {
    const ext = rec.ext;
    if (ext === 'docx') {
      if (!EVD.cache.docx[path]) {
        const buf = await rec.file.arrayBuffer();
        const txt = await mammoth.extractRawText({ arrayBuffer: buf });
        EVD.cache.docx[path] = txt.value || '';
      }
      return splitBlocks(EVD.cache.docx[path]);
    }
    if (['txt', 'md', 'markdown', 'csv', 'tsv', 'log'].includes(ext)) {
      const text = await EVD.smartReadText(rec.file);
      return splitBlocks(text);
    }
    return [];
  }

  function splitBlocks(text) {
    const norm = String(text || '').replace(/\r\n/g, '\n');
    let blocks = norm
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);
    if (blocks.length === 1 && blocks[0].length > 800) {
      blocks = blocks[0]
        .split(/\n/)
        .map((b) => b.trim())
        .filter(Boolean);
    }
    return blocks.slice(0, 2000);
  }

  EVD.ensureTranslation = async function (path) {
    if (EVD.state.translations[path] && EVD.state.translations[path].blocks) return EVD.state.translations[path];
    const rec = EVD.state.files.find((f) => f.path === path);
    let blocks = [];
    if (rec && rec.ext !== 'pdf') {
      try {
        blocks = (await extractSourceBlocks(path, rec)).map((s) => ({ source: s, translation: '' }));
      } catch (e) {
        blocks = [];
      }
    }
    const doc = { path, blocks, updatedAt: new Date().toISOString() };
    EVD.state.translations[path] = doc;
    return doc;
  };

  EVD.renderTranslateWorkspace = async function (path) {
    const holder = $('#viewerTranslate');
    if (!holder) return;
    const doc = await EVD.ensureTranslation(path);
    const rec = EVD.state.files.find((f) => f.path === path);
    if (!doc.blocks.length) {
      const msg = rec && rec.ext === 'pdf'
        ? 'PDF chưa trích xuất text tự động. Hãy copy đoạn JP từ khung PDF ở tab “Xem tài liệu” rồi bấm “Thêm đoạn dán tay”.'
        : 'File này không có văn bản trích xuất tự động. Bạn có thể “Thêm đoạn dán tay”.';
      doc.blocks.push({ source: '', translation: '', manualOnly: true });
      holder.querySelector('#translationBlocks').innerHTML = '';
    }
    // build UI
    const blocksEl = holder.querySelector('#translationBlocks');
    const newTermsEl = holder.querySelector('#newTermsBox');
    blocksEl.innerHTML = '';
    if (rec && rec.ext === 'pdf') {
      const tip = EVD.el('div', { class: 'muted-box', text: 'PDF: copy nội dung JP từ tab “Xem tài liệu” rồi bấm “Thêm đoạn dán tay” để tạo đoạn dịch.' });
      blocksEl.appendChild(tip);
    } else if (doc.blocks.length === 1 && doc.blocks[0].manualOnly) {
      const tip = EVD.el('div', { class: 'muted-box', text: 'Không trích xuất được văn bản tự động. Bấm “Thêm đoạn dán tay” để dán nội dung JP.' });
      blocksEl.appendChild(tip);
    }
    let allText = '';
    doc.blocks.forEach((b, idx) => {
      if (b.manualOnly && !b.source && !b.translation) return;
      allText += b.source + '\n';
      const hl = EVD.highlightTerms(b.source || '');
      const chips = hl.terms
        .map((t) => `<button type="button" class="chip${t.keep_as_is ? ' keep' : ''}" data-chip-ja="${esc(t.term_ja)}" title="Bấm để chèn bản dịch thuật ngữ">${esc(t.term_ja)} → ${esc(t.term_vi)}</button>`)
        .join('');
      const card = EVD.el('div', { class: 'tblock' });
      card.innerHTML = `
        <div class="tblock-head"><span>Đoạn ${idx + 1} / ${doc.blocks.length}</span><span>${esc(b.manualOnly ? 'dán tay' : 'nguồn JP')}</span></div>
        <div class="tblock-source">${b.source ? hl.html : '<span class="muted">(chưa có nội dung JP)</span>'}</div>
        <div class="chips">${chips || ''}</div>
        <textarea data-block-index="${idx}" placeholder="Bản dịch tiếng Việt…">${esc(b.translation || '')}</textarea>
      `;
      blocksEl.appendChild(card);
    });
    EVD.$$('.chip', blocksEl).forEach((chip) => {
      chip.addEventListener('click', () => {
        const blockEl = chip.closest('.tblock');
        const ta = blockEl ? blockEl.querySelector('textarea') : null;
        if (!ta) return;
        const text = chip.textContent.split('→').pop().trim();
        ta.value = (ta.value ? ta.value.replace(/\s*$/, ' ') : '') + text;
        ta.focus();
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });
    EVD.$$('textarea[data-block-index]', blocksEl).forEach((ta) => {
      const saveDebounced = EVD.debounce(() => EVD.saveLocal(), 400);
      ta.addEventListener('input', () => {
        const i = Number(ta.dataset.blockIndex);
        if (doc.blocks[i]) {
          doc.blocks[i].translation = ta.value;
          doc.updatedAt = new Date().toISOString();
        }
        saveDebounced();
      });
    });
    // new terms
    if (newTermsEl) {
      const newTerms = EVD.extractNewTerms(allText, EVD.state.glossary);
      if (!newTerms.length) newTermsEl.innerHTML = '<span class="muted">Không có term mới đáng chú ý.</span>';
      else {
        newTermsEl.innerHTML = '';
        for (const nt of newTerms) {
          const chip = EVD.el('button', { type: 'button', class: 'term-chip', text: `${nt.term} (${nt.count})`, title: 'Thêm nhanh vào glossary' });
          chip.addEventListener('click', () => {
            $('#gTermJa').value = nt.term;
            $('#gTermVi').value = '';
            $('#gNote').value = '';
            EVD.$('#gKeep').checked = false;
            EVD.switchTab('glossary');
            setTimeout(() => $('#gTermVi').focus(), 50);
            EVD.toast('Điền bản dịch tiếng Việt rồi bấm “+ Thêm”, sau đó quay lại tab Tài liệu.');
          });
          newTermsEl.appendChild(chip);
        }
      }
    }
  };

  EVD.refreshTranslationIfAny = function () {
    const path = EVD.state.active.docPath;
    if (path && EVD.state.active.viewMode === 'translate') {
      EVD.renderTranslateWorkspace(path).catch(() => {});
    }
  };

  EVD.buildTranslationMd = function (paths) {
    const list = paths && paths.length ? paths : Object.keys(EVD.state.translations || {});
    const parts = [`# Bản dịch JP→VI — ${EVD.state.project.code || 'PROJECT'}`, '', `Xuất lúc: ${new Date().toISOString()}`, ''];
    let any = false;
    for (const path of list) {
      const doc = EVD.state.translations[path];
      if (!doc || !doc.blocks || !doc.blocks.some((b) => b.source || b.translation)) continue;
      any = true;
      parts.push(`## ${path}`, '');
      doc.blocks.forEach((b, i) => {
        if (!b.source && !b.translation) return;
        parts.push(`### Đoạn ${i + 1}`, '', '**JP:**', '', b.source || '—', '', '**VI:**', '', b.translation || '_(chưa dịch)_', '');
      });
    }
    if (!any) return null;
    return parts.join('\n');
  };

  EVD.exportTranslationsMd = function (path) {
    const md = EVD.buildTranslationMd(path ? [path] : null);
    if (!md) {
      EVD.toast('Chưa có bản dịch nào để xuất', 'error');
      return;
    }
    EVD.downloadText(md, `translations_${EVD.state.project.code || 'project'}_${EVD.todayStamp()}.md`, 'text/markdown;charset=utf-8');
    EVD.toast('Đã xuất file Markdown bản dịch');
  };

  EVD.initDocs = function () {
    EVD.ui.collapsedFolders = EVD.ui.collapsedFolders || new Set();
    EVD.ui.selectedSheet = EVD.ui.selectedSheet || {};

    $('#btnPickFiles').addEventListener('click', () => $('#fileInput').click());
    $('#fileInput').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      const items = files.map((file) => ({ file, path: file.webkitRelativePath || file.name }));
      EVD.addImportedFiles(items);
      if (items.length) EVD.toast(`Đã nạp ${items.length} file`);
    });

    $('#btnPickFolder').addEventListener('click', async () => {
      try {
        if (window.showDirectoryPicker) {
          const dir = await window.showDirectoryPicker({ mode: 'read' });
          const items = await walkDirectoryHandle(dir, '');
          if (EVD.state.project.name === 'EVD Workbench Project') {
            EVD.state.project.name = dir.name;
            if (EVD.syncProjectInputs) EVD.syncProjectInputs();
            EVD.saveLocal();
          }
          EVD.addImportedFiles(items);
          EVD.toast(`Đã nạp ${items.length} file từ thư mục “${dir.name}”`);
        } else {
          $('#folderInput').click();
        }
      } catch (e) {
        if (e && e.name !== 'AbortError') EVD.toast('Không mở được thư mục: ' + e.message, 'error');
      }
    });
    $('#folderInput').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      const items = files.map((file) => ({ file, path: file.webkitRelativePath || file.name }));
      const rootName = items.length && items[0].path.includes('/') ? items[0].path.split('/')[0] : '';
      if (rootName && EVD.state.project.name === 'EVD Workbench Project') {
        EVD.state.project.name = rootName;
        if (EVD.syncProjectInputs) EVD.syncProjectInputs();
        EVD.saveLocal();
      }
      EVD.addImportedFiles(items);
      if (items.length) EVD.toast(`Đã nạp ${items.length} file`);
    });

    bindDropZone($('#dropZone'));
    bindDropZone($('.viewer-pane'));

    EVD.$$('#viewModeSwitch [data-view-mode]').forEach((b) =>
      b.addEventListener('click', () => EVD.setViewMode(b.dataset.viewMode)),
    );

    $('#btnExportTranslationMd').addEventListener('click', () => EVD.exportTranslationsMd(EVD.state.active.docPath));
    $('#btnAddManualBlock').addEventListener('click', () => {
      const path = EVD.state.active.docPath;
      if (!path) {
        EVD.toast('Chọn một file trước (hoặc mở file PDF/text) rồi dán đoạn JP.', 'error');
        return;
      }
      const ta = EVD.el('textarea', { rows: 6, placeholder: 'Dán đoạn tiếng Nhật vào đây…', style: { minHeight: '140px' } });
      EVD.openModal({
        title: 'Thêm đoạn JP dán tay',
        content: ta,
        actions: [
          { label: 'Hủy', class: 'btn-ghost' },
          {
            label: 'Thêm đoạn',
            class: 'btn-primary',
            onClick: () => {
              const val = ta.value.trim();
              if (!val) return false;
              (async () => {
                const doc = await EVD.ensureTranslation(path);
                EVD.state.translations[path].blocks = doc.blocks.filter((b) => !(b.manualOnly && !b.source && !b.translation));
                for (const seg of splitBlocks(val)) EVD.state.translations[path].blocks.push({ source: seg, translation: '', manualOnly: true });
                EVD.saveLocal();
                await EVD.renderTranslateWorkspace(path);
                EVD.toast('Đã thêm đoạn dán tay');
              })();
            },
          },
        ],
      });
    });
    EVD.renderFileTree();
  };
})();
