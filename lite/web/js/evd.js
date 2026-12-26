/* EVD Workbench Lite — screen capture, annotation canvas, EVD library and export */
(function () {
  const EVD = window.EVD;
  const $ = EVD.$;
  const esc = EVD.esc;

  const TOOL_LABELS = {
    rect: 'Khung đỏ',
    arrow: 'Mũi tên',
    number: 'Số bước',
    text: 'Chữ',
    blur: 'Che mờ',
    crop: 'Cắt ảnh',
  };

  const ed = {
    origCanvas: null,
    baseCanvas: null,
    imgW: 0,
    imgH: 0,
    annotations: [],
    drag: null,
    tool: 'rect',
    textDraft: '',
  };
  EVD.editor = ed;

  // ---------- target / filename / watermark ----------
  EVD.getEvdTarget = function () {
    const sel = $('#evdTcSelect');
    const val = sel ? sel.value : '__manual__';
    if (val && val !== '__manual__') {
      const tc = (EVD.state.testcases || []).find((t) => String(t.id) === val);
      if (tc) return { tcId: tc.id, module: tc.module || 'UNKNOWN', fromList: true };
    }
    const tcId = (($('#evdManualTc') && $('#evdManualTc').value) || '').trim() || 'TC_UNKNOWN';
    const module = (($('#evdManualModule') && $('#evdManualModule').value) || '').trim() || 'UNKNOWN';
    return { tcId, module, fromList: false };
  };

  EVD.buildEvdFilename = function (tcId, module, step) {
    const st = EVD.state.project;
    const stamp = EVD.todayStamp();
    const seq = (EVD.state.evds || []).filter((e) => String(e.tcId) === String(tcId) && String(e.step) === String(step) && e.date === stamp).length + 1;
    const tpl = st.template || '{ProjectCode}_{TC_ID}_{StepNo}_{YYYYMMDD}_{Seq}';
    const raw = tpl
      .replaceAll('{ProjectCode}', st.code || 'PROJECT')
      .replaceAll('{Module}', module || 'MODULE')
      .replaceAll('{TC_ID}', tcId || 'TC')
      .replaceAll('{StepNo}', EVD.pad2(step))
      .replaceAll('{Step}', String(step))
      .replaceAll('{YYYYMMDD}', stamp)
      .replaceAll('{Seq}', EVD.pad2(seq));
    const base = EVD.sanitizeFilename(raw).slice(0, 140) || `EVD_${stamp}`;
    return { filename: base.toLowerCase().endsWith('.png') ? base : base + '.png', seq, stamp };
  };

  function watermarkString() {
    const t = EVD.getEvdTarget();
    const step = Number($('#evdStep').value) || 1;
    return `${EVD.state.project.code || 'PROJECT'} · ${t.tcId} · Step ${step} · ${EVD.todayDate()}`;
  }

  EVD.updateWatermarkPreview = function () {
    const el = $('#watermarkPreview');
    if (!el) return;
    const t = EVD.getEvdTarget();
    const step = Number($('#evdStep').value) || 1;
    const { filename } = EVD.buildEvdFilename(t.tcId, t.module, step);
    el.textContent = `Watermark: ${watermarkString()}  |  Tên file dự kiến: ${filename}`;
    const manualWrap = $('#evdManualWrap');
    if (manualWrap) {
      const sel = $('#evdTcSelect');
      manualWrap.hidden = !(sel && sel.value === '__manual__');
    }
  };

  EVD.refreshEvdCaseSelect = function () {
    const sel = $('#evdTcSelect');
    if (!sel) return;
    const prev = sel.value;
    const list = EVD.state.testcases || [];
    let html = '<option value="__manual__">— Nhập tay —</option>';
    for (const t of list) html += `<option value="${esc(String(t.id))}">${esc(String(t.id))} — ${esc(t.module || '')} (${esc(t.type || '')})</option>`;
    sel.innerHTML = html;
    if (prev && (prev === '__manual__' || list.some((t) => String(t.id) === prev))) sel.value = prev;
    else if (list.length) sel.value = String(list[0].id);
    else sel.value = '__manual__';
    EVD.updateWatermarkPreview();
  };

  EVD.chooseTestCaseForEvd = function (tcId, module) {
    const sel = $('#evdTcSelect');
    const exists = (EVD.state.testcases || []).some((t) => String(t.id) === String(tcId));
    if (sel) {
      sel.value = exists ? String(tcId) : '__manual__';
    }
    if (!exists) {
      if ($('#evdManualTc')) $('#evdManualTc').value = tcId || '';
      if ($('#evdManualModule')) $('#evdManualModule').value = module || '';
    }
    EVD.updateWatermarkPreview();
  };

  EVD.onProjectChanged = function () {
    EVD.updateWatermarkPreview();
    if (ed.baseCanvas) renderEditor();
  };

  // ---------- load image ----------
  function configureCanvas() {
    const canvas = $('#evdCanvas');
    const empty = $('#canvasEmpty');
    if (!canvas) return;
    canvas.width = ed.imgW;
    canvas.height = ed.imgH;
    canvas.hidden = false;
    if (empty) empty.hidden = true;
  }

  function cloneCanvas(src) {
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  }

  async function loadImageToEditor(blob) {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Không đọc được ảnh'));
        img.src = url;
      });
      const orig = document.createElement('canvas');
      orig.width = img.naturalWidth || img.width;
      orig.height = img.naturalHeight || img.height;
      if (!orig.width || !orig.height) throw new Error('Ảnh rỗng hoặc không hợp lệ');
      orig.getContext('2d').drawImage(img, 0, 0, orig.width, orig.height);
      ed.origCanvas = orig;
      ed.baseCanvas = cloneCanvas(orig);
      ed.imgW = orig.width;
      ed.imgH = orig.height;
      ed.annotations = [];
      ed.drag = null;
      configureCanvas();
      renderEditor();
      EVD.toast(`Đã nạp ảnh ${ed.imgW}×${ed.imgH} vào editor`);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // ---------- drawing ----------
  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawArrow(ctx, x1, y1, x2, y2, lw) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const head = Math.max(lw * 4, Math.min(lw * 8, dist * 0.35));
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 7), y2 - head * Math.sin(angle - Math.PI / 7));
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 7), y2 - head * Math.sin(angle + Math.PI / 7));
    ctx.closePath();
    ctx.fill();
  }

  const RED = '#ff2d2d';

  function drawAnnotation(ctx, a) {
    const lw = Math.max(3, Math.round(ed.imgW / 420));
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (a.type === 'rect') {
      ctx.strokeStyle = RED;
      ctx.lineWidth = lw;
      ctx.strokeRect(a.x, a.y, a.w, a.h);
    } else if (a.type === 'arrow') {
      ctx.strokeStyle = RED;
      ctx.fillStyle = RED;
      ctx.lineWidth = lw;
      drawArrow(ctx, a.x1, a.y1, a.x2, a.y2, lw);
    } else if (a.type === 'number') {
      const r = Math.max(15, Math.round(ed.imgW / 52));
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.round(r * 1.25)}px Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(a.n), a.x, a.y + 1);
    } else if (a.type === 'text') {
      const size = Math.max(16, Math.round(ed.imgW / 55));
      ctx.font = `700 ${size}px "Segoe UI", Arial, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(3, Math.round(size / 6));
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.strokeText(a.text, a.x, a.y);
      ctx.fillStyle = RED;
      ctx.fillText(a.text, a.x, a.y);
    } else if (a.type === 'blur') {
      const block = Math.max(9, Math.round(ed.imgW / 75));
      const bw = Math.max(1, Math.ceil(a.w / block));
      const bh = Math.max(1, Math.ceil(a.h / block));
      const tmp = document.createElement('canvas');
      tmp.width = bw;
      tmp.height = bh;
      const tctx = tmp.getContext('2d');
      const sx = Math.max(0, Math.round(a.x));
      const sy = Math.max(0, Math.round(a.y));
      const sw = Math.min(ed.imgW - sx, Math.round(a.w));
      const sh = Math.min(ed.imgH - sy, Math.round(a.h));
      if (sw > 0 && sh > 0) {
        tctx.drawImage(ed.baseCanvas, sx, sy, sw, sh, 0, 0, bw, bh);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, 0, 0, bw, bh, sx, sy, sw, sh);
        ctx.imageSmoothingEnabled = true;
      }
    }
    ctx.restore();
  }

  function drawWatermark(ctx, w, h) {
    const text = watermarkString();
    const px = Math.max(13, Math.round(w / 64));
    const pad = Math.max(8, Math.round(px * 0.55));
    ctx.save();
    ctx.font = `600 ${px}px "Segoe UI", "Yu Gothic UI", Arial, sans-serif`;
    const tw = ctx.measureText(text).width;
    const boxW = Math.min(w - pad, tw + pad * 2);
    const boxH = px + pad * 1.5;
    const bx = Math.max(0, w - boxW - pad);
    const by = Math.max(0, h - boxH - pad);
    ctx.fillStyle = 'rgba(8, 24, 35, 0.74)';
    roundRectPath(ctx, bx, by, boxW, boxH, 7);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + pad, by + boxH / 2 + 1, w - pad * 2);
    ctx.restore();
  }

  function drawDragPreview(ctx) {
    const d = ed.drag;
    if (!d) return;
    const lw = Math.max(3, Math.round(ed.imgW / 420));
    const x = Math.min(d.x0, d.x1);
    const y = Math.min(d.y0, d.y1);
    const w = Math.abs(d.x1 - d.x0);
    const h = Math.abs(d.y1 - d.y0);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (d.tool === 'rect') {
      ctx.strokeStyle = RED;
      ctx.lineWidth = lw;
      ctx.setLineDash([lw * 3, lw * 2]);
      ctx.strokeRect(x, y, w, h);
    } else if (d.tool === 'arrow') {
      ctx.strokeStyle = RED;
      ctx.fillStyle = RED;
      ctx.lineWidth = lw;
      ctx.setLineDash([lw * 3, lw * 2]);
      drawArrow(ctx, d.x0, d.y0, d.x1, d.y1, lw);
    } else if (d.tool === 'blur') {
      ctx.fillStyle = 'rgba(80, 96, 108, 0.32)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#33495a';
      ctx.lineWidth = Math.max(2, lw * 0.7);
      ctx.setLineDash([lw * 2, lw * 2]);
      ctx.strokeRect(x, y, w, h);
    } else if (d.tool === 'crop') {
      ctx.strokeStyle = '#1a8f55';
      ctx.lineWidth = lw;
      ctx.setLineDash([lw * 3, lw * 2]);
      ctx.strokeRect(x, y, w, h);
    }
    ctx.restore();
  }

  function renderEditor() {
    const canvas = $('#evdCanvas');
    if (!canvas || !ed.baseCanvas) return;
    if (canvas.width !== ed.imgW || canvas.height !== ed.imgH) {
      canvas.width = ed.imgW;
      canvas.height = ed.imgH;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, ed.imgW, ed.imgH);
    ctx.drawImage(ed.baseCanvas, 0, 0, ed.imgW, ed.imgH);
    for (const a of ed.annotations) drawAnnotation(ctx, a);
    if (ed.drag) drawDragPreview(ctx);
    drawWatermark(ctx, ed.imgW, ed.imgH);
  }

  function flatCanvas() {
    const out = document.createElement('canvas');
    out.width = ed.imgW;
    out.height = ed.imgH;
    const ctx = out.getContext('2d');
    ctx.drawImage(ed.baseCanvas, 0, 0, ed.imgW, ed.imgH);
    for (const a of ed.annotations) {
      const prevBase = ed.baseCanvas;
      drawAnnotation(ctx, a);
      ed.baseCanvas = prevBase;
    }
    drawWatermark(ctx, ed.imgW, ed.imgH);
    return out;
  }

  // ---------- pointer interaction ----------
  function pointerPos(e) {
    const canvas = $('#evdCanvas');
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * ed.imgW;
    const y = ((e.clientY - rect.top) / rect.height) * ed.imgH;
    return { x: Math.max(0, Math.min(ed.imgW, x)), y: Math.max(0, Math.min(ed.imgH, y)) };
  }

  function bindCanvasEvents() {
    const canvas = $('#evdCanvas');
    if (!canvas) return;
    canvas.addEventListener('pointerdown', (e) => {
      if (!ed.baseCanvas) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const p = pointerPos(e);
      if (ed.tool === 'text') {
        const txt = (ed.textDraft || '').trim();
        if (!txt) {
          EVD.toast('Nhập nội dung chữ ở ô “Nội dung chữ” trước', 'error');
          return;
        }
        ed.annotations.push({ type: 'text', x: Math.round(p.x), y: Math.round(p.y), text: txt });
        renderEditor();
        return;
      }
      if (ed.tool === 'number') {
        const nums = ed.annotations.filter((a) => a.type === 'number').map((a) => a.n || 0);
        const n = nums.length ? Math.max(...nums) + 1 : 1;
        ed.annotations.push({ type: 'number', x: Math.round(p.x), y: Math.round(p.y), n });
        renderEditor();
        return;
      }
      ed.drag = { tool: ed.tool, x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      renderEditor();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!ed.drag) return;
      const p = pointerPos(e);
      ed.drag.x1 = p.x;
      ed.drag.y1 = p.y;
      renderEditor();
    });
    const finish = (e) => {
      if (!ed.drag) return;
      const p = pointerPos(e);
      const d = ed.drag;
      d.x1 = p.x;
      d.y1 = p.y;
      ed.drag = null;
      const x = Math.min(d.x0, d.x1);
      const y = Math.min(d.y0, d.y1);
      const w = Math.abs(d.x1 - d.x0);
      const h = Math.abs(d.y1 - d.y0);
      if (w < 5 || h < 5) {
        renderEditor();
        return;
      }
      if (d.tool === 'rect' || d.tool === 'blur') {
        ed.annotations.push({ type: d.tool, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
        renderEditor();
      } else if (d.tool === 'arrow') {
        ed.annotations.push({ type: 'arrow', x1: Math.round(d.x0), y1: Math.round(d.y0), x2: Math.round(d.x1), y2: Math.round(d.y1) });
        renderEditor();
      } else if (d.tool === 'crop') {
        const sx = Math.max(0, Math.round(x));
        const sy = Math.max(0, Math.round(y));
        const sw = Math.min(ed.imgW - sx, Math.round(w));
        const sh = Math.min(ed.imgH - sy, Math.round(h));
        if (sw >= 16 && sh >= 16) {
          const c = document.createElement('canvas');
          c.width = sw;
          c.height = sh;
          c.getContext('2d').drawImage(ed.baseCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
          ed.baseCanvas = c;
          ed.imgW = sw;
          ed.imgH = sh;
          ed.annotations = [];
          configureCanvas();
          renderEditor();
          EVD.toast('Đã cắt ảnh (chú thích trước đó được xóa)');
        } else {
          renderEditor();
        }
      }
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
  }

  // ---------- actions ----------
  async function captureScreen() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      EVD.toast('Trình duyệt không hỗ trợ chụp màn hình (getDisplayMedia). Hãy dùng Edge/Chrome mới hoặc “Mở ảnh có sẵn”.', 'error');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 2 }, audio: false });
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
      // đợi 1 frame ổn định
      await new Promise((r) => setTimeout(r, 350));
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (!w || !h) throw new Error('Không nhận được khung hình');
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').drawImage(video, 0, 0, w, h);
      const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
      await loadImageToEditor(blob);
    } catch (e) {
      if (e && (e.name === 'NotAllowedError' || /Permission|denied/i.test(e.message || ''))) {
        EVD.toast('Bạn đã hủy chia sẻ màn hình hoặc trình duyệt chặn quyền.', 'error');
      } else {
        EVD.toast('Lỗi chụp màn hình: ' + (e.message || e), 'error');
      }
    } finally {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    }
  }

  EVD.saveCurrentEvd = function () {
    if (!ed.baseCanvas) {
      EVD.toast('Chưa có ảnh để lưu', 'error');
      return;
    }
    const t = EVD.getEvdTarget();
    const step = Math.max(1, parseInt($('#evdStep').value, 10) || 1);
    const note = ($('#evdNote').value || '').trim();
    const { filename, stamp } = EVD.buildEvdFilename(t.tcId, t.module, step);
    const out = flatCanvas();
    const dataUrl = out.toDataURL('image/png');
    const rec = {
      id: EVD.uid(),
      tcId: t.tcId,
      module: t.module,
      step,
      note,
      filename,
      date: stamp,
      width: ed.imgW,
      height: ed.imgH,
      createdAt: new Date().toISOString(),
      dataUrl,
    };
    EVD.state.evds = EVD.state.evds || [];
    EVD.state.evds.unshift(rec);
    EVD.renderEvdGallery();
    EVD.updateWatermarkPreview();
    if (document.querySelector('#tab-cases.active')) EVD.renderTestcases();
    EVD.toast(`Đã lưu EVD: ${filename}`);
    return rec;
  };

  // ---------- gallery / stats ----------
  EVD.renderEvdGallery = function () {
    const gal = $('#evdGallery');
    const stats = $('#evdStats');
    if (!gal) return;
    const evds = EVD.state.evds || [];
    if (stats) {
      const totalBytes = evds.reduce((s, e) => s + (e.dataUrl ? Math.round(e.dataUrl.length * 0.75) : 0), 0);
      stats.textContent = `${evds.length} ảnh EVD${evds.length ? ' · ~' + EVD.formatBytes(totalBytes) : ''}`;
    }
    if (!evds.length) {
      gal.innerHTML = '<div class="empty-state small"><p>Chưa có ảnh EVD nào.</p></div>';
      return;
    }
    gal.innerHTML = '';
    for (const e of evds) {
      const card = EVD.el('div', { class: 'evd-card' });
      const img = EVD.el('img', { src: e.dataUrl, alt: e.filename, title: 'Bấm để xem lớn' });
      img.addEventListener('click', () => {
        EVD.openModal({
          title: e.filename,
          content: EVD.el('img', { src: e.dataUrl, style: { maxWidth: '100%', display: 'block', margin: '0 auto' } }),
          actions: [{ label: 'Đóng', class: 'btn-ghost' }],
          width: 'min(1100px, 96vw)',
        });
      });
      const body = EVD.el('div', { class: 'evd-card-body' });
      body.innerHTML = `
        <div class="evd-card-title">${esc(e.filename)}</div>
        <div class="evd-card-meta">${esc(e.tcId)} · ${esc(e.module)} · Step ${esc(e.step)}${e.note ? ' · ' + esc(e.note) : ''}<br>${esc(e.createdAt ? new Date(e.createdAt).toLocaleString('vi-VN') : '')} · ${e.width || '?'}×${e.height || '?'}</div>`;
      const actions = EVD.el('div', { class: 'evd-card-actions' });
      const dl = EVD.el('button', { type: 'button', class: 'btn btn-ghost btn-small', text: '⬇ PNG' });
      dl.addEventListener('click', () => {
        EVD.downloadBlob(new Blob([EVD.dataUrlToUint8(e.dataUrl)], { type: 'image/png' }), e.filename);
      });
      const del = EVD.el('button', { type: 'button', class: 'btn btn-danger btn-small', text: 'Xóa' });
      del.addEventListener('click', () => {
        EVD.confirm(`Xóa ảnh EVD ${e.filename}?`, () => {
          EVD.state.evds = (EVD.state.evds || []).filter((x) => x.id !== e.id);
          EVD.renderEvdGallery();
          EVD.updateWatermarkPreview();
          if (document.querySelector('#tab-cases.active')) EVD.renderTestcases();
          EVD.toast('Đã xóa ảnh EVD');
        }, 'Xóa');
      });
      actions.appendChild(dl);
      actions.appendChild(del);
      body.appendChild(actions);
      card.appendChild(img);
      card.appendChild(body);
      gal.appendChild(card);
    }
  };

  // ---------- exports ----------
  function evdRelPath(e) {
    return `EVD/${EVD.sanitizePathPart(e.module || 'UNKNOWN')}/${EVD.sanitizePathPart(e.tcId || 'UNKNOWN')}/${EVD.sanitizeFilename(e.filename)}`;
  }

  EVD.buildEvidenceCsv = function () {
    const rows = [['ProjectCode', 'Module', 'TC_ID', 'Step', 'File', 'CapturedAt', 'Note']];
    for (const e of EVD.state.evds || []) {
      rows.push([EVD.state.project.code || '', e.module || '', e.tcId || '', e.step || '', evdRelPath(e), e.createdAt || '', e.note || '']);
    }
    return EVD.toCsv(rows);
  };

  EVD.buildTestcaseCsvText = function () {
    const rows = [['ProjectCode', 'Module', 'TC_ID', 'Type', 'Status', 'Note', 'EVDCount', 'UpdatedAt']];
    for (const t of EVD.state.testcases || []) {
      rows.push([
        EVD.state.project.code || '',
        t.module || '',
        t.id,
        t.type || '',
        EVD.STATUS[t.status] || t.status,
        t.note || '',
        (EVD.state.evds || []).filter((e) => String(e.tcId) === String(t.id)).length,
        t.updatedAt || '',
      ]);
    }
    return EVD.toCsv(rows);
  };

  EVD.buildHtmlReport = function (embed) {
    const p = EVD.state.project;
    const evds = EVD.state.evds || [];
    const cases = EVD.state.testcases || [];
    const statusCounts = {};
    for (const t of cases) statusCounts[t.status] = (statusCounts[t.status] || 0) + 1;
    const statusLabel = (k) => EVD.STATUS[k] || k;
    const imgs = evds
      .map((e) => {
        const src = embed ? e.dataUrl : encodeURI(evdRelPath(e));
        return `<figure class="evd-fig">
          <img src="${esc(src)}" alt="${esc(e.filename)}" />
          <figcaption><b>${esc(e.tcId)}</b> · ${esc(e.module)} · Step ${esc(e.step)} · ${esc(e.note || '')}<br><code>${esc(e.filename)}</code><br>${esc(e.createdAt ? new Date(e.createdAt).toLocaleString('vi-VN') : '')}</figcaption>
        </figure>`;
      })
      .join('\n');
    const caseRows = cases
      .map(
        (t) =>
          `<tr><td>${esc(t.id)}</td><td>${esc(t.module)}</td><td>${esc(t.type)}</td><td>${esc(statusLabel(t.status))}</td><td>${esc(t.note || '')}</td><td>${(evds || []).filter((e) => String(e.tcId) === String(t.id)).length}</td></tr>`,
      )
      .join('\n');
    const caseTable = cases.length
      ? `<h2>Tiến độ testcase</h2><table><thead><tr><th>TC ID</th><th>Module</th><th>Loại</th><th>Trạng thái</th><th>Ghi chú</th><th>EVD</th></tr></thead><tbody>${caseRows}</tbody></table>`
      : '<p class="muted">Chưa nhập testcase.</p>';
    return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><title>EVD Report — ${esc(p.code || 'PROJECT')}</title>
<style>
  body{font-family:"Segoe UI","Yu Gothic UI",Arial,sans-serif;color:#14222e;background:#f2f6f9;margin:0;padding:26px;font-size:13px;line-height:1.5}
  .wrap{max-width:1100px;margin:0 auto;background:#fff;border-radius:14px;padding:24px 28px;border:1px solid #d7e2ea}
  h1{font-size:22px;margin:0 0 4px} h2{font-size:16px;margin:22px 0 8px;color:#0a5264}
  .meta{color:#5b7082;margin-bottom:12px} .cards{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0 18px}
  .card{border:1px solid #d7e2ea;border-radius:10px;padding:8px 12px;background:#f7fafc}.card b{font-size:18px;display:block}
  table{width:100%;border-collapse:collapse;margin:8px 0 16px} th{background:#eef4f8;text-align:left;padding:6px 8px;border-bottom:1px solid #d7e2ea}
  td{padding:5px 8px;border-bottom:1px solid #e6edf3;vertical-align:top}
  .evd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px}
  .evd-fig{margin:0;border:1px solid #d7e2ea;border-radius:10px;overflow:hidden;background:#fafcfe}
  .evd-fig img{width:100%;display:block;border-bottom:1px solid #e6edf3;background:#eef3f6}
  .evd-fig figcaption{padding:8px 10px;font-size:12px;color:#35495b} .muted{color:#6b7f90} code{font-family:Consolas,monospace;font-size:11px}
</style></head><body><div class="wrap">
  <h1>Báo cáo EVD — ${esc(p.name || 'EVD Workbench')}</h1>
  <div class="meta">Project code: <b>${esc(p.code || '')}</b> · Xuất lúc ${esc(new Date().toLocaleString('vi-VN'))} · Ẩm thị local-only (EVD Workbench Lite)</div>
  <div class="cards">
    <div class="card">Testcase<b>${cases.length}</b></div>
    <div class="card">Ảnh EVD<b>${evds.length}</b></div>
    <div class="card">Pass<b>${statusCounts.pass || 0}</b></div>
    <div class="card">Fail<b>${statusCounts.fail || 0}</b></div>
    <div class="card">Blocked<b>${statusCounts.blocked || 0}</b></div>
  </div>
  ${caseTable}
  <h2>Ảnh EVD (${evds.length})</h2>
  ${evds.length ? `<div class="evd-grid">${imgs}</div>` : '<p class="muted">Chưa có ảnh EVD.</p>'}
</div></body></html>`;
  };

  EVD.exportEmbeddedHtml = function () {
    if (!(EVD.state.evds || []).length && !(EVD.state.testcases || []).length) {
      EVD.toast('Chưa có dữ liệu để xuất báo cáo', 'error');
      return;
    }
    const html = EVD.buildHtmlReport(true);
    EVD.downloadText(html, `EVD_Report_embedded_${EVD.state.project.code || 'project'}_${EVD.todayStamp()}.html`, 'text/html;charset=utf-8');
    EVD.toast('Đã xuất báo cáo HTML (nhúng ảnh)');
  };

  EVD.exportEvdZip = async function () {
    if (!window.JSZip) {
      EVD.toast('Thiếu thư viện JSZip (vendor/jszip.min.js)', 'error');
      return;
    }
    const evds = EVD.state.evds || [];
    if (!evds.length && !(EVD.state.testcases || []).length) {
      EVD.toast('Chưa có ảnh EVD/testcase để xuất', 'error');
      return;
    }
    const zip = new JSZip();
    for (const e of evds) {
      const path = evdRelPath(e);
      const b64 = (e.dataUrl || '').split(',')[1] || '';
      zip.file(path, b64, { base64: true, compression: 'STORE' });
    }
    zip.file('evidence-report.csv', '\ufeff' + EVD.buildEvidenceCsv());
    zip.file('testcase-progress.csv', '\ufeff' + EVD.buildTestcaseCsvText());
    const html = EVD.buildHtmlReport(false);
    zip.file('evidence-report.html', html);
    const md = EVD.buildTranslationMd ? EVD.buildTranslationMd(null) : null;
    if (md) zip.file('translations.md', md);
    zip.file('README.txt', `EVD Workbench Lite — gói xuất local\nProject: ${EVD.state.project.code || ''} ${EVD.state.project.name || ''}\nThời gian: ${new Date().toISOString()}\n\nGồm:\n- EVD/<Module>/<TC_ID>/*.png (ảnh EVD đã chú thích + watermark)\n- evidence-report.csv / evidence-report.html (mở HTML để xem ảnh theo đường dẫn tương đối)\n- testcase-progress.csv\n- translations.md (nếu có bản dịch)\n`);
    try {
      EVD.toast('Đang tạo ZIP…');
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
      EVD.downloadBlob(blob, `${EVD.state.project.code || 'PROJECT'}_EVD_${EVD.todayStamp()}.zip`);
      EVD.toast('Đã xuất ZIP EVD (ảnh + CSV + HTML)');
    } catch (e) {
      EVD.toast('Lỗi tạo ZIP: ' + e.message, 'error');
    }
  };

  // ---------- init ----------
  EVD.initEvd = function () {
    EVD.state.evds = EVD.state.evds || [];
    bindCanvasEvents();
    EVD.refreshEvdCaseSelect();
    EVD.renderEvdGallery();
    EVD.updateWatermarkPreview();
    $('#evdTcSelect').addEventListener('change', () => {
      EVD.updateWatermarkPreview();
      if (ed.baseCanvas) renderEditor();
    });
    ['#evdManualTc', '#evdManualModule', '#evdStep'].forEach((sel) => {
      const el = $(sel);
      if (el) {
        el.addEventListener('input', () => {
          EVD.updateWatermarkPreview();
          if (ed.baseCanvas) renderEditor();
        });
      }
    });
    EVD.$$('.tool-btn[data-tool]').forEach((btn) =>
      btn.addEventListener('click', () => {
        ed.tool = btn.dataset.tool;
        EVD.$$('.tool-btn').forEach((b) => b.classList.toggle('active', b === btn));
        const hint = $('#evdEditorHint');
        if (hint) {
          hint.innerHTML = `Công cụ đang chọn: <b>${esc(TOOL_LABELS[ed.tool] || ed.tool)}</b>. ${
            ed.tool === 'text' ? 'Nhập nội dung chữ rồi bấm vào ảnh để đặt chữ.' :
            ed.tool === 'number' ? 'Bấm vào ảnh để đặt số bước (tự tăng 1,2,3…).' :
            ed.tool === 'crop' ? 'Kéo chọn vùng để cắt (chú thích trước đó sẽ bị xóa).' :
            ed.tool === 'blur' ? 'Kéo chọn vùng cần che mờ.' :
            'Kéo chuột trên ảnh để vẽ.'
          }`;
        }
      }),
    );
    $('#evdTextInput').addEventListener('input', (e) => (ed.textDraft = e.target.value));
    $('#btnUndo').addEventListener('click', () => {
      if (!ed.annotations.length) {
        EVD.toast('Không còn chú thích để hoàn tác');
        return;
      }
      ed.annotations.pop();
      renderEditor();
    });
    $('#btnClearAnno').addEventListener('click', () => {
      if (!ed.annotations.length) return;
      ed.annotations = [];
      renderEditor();
      EVD.toast('Đã xóa chú thích');
    });
    $('#btnRestoreBase').addEventListener('click', () => {
      if (!ed.origCanvas) return;
      ed.baseCanvas = cloneCanvas(ed.origCanvas);
      ed.imgW = ed.origCanvas.width;
      ed.imgH = ed.origCanvas.height;
      ed.annotations = [];
      configureCanvas();
      renderEditor();
      EVD.toast('Đã khôi phục ảnh gốc');
    });
    $('#btnResetEditor').addEventListener('click', () => {
      ed.origCanvas = null;
      ed.baseCanvas = null;
      ed.annotations = [];
      ed.drag = null;
      const canvas = $('#evdCanvas');
      if (canvas) {
        canvas.hidden = true;
        canvas.width = 1;
        canvas.height = 1;
      }
      const empty = $('#canvasEmpty');
      if (empty) empty.hidden = false;
    });
    $('#btnSaveEvd').addEventListener('click', EVD.saveCurrentEvd);
    $('#btnCapture').addEventListener('click', captureScreen);
    $('#btnPickEvdImage').addEventListener('click', () => $('#evdImageInput').click());
    $('#evdImageInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        await loadImageToEditor(file);
      } catch (err) {
        EVD.toast('Lỗi mở ảnh: ' + err.message, 'error');
      }
    });
    const zipBtn = $('#btnExportZipEvdTab');
    if (zipBtn) zipBtn.addEventListener('click', EVD.exportEvdZip);
  };
})();
