/* EVD Workbench Lite — utilities (offline, no network APIs) */
(function () {
  const EVD = (window.EVD = window.EVD || {});

  EVD.$ = (sel, root) => (root || document).querySelector(sel);
  EVD.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  EVD.el = function (tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'dataset' && typeof v === 'object') Object.assign(node.dataset, v);
        else if (v === true) node.setAttribute(k, '');
        else node.setAttribute(k, String(v));
      }
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  };

  EVD.esc = (s) =>
    String(s ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');

  EVD.uid = () => 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

  EVD.pad2 = (n) => String(n).padStart(2, '0');

  EVD.todayStamp = () => {
    const d = new Date();
    return `${d.getFullYear()}${EVD.pad2(d.getMonth() + 1)}${EVD.pad2(d.getDate())}`;
  };
  EVD.todayDate = () => {
    const d = new Date();
    return `${d.getFullYear()}-${EVD.pad2(d.getMonth() + 1)}-${EVD.pad2(d.getDate())}`;
  };

  EVD.formatBytes = (n) => {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(2)} MB`;
  };

  EVD.debounce = (fn, ms) => {
    let t;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  };

  EVD.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  EVD.sanitizeFilename = (name) =>
    String(name ?? '')
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '') || 'file';

  EVD.sanitizePathPart = (part) => {
    const s = EVD.sanitizeFilename(part);
    return s === '.' || s === '..' ? '_' : s || 'UNKNOWN';
  };

  EVD.extOf = (name) => {
    const m = String(name).toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  };

  /** Đọc text từ file: thử UTF-8 strict, nếu lỗi thử Shift-JIS (phổ biến với dự án Nhật). */
  EVD.smartReadText = async function (file) {
    const buf = await file.arrayBuffer();
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch (_) {
      // bỏ BOM nếu có rồi thử shift_jis
      try {
        return new TextDecoder('shift_jis', { fatal: false }).decode(buf);
      } catch (e) {
        return new TextDecoder('utf-8').decode(buf);
      }
    }
  };

  EVD.csvEscape = (v) => {
    const s = String(v ?? '');
    if (/[",\r\n]/.test(s)) return '"' + s.replaceAll('"', '""') + '"';
    return s;
  };

  EVD.toCsv = (rows) => rows.map((r) => r.map(EVD.csvEscape).join(',')).join('\r\n');

  EVD.downloadBlob = function (blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1500);
  };
  EVD.downloadText = (text, filename, mime) => {
    EVD.downloadBlob(new Blob(['\ufeff', text], { type: mime || 'text/plain;charset=utf-8' }), filename);
  };

  EVD.dataUrlToUint8 = function (dataUrl) {
    const base64 = dataUrl.split(',')[1] || '';
    const bin = atob(base64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  };

  // ---------- toast ----------
  let toastTimer;
  EVD.toast = function (msg, type) {
    const t = EVD.$('#toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast show' + (type === 'error' ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.className = 'toast';
    }, 3200);
  };

  // ---------- modal ----------
  EVD.openModal = function ({ title, content, actions, width }) {
    const root = EVD.$('#modalRoot');
    root.innerHTML = '';
    const close = () => EVD.closeModal();
    const head = EVD.el('div', { class: 'modal-head' }, EVD.el('h2', { text: title }), EVD.el('button', { type: 'button', class: 'modal-close', text: '×', onClick: close, 'aria-label': 'Đóng' }));
    const body = EVD.el('div', { class: 'modal-body' });
    if (typeof content === 'string') body.innerHTML = content;
    else if (content instanceof Node) body.appendChild(content);
    const foot = EVD.el('div', { class: 'modal-actions' });
    (actions || []).forEach((a) => {
      foot.appendChild(
        EVD.el('button', {
          type: 'button',
          class: 'btn ' + (a.class || 'btn-ghost'),
          text: a.label,
          onClick: () => {
            const r = a.onClick ? a.onClick() : undefined;
            if (a.close !== false && r !== false) close();
          },
        }),
      );
    });
    const box = EVD.el('div', { class: 'modal-box', style: width ? { width } : null }, head, body, foot);
    root.appendChild(box);
    root.hidden = false;
  };
  EVD.closeModal = function () {
    const root = EVD.$('#modalRoot');
    if (!root) return;
    root.hidden = true;
    root.innerHTML = '';
  };
  EVD.confirm = function (message, onYes, yesLabel) {
    EVD.openModal({
      title: 'Xác nhận',
      content: EVD.el('p', { class: 'modal-confirm-text', text: message }),
      actions: [
        { label: 'Hủy', class: 'btn-ghost' },
        { label: yesLabel || 'Đồng ý', class: 'btn-danger', onClick: onYes },
      ],
      width: '460px',
    });
  };

  // ---------- persisted local state ----------
  EVD.STORAGE_KEY = 'evd_lite_v1';
  EVD.saveLocal = function () {
    const st = EVD.state;
    if (!st) return;
    try {
      const data = {
        version: 1,
        project: st.project,
        glossary: st.glossary,
        testcases: st.testcases,
        translations: st.translations,
      };
      localStorage.setItem(EVD.STORAGE_KEY, JSON.stringify(data));
      const badge = EVD.$('#saveBadge');
      if (badge) {
        const now = new Date();
        badge.textContent = `đã lưu local ${EVD.pad2(now.getHours())}:${EVD.pad2(now.getMinutes())}`;
      }
    } catch (e) {
      console.warn('saveLocal failed', e);
    }
  };
  EVD.loadLocal = function () {
    try {
      const raw = localStorage.getItem(EVD.STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  };

  EVD.STATUS = {
    chua_doc: 'Chưa đọc',
    dang_test: 'Đang test',
    pass: 'Pass',
    fail: 'Fail',
    blocked: 'Blocked',
  };
})();
