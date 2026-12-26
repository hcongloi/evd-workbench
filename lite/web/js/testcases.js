/* EVD Workbench Lite — testcase import/mapping, tracking table, CSV export */
(function () {
  const EVD = window.EVD;
  const $ = EVD.$;
  const esc = EVD.esc;

  EVD.ensureTestcases = function () {
    if (!Array.isArray(EVD.state.testcases)) EVD.state.testcases = [];
  };

  const FIELD_DEFS = [
    { key: 'id', label: 'Testcase ID *', required: true, regex: /testcase\s*id|テストケース\s*id|tc[_\-\s.]?id|ケース\s*(id|番号)|^id$|^no\.?$|番号/i },
    { key: 'module', label: 'Module', required: false, regex: /module|モジュール|機能名|機能|画面名|画面|分類|カテゴリ/i },
    { key: 'type', label: 'Loại (UT/IT)', required: false, regex: /^(loại|type|種別|テスト種別|テスト区分|区分)/i },
    { key: 'steps', label: 'Bước thực hiện *', required: true, regex: /手順|steps?|bước|実施内容|操作|テスト内容|確認内容|確認手順/i },
    { key: 'expected', label: 'Kết quả mong đợi *', required: true, regex: /期待結果|期待値|expected|kết quả mong đợi|予想結果|確認結果/i },
  ];

  function detectHeaderRow(rows) {
    let best = 0;
    let bestScore = -1;
    const limit = Math.min(rows.length, 12);
    for (let i = 0; i < limit; i++) {
      const r = rows[i] || [];
      const cells = r.map((c) => String(c ?? '').trim()).filter(Boolean);
      if (!cells.length) continue;
      let score = 0;
      for (const def of FIELD_DEFS) if (cells.some((c) => def.regex.test(c))) score += 2;
      score += Math.min(cells.length, 8) * 0.1;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  function guessCol(header, def, colCount) {
    let best = -1;
    let bestScore = 0;
    for (let c = 0; c < colCount; c++) {
      const h = String(header[c] ?? '').trim();
      if (!h) continue;
      if (def.regex.test(h)) {
        const score = 10 + h.length;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
    }
    return best;
  }

  function colLabel(header, c) {
    const h = String(header[c] ?? '').trim();
    return `C${c + 1}${h ? ': ' + h.slice(0, 32) : ''}`;
  }

  EVD.openTestCaseMappingFromSheet = function (path, sheetName, rowsIn) {
    const rows = rowsIn || [];
    if (!rows.length) {
      EVD.toast('Sheet không có dữ liệu để nhập testcase', 'error');
      return;
    }
    const headerIdx = detectHeaderRow(rows);
    const header = rows[headerIdx] || [];
    const colCount = Math.min(60, rows.reduce((m, r) => Math.max(m, (r || []).length), 0) || header.length);
    const guesses = {};
    for (const def of FIELD_DEFS) guesses[def.key] = guessCol(header, def, colCount);

    const wrap = EVD.el('div');
    const titleInfo = EVD.el('p', {
      class: 'hint',
      text: `Nguồn: ${path} · sheet “${sheetName}” · ${rows.length} dòng. Dòng tiêu đề nhận diện: dòng ${headerIdx + 1}. Kiểm tra/ánh xạ cột rồi bấm Nhập.`,
    });
    wrap.appendChild(titleInfo);
    const grid = EVD.el('div', { class: 'map-grid' });
    for (const def of FIELD_DEFS) {
      grid.appendChild(EVD.el('label', { text: def.label }));
      const sel = EVD.el('select', { id: 'map-' + def.key });
      sel.appendChild(EVD.el('option', { value: '-1', text: '— không dùng —' }));
      for (let c = 0; c < colCount; c++) {
        sel.appendChild(EVD.el('option', { value: String(c), text: colLabel(header, c) }));
      }
      sel.value = String(guesses[def.key] >= 0 ? guesses[def.key] : -1);
      grid.appendChild(sel);
    }
    wrap.appendChild(grid);
    const preview = EVD.el('div', { class: 'map-preview' });
    wrap.appendChild(EVD.el('h3', { text: 'Xem trước 3 dòng đầu' }));
    wrap.appendChild(preview);
    const errorBox = EVD.el('p', { class: 'hint', style: { color: 'var(--danger)' } });
    wrap.appendChild(errorBox);

    function currentMapping() {
      const m = {};
      for (const def of FIELD_DEFS) {
        const sel = wrap.querySelector('#map-' + def.key);
        m[def.key] = sel ? Number(sel.value) : -1;
      }
      return m;
    }
    function renderPreview() {
      const m = currentMapping();
      const dataRows = rows.slice(headerIdx + 1, headerIdx + 4);
      const cols = FIELD_DEFS.filter((d) => m[d.key] >= 0);
      if (!dataRows.length) {
        preview.innerHTML = '<p class="hint">Không có dòng dữ liệu sau dòng tiêu đề.</p>';
        return;
      }
      const head = '<tr>' + cols.map((d) => `<th>${esc(d.label.replace(' *', ''))}</th>`).join('') + '</tr>';
      const body = dataRows
        .map((r) => '<tr>' + cols.map((d) => `<td>${esc(String((r || [])[m[d.key]] ?? '').slice(0, 120))}</td>`).join('') + '</tr>')
        .join('');
      preview.innerHTML = `<table class="data-table"><thead>${head}</thead><tbody>${body}</tbody></table>`;
    }
    wrap.appendChild(titleInfo);
    EVD.$$('select', grid).forEach((s) => s.addEventListener('change', renderPreview));
    renderPreview();

    EVD.openModal({
      title: 'Nhập testcase từ bảng — ánh xạ cột',
      content: wrap,
      width: '900px',
      actions: [
        { label: 'Hủy', class: 'btn-ghost' },
        {
          label: 'Nhập vào bảng testcase',
          class: 'btn-primary',
          onClick: () => {
            const m = currentMapping();
            const missing = FIELD_DEFS.filter((d) => d.required && m[d.key] < 0).map((d) => d.label.replace(' *', ''));
            if (missing.length) {
              errorBox.textContent = 'Thiếu cột bắt buộc: ' + missing.join(', ');
              return false;
            }
            const res = EVD.importTestcases(rows, headerIdx, m, path, sheetName);
            EVD.closeModal();
            EVD.switchTab('cases');
            EVD.toast(`Đã nhập ${res.added} testcase` + (res.skipped ? `, bỏ qua ${res.skipped} dòng trùng/trống` : ''));
            return true;
          },
        },
      ],
    });
  };

  function normType(v, fallback) {
    const s = String(v ?? '').trim().toUpperCase();
    if (/UT|単体|UNIT/.test(s)) return 'UT';
    if (/IT|結合|INTEGRATION/.test(s)) return 'IT';
    return fallback || (s ? s.slice(0, 12) : 'Khác');
  }

  EVD.importTestcases = function (rows, headerIdx, mapping, path, sheetName) {
    EVD.ensureTestcases();
    const fallbackType = EVD.pathCategory(path) === 'ut' ? 'UT' : EVD.pathCategory(path) === 'it' ? 'IT' : 'Khác';
    const existingIds = new Set(EVD.state.testcases.map((t) => String(t.id)));
    let added = 0;
    let skipped = 0;
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const id = String(r[mapping.id] ?? '').trim();
      const steps = String(r[mapping.steps] ?? '').trim();
      const expected = String(r[mapping.expected] ?? '').trim();
      if (!id && !steps && !expected) continue;
      if (!id) {
        skipped++;
        continue;
      }
      if (existingIds.has(id)) {
        skipped++;
        continue;
      }
      const module = mapping.module >= 0 ? String(r[mapping.module] ?? '').trim() : '';
      const type = mapping.type >= 0 ? normType(r[mapping.type], fallbackType) : fallbackType;
      existingIds.add(id);
      EVD.state.testcases.push({
        id,
        module: module || '—',
        type: type || 'Khác',
        steps,
        expected,
        status: 'chua_doc',
        note: '',
        sourceFile: path,
        sheet: sheetName,
        rowIndex: i,
        updatedAt: new Date().toISOString(),
      });
      added++;
    }
    EVD.saveLocal();
    EVD.renderTestcases();
    EVD.refreshEvdCaseSelect();
    return { added, skipped };
  };

  function filteredCases() {
    const q = ($('#caseSearch').value || '').trim().toLowerCase();
    const fm = $('#filterModule').value;
    const ft = $('#filterType').value;
    const fs = $('#filterStatus').value;
    return EVD.state.testcases.filter((t) => {
      if (fm && t.module !== fm) return false;
      if (ft && t.type !== ft) return false;
      if (fs && t.status !== fs) return false;
      if (q) {
        const hay = `${t.id} ${t.module} ${t.steps} ${t.expected} ${t.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  EVD.evdCountFor = function (tcId) {
    return (EVD.state.evds || []).filter((e) => String(e.tcId) === String(tcId)).length;
  };

  EVD.refreshCaseModuleOptions = function () {
    const sel = $('#filterModule');
    if (!sel) return;
    const prev = sel.value;
    const modules = Array.from(new Set(EVD.state.testcases.map((t) => t.module).filter((m) => m && m !== '—'))).sort((a, b) => a.localeCompare(b, 'ja'));
    sel.innerHTML = '<option value="">Tất cả module</option>' + modules.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
    if (modules.includes(prev)) sel.value = prev;
  };

  EVD.renderTestcases = function () {
    EVD.ensureTestcases();
    const wrap = $('#casesTableWrap');
    const statsEl = $('#caseStats');
    if (!wrap) return;
    EVD.refreshCaseModuleOptions();
    const all = EVD.state.testcases;
    const list = filteredCases();
    const counts = { chua_doc: 0, dang_test: 0, pass: 0, fail: 0, blocked: 0 };
    for (const t of all) counts[t.status] = (counts[t.status] || 0) + 1;
    if (statsEl) {
      statsEl.innerHTML = `
        <span class="stat-chip">Tổng <b>${all.length}</b></span>
        ${Object.keys(EVD.STATUS)
          .map((k) => `<span class="stat-chip"><span class="status-pill st-${k}">${EVD.STATUS[k]}</span> <b>${counts[k] || 0}</b></span>`)
          .join('')}
        <span class="stat-chip">Đang hiển thị <b>${list.length}</b></span>
        <span class="stat-chip">EVD <b>${(EVD.state.evds || []).length}</b></span>
      `;
    }
    if (!all.length) {
      wrap.innerHTML = `<div class="empty-state small"><p>Chưa có testcase. Mở file Excel/CSV ở tab <b>Tài liệu &amp; Dịch</b> rồi bấm <b>Nhập làm testcase</b>.</p></div>`;
      return;
    }
    if (!list.length) {
      wrap.innerHTML = `<div class="empty-state small"><p>Không có testcase khớp bộ lọc.</p></div>`;
      return;
    }
    const limit = 1500;
    const shown = list.slice(0, limit);
    const rows = shown
      .map((t) => {
        const idx = EVD.state.testcases.indexOf(t);
        const evdCount = EVD.evdCountFor(t.id);
        const statusOpts = Object.keys(EVD.STATUS)
          .map((k) => `<option value="${k}"${t.status === k ? ' selected' : ''}>${EVD.STATUS[k]}</option>`)
          .join('');
        return `<tr data-row="${idx}">
          <td class="tc-id-cell">${esc(t.id)}</td>
          <td>${esc(t.module)}</td>
          <td><span class="status-pill st-dang_test">${esc(t.type)}</span></td>
          <td><div class="cell-truncate" title="${esc(t.steps)}">${esc(t.steps)}</div></td>
          <td><div class="cell-truncate" title="${esc(t.expected)}">${esc(t.expected)}</div></td>
          <td><select class="status-select" data-status="${idx}">${statusOpts}</select></td>
          <td><input type="text" class="case-note" data-note="${idx}" value="${esc(t.note || '')}" placeholder="${t.status === 'fail' ? 'bắt buộc ghi lỗi khi Fail' : 'ghi chú'}" /></td>
          <td style="white-space:nowrap">${evdCount ? `<span class="evd-pill">${evdCount} ảnh</span> ` : ''}<button type="button" class="btn btn-ghost btn-small" data-evdcap="${idx}" title="Chụp EVD cho testcase này">📸</button></td>
        </tr>`;
      })
      .join('');
    wrap.innerHTML = `<table class="data-table">
      <thead><tr><th>Testcase ID</th><th>Module</th><th>Loại</th><th>Bước thực hiện</th><th>Kết quả mong đợi</th><th>Trạng thái</th><th>Ghi chú</th><th>EVD</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>${list.length > limit ? `<p class="hint" style="padding:8px">Chỉ hiển thị ${limit}/${list.length} dòng (bộ lọc giúp thu hẹp).</p>` : ''}`;
    const saveDebounced = EVD.debounce(() => EVD.saveLocal(), 400);
    EVD.$$('select[data-status]', wrap).forEach((sel) => {
      sel.addEventListener('change', () => {
        const tc = EVD.state.testcases[Number(sel.dataset.status)];
        if (!tc) return;
        if (sel.value === 'fail' && !tc.note && !confirm('Testcase Fail nên có ghi chú lỗi. Tiếp tục không ghi chú?')) {
          sel.value = tc.status;
          return;
        }
        tc.status = sel.value;
        tc.updatedAt = new Date().toISOString();
        EVD.saveLocal();
        EVD.renderTestcases();
        EVD.refreshEvdCaseSelect();
      });
    });
    EVD.$$('input[data-note]', wrap).forEach((inp) => {
      inp.addEventListener('input', () => {
        const tc = EVD.state.testcases[Number(inp.dataset.note)];
        if (!tc) return;
        tc.note = inp.value;
        tc.updatedAt = new Date().toISOString();
        saveDebounced();
      });
    });
    EVD.$$('button[data-evdcap]', wrap).forEach((btn) => {
      btn.addEventListener('click', () => {
        const tc = EVD.state.testcases[Number(btn.dataset.evdcap)];
        if (!tc) return;
        EVD.chooseTestCaseForEvd(tc.id, tc.module);
        EVD.switchTab('evd');
      });
    });
  };

  EVD.exportTestcasesCsv = function () {
    EVD.ensureTestcases();
    if (!EVD.state.testcases.length) {
      EVD.toast('Chưa có testcase để xuất', 'error');
      return;
    }
    const rows = [['ProjectCode', 'Module', 'TC_ID', 'Type', 'Status', 'Note', 'EVDCount', 'UpdatedAt']];
    for (const t of EVD.state.testcases) {
      rows.push([
        EVD.state.project.code || '',
        t.module || '',
        t.id,
        t.type || '',
        EVD.STATUS[t.status] || t.status,
        t.note || '',
        EVD.evdCountFor(t.id),
        t.updatedAt || '',
      ]);
    }
    EVD.downloadText(EVD.toCsv(rows), `testcase-progress_${EVD.state.project.code || 'project'}_${EVD.todayStamp()}.csv`, 'text/csv;charset=utf-8');
    EVD.toast(`Đã xuất CSV ${EVD.state.testcases.length} testcase`);
  };

  EVD.refreshCaseDataUI = function () {
    // chỉ cập nhật nếu tab đang mở
    if (document.querySelector('#tab-cases.active')) EVD.renderTestcases();
  };

  EVD.initTestcases = function () {
    EVD.ensureTestcases();
    const bind = (id, ev) => {
      const el = $(id);
      if (el) el.addEventListener(ev, () => EVD.renderTestcases());
    };
    bind('#caseSearch', 'input');
    bind('#filterModule', 'change');
    bind('#filterType', 'change');
    bind('#filterStatus', 'change');
    $('#btnExportCasesCsv').addEventListener('click', EVD.exportTestcasesCsv);
    $('#btnClearCases').addEventListener('click', () => {
      if (!EVD.state.testcases.length) return;
      EVD.confirm(`Xóa toàn bộ ${EVD.state.testcases.length} testcase khỏi bảng (không xóa file nguồn)?`, () => {
        EVD.state.testcases = [];
        EVD.saveLocal();
        EVD.renderTestcases();
        EVD.refreshEvdCaseSelect();
        EVD.toast('Đã xóa toàn bộ testcase');
      }, 'Xóa hết');
    });
    EVD.renderTestcases();
  };
})();
