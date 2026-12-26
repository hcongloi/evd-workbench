/* EVD Workbench Lite — offline JP→VI glossary */
(function () {
  const EVD = window.EVD;

  const DEFAULTS = [
    ['ユーザー要件', 'yêu cầu người dùng', false, ''],
    ['要件定義', 'định nghĩa yêu cầu', false, ''],
    ['要件', 'yêu cầu', false, ''],
    ['単体テスト', 'kiểm thử đơn vị (UT)', false, ''],
    ['結合テスト', 'kiểm thử tích hợp (IT)', false, ''],
    ['テストケースID', 'mã testcase', false, ''],
    ['テストケース', 'testcase', false, ''],
    ['テスト手順', 'các bước kiểm thử', false, ''],
    ['手順', 'các bước / thủ tục', false, ''],
    ['期待結果', 'kết quả mong đợi', false, ''],
    ['期待値', 'giá trị mong đợi', false, ''],
    ['入力', 'nhập liệu / đầu vào', false, ''],
    ['出力', 'đầu ra', false, ''],
    ['不具合', 'lỗi (bug)', false, ''],
    ['障害', 'sự cố / lỗi hệ thống', false, ''],
    ['画面', 'màn hình', false, ''],
    ['画面遷移', 'chuyển màn hình', false, ''],
    ['登録', 'đăng ký / ghi nhận', false, ''],
    ['更新', 'cập nhật', false, ''],
    ['削除', 'xóa', false, ''],
    ['保存', 'lưu', false, ''],
    ['検索', 'tìm kiếm', false, ''],
    ['一覧', 'danh sách', false, ''],
    ['権限', 'quyền hạn', false, ''],
    ['ログイン', 'đăng nhập', false, ''],
    ['エビデンス', 'bằng chứng (EVD)', false, ''],
    ['承認', 'phê duyệt', false, ''],
    ['修正', 'sửa lỗi / chỉnh sửa', false, ''],
    ['確認', 'xác nhận', false, ''],
    ['設計', 'thiết kế', false, ''],
    ['設計書', 'tài liệu thiết kế', false, ''],
    ['実装', 'triển khai / cài đặt', false, ''],
    ['試験', 'kiểm thử', false, ''],
    ['正常系', 'luồng bình thường', false, ''],
    ['異常系', 'luồng lỗi', false, ''],
    ['境界値', 'giá trị biên', false, ''],
    ['有効', 'hợp lệ', false, ''],
    ['無効', 'không hợp lệ', false, ''],
    ['必須', 'bắt buộc', false, ''],
    ['任意', 'tuỳ chọn', false, ''],
    ['対象', 'đối tượng', false, ''],
    ['メッセージ', 'thông báo', false, ''],
    ['エラー', 'lỗi', false, ''],
    ['完了', 'hoàn tất', false, ''],
    ['参照', 'tham chiếu', false, ''],
    ['選択', 'lựa chọn', false, ''],
    ['初期値', 'giá trị mặc định', false, ''],
    ['変更', 'thay đổi', false, ''],
    ['追加', 'thêm', false, ''],
    ['表示', 'hiển thị', false, ''],
    ['遷移', 'chuyển / điều hướng', false, ''],
    ['画面設計書', 'tài liệu thiết kế màn hình', false, ''],
    ['プロジェクト', 'dự án', false, ''],
    ['モジュール', 'mô-đun / module', false, ''],
    ['バグ', 'lỗi (bug)', false, ''],
    ['テスト', 'kiểm thử / test', false, ''],
  ];

  EVD.defaultGlossary = () => DEFAULTS.map(([term_ja, term_vi, keep_as_is, note]) => ({ term_ja, term_vi, keep_as_is, note }));

  EVD.ensureGlossary = function () {
    if (!Array.isArray(EVD.state.glossary) || EVD.state.glossary.length === 0) {
      EVD.state.glossary = EVD.defaultGlossary();
    }
  };

  /** CSV parser nhỏ: hỗ trợ dấu nháy kép, CRLF/LF. */
  EVD.parseCsvRows = function (text) {
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i++;
          } else inQuotes = false;
        } else cell += ch;
      } else if (ch === '"') inQuotes = true;
      else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\n') {
        row.push(cell.replace(/\r$/, ''));
        cell = '';
        if (row.some((c) => c.trim() !== '')) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell.replace(/\r$/, ''));
    if (row.some((c) => c.trim() !== '')) rows.push(row);
    return rows;
  };

  const truthy = (v) => /^(1|true|yes|y|x|✓|có|c)$/i.test(String(v ?? '').trim());

  EVD.importGlossaryText = function (text) {
    const rows = EVD.parseCsvRows(text);
    if (!rows.length) {
      EVD.toast('File glossary trống', 'error');
      return;
    }
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const findCol = (names, fallback) => {
      for (const n of names) {
        const idx = header.findIndex((h) => h === n || h.includes(n));
        if (idx >= 0) return idx;
      }
      return fallback;
    };
    const looksHeader = header.some((h) => /term|keep|note|thuật|ghi/.test(h));
    const jaCol = looksHeader ? findCol(['term_ja', 'term ja', '日本語', 'ja', 'japanese'], 0) : 0;
    const viCol = looksHeader ? findCol(['term_vi', 'term vi', 'vietnamese', 'vi', 'tiếng việt'], 1) : 1;
    const keepCol = looksHeader ? findCol(['keep_as_is', 'keep as is', 'keep'], 2) : 2;
    const noteCol = looksHeader ? findCol(['note', 'ghi'], 3) : 3;
    const dataRows = looksHeader ? rows.slice(1) : rows;
    let added = 0;
    let updated = 0;
    for (const r of dataRows) {
      const ja = (r[jaCol] || '').trim();
      const vi = (r[viCol] || '').trim();
      if (!ja || !vi) continue;
      const keep = truthy(r[keepCol]);
      const note = noteCol >= 0 ? (r[noteCol] || '').trim() : '';
      const existing = EVD.state.glossary.find((g) => g.term_ja === ja);
      if (existing) {
        existing.term_vi = vi;
        existing.keep_as_is = keep;
        existing.note = note;
        updated++;
      } else {
        EVD.state.glossary.push({ term_ja: ja, term_vi: vi, keep_as_is: keep, note });
        added++;
      }
    }
    EVD.state.glossary.sort((a, b) => b.term_ja.length - a.term_ja.length);
    EVD.saveLocal();
    EVD.renderGlossaryTable();
    EVD.refreshTranslationIfAny();
    EVD.toast(`Glossary: thêm ${added}, cập nhật ${updated} thuật ngữ`);
  };

  EVD.glossaryToCsv = function () {
    const rows = [['term_ja', 'term_vi', 'keep_as_is', 'note']];
    for (const g of EVD.state.glossary) rows.push([g.term_ja, g.term_vi, g.keep_as_is ? 'true' : 'false', g.note || '']);
    return EVD.toCsv(rows);
  };

  EVD.renderGlossaryTable = function () {
    const wrap = EVD.$('#glossaryTableWrap');
    if (!wrap) return;
    if (!EVD.state.glossary.length) {
      wrap.innerHTML = '<div class="empty-state small"><p>Glossary trống.</p></div>';
      return;
    }
    const rows = EVD.state.glossary
      .slice()
      .sort((a, b) => a.term_ja.localeCompare(b.term_ja, 'ja'))
      .map((g, i) => {
        const realIndex = EVD.state.glossary.indexOf(g);
        return `<tr>
          <td class="term-ja">${EVD.esc(g.term_ja)}</td>
          <td>${EVD.esc(g.term_vi)}</td>
          <td>${g.keep_as_is ? '<span class="keep-badge">keep_as_is</span>' : '—'}</td>
          <td>${EVD.esc(g.note || '')}</td>
          <td style="white-space:nowrap"><button type="button" class="btn btn-ghost btn-small" data-gedit="${realIndex}">Sửa</button> <button type="button" class="btn btn-danger btn-small" data-gdel="${realIndex}">Xóa</button></td>
        </tr>`;
      })
      .join('');
    wrap.innerHTML = `<table class="data-table glossary-table">
      <thead><tr><th>term_ja</th><th>term_vi</th><th>keep_as_is</th><th>note</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
    EVD.$$('[data-gdel]', wrap).forEach((btn) =>
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.gdel);
        EVD.state.glossary.splice(idx, 1);
        EVD.saveLocal();
        EVD.renderGlossaryTable();
        EVD.refreshTranslationIfAny();
        EVD.toast('Đã xóa thuật ngữ');
      }),
    );
    EVD.$$('[data-gedit]', wrap).forEach((btn) =>
      btn.addEventListener('click', () => {
        const g = EVD.state.glossary[Number(btn.dataset.gedit)];
        if (!g) return;
        EVD.$('#gTermJa').value = g.term_ja;
        EVD.$('#gTermVi').value = g.term_vi;
        EVD.$('#gKeep').checked = !!g.keep_as_is;
        EVD.$('#gNote').value = g.note || '';
        EVD.$('#gTermVi').focus();
      }),
    );
  };

  EVD.initGlossary = function () {
    EVD.ensureGlossary();
    EVD.renderGlossaryTable();
    const addBtn = EVD.$('#btnAddGlossary');
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        const ja = EVD.$('#gTermJa').value.trim();
        const vi = EVD.$('#gTermVi').value.trim();
        if (!ja || !vi) {
          EVD.toast('Nhập đủ term_ja và term_vi', 'error');
          return;
        }
        const keep = EVD.$('#gKeep').checked;
        const note = EVD.$('#gNote').value.trim();
        const existing = EVD.state.glossary.find((g) => g.term_ja === ja);
        if (existing) {
          existing.term_vi = vi;
          existing.keep_as_is = keep;
          existing.note = note;
        } else {
          EVD.state.glossary.push({ term_ja: ja, term_vi: vi, keep_as_is: keep, note });
        }
        EVD.state.glossary.sort((a, b) => b.term_ja.length - a.term_ja.length);
        EVD.$('#gTermJa').value = '';
        EVD.$('#gTermVi').value = '';
        EVD.$('#gKeep').checked = false;
        EVD.$('#gNote').value = '';
        EVD.saveLocal();
        EVD.renderGlossaryTable();
        EVD.refreshTranslationIfAny();
        EVD.toast('Đã lưu thuật ngữ');
      });
    }
    const importBtn = EVD.$('#btnImportGlossary');
    const input = EVD.$('#glossaryInput');
    if (importBtn && input) {
      importBtn.addEventListener('click', () => input.click());
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        try {
          EVD.importGlossaryText(await EVD.smartReadText(file));
        } catch (e) {
          EVD.toast('Lỗi đọc CSV glossary: ' + e.message, 'error');
        }
      });
    }
    const exportBtn = EVD.$('#btnExportGlossary');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        EVD.downloadText(EVD.glossaryToCsv(), 'glossary.csv', 'text/csv;charset=utf-8');
        EVD.toast('Đã xuất glossary.csv');
      });
    }
    const resetBtn = EVD.$('#btnResetGlossary');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        EVD.confirm('Khôi phục glossary về bộ mặc định? Các thuật ngữ bạn thêm sẽ mất.', () => {
          EVD.state.glossary = EVD.defaultGlossary();
          EVD.saveLocal();
          EVD.renderGlossaryTable();
          EVD.refreshTranslationIfAny();
          EVD.toast('Đã khôi phục glossary mặc định');
        });
      });
    }
  };

  // ---------- matching / highlight ----------
  EVD.findTermMatches = function (text, glossary) {
    const g = (glossary || EVD.state.glossary || []).slice().sort((a, b) => b.term_ja.length - a.term_ja.length);
    const accepted = [];
    for (const term of g) {
      if (!term.term_ja) continue;
      let from = 0;
      while (true) {
        const idx = text.indexOf(term.term_ja, from);
        if (idx < 0) break;
        const end = idx + term.term_ja.length;
        const overlaps = accepted.some((r) => !(end <= r.start || idx >= r.end));
        if (!overlaps) accepted.push({ start: idx, end, term });
        from = idx + Math.max(1, term.term_ja.length);
      }
    }
    accepted.sort((a, b) => a.start - b.start);
    return accepted;
  };

  EVD.highlightTerms = function (text) {
    const matches = EVD.findTermMatches(text);
    let html = '';
    let pos = 0;
    const terms = [];
    const seen = new Set();
    for (const m of matches) {
      html += EVD.esc(text.slice(pos, m.start));
      const tip = `${m.term.term_ja} → ${m.term.term_vi}${m.term.keep_as_is ? ' (keep as-is)' : ''}`;
      html += `<mark data-term="${EVD.esc(m.term.term_ja)}" title="${EVD.esc(tip)}">${EVD.esc(text.slice(m.start, m.end))}</mark>`;
      if (!seen.has(m.term.term_ja)) {
        seen.add(m.term.term_ja);
        terms.push(m.term);
      }
      pos = m.end;
    }
    html += EVD.esc(text.slice(pos));
    return { html, terms };
  };

  EVD.extractNewTerms = function (text, glossary) {
    const terms = (glossary || EVD.state.glossary || []).map((t) => t.term_ja).filter(Boolean).sort((a, b) => b.length - a.length);
    const runs = text.match(/[\u3040-\u30ff\u4e00-\u9fff々ー]{2,}/g) || [];
    const pieces = [];
    const partSplit = /(?:の|を|に|は|が|で|と|も|へ|や|から|まで|より|です|ます|する|した|して|ない|ある|いる|ため|こと|もの|場合|とき|など|および|または)/;
    for (const run of runs) {
      for (let piece of run.split(partSplit)) {
        piece = piece.replace(/^[っゃゅょー]+|[っゃゅょー]+$/g, '');
        if (piece.length < 2 || piece.length > 14) continue;
        if (terms.some((t) => piece.includes(t))) continue;
        pieces.push(piece);
      }
    }
    // thêm các term chưa có glossary nhưng xuất hiện nhiều (piece >= 3 ký tự)
    const counts = new Map();
    for (const p of pieces) counts.set(p, (counts.get(p) || 0) + 1);
    return Array.from(counts.entries())
      .filter(([p, c]) => p.length >= 2 && (c >= 2 || p.length >= 4))
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
      .slice(0, 30)
      .map(([term, count]) => ({ term, count }));
  };

  EVD.lookupTerm = function (ja) {
    return (EVD.state.glossary || []).find((g) => g.term_ja === ja) || null;
  };
})();
