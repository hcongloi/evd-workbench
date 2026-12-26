/* KenshoBento — bootstrap, navigation, settings, backup/restore */
(function () {
  const EVD = window.EVD;
  const $ = EVD.$;

  function defaultProject() {
    return {
      code: 'JPX',
      name: 'KenshoBento Project',
      template: '{ProjectCode}_{TC_ID}_{StepNo}_{YYYYMMDD}_{Seq}',
    };
  }

  EVD.state = {
    version: 1,
    project: defaultProject(),
    glossary: EVD.defaultGlossary ? EVD.defaultGlossary() : [],
    testcases: [],
    translations: {},
    evds: [],
    files: [],
    active: { tab: 'docs', docPath: null, viewMode: 'preview' },
  };
  EVD.ui = EVD.ui || {};
  EVD.ui.collapsedFolders = new Set();
  EVD.ui.selectedSheet = {};

  const saved = EVD.loadLocal && EVD.loadLocal();
  if (saved) {
    if (saved.project) Object.assign(EVD.state.project, saved.project);
    if (Array.isArray(saved.glossary) && saved.glossary.length) EVD.state.glossary = saved.glossary;
    if (Array.isArray(saved.testcases)) EVD.state.testcases = saved.testcases;
    if (saved.translations && typeof saved.translations === 'object') EVD.state.translations = saved.translations;
  }
  EVD.ensureGlossary();

  function switchTab(name) {
    EVD.state.active.tab = name;
    EVD.$$('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    EVD.$$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
    if (name === 'cases') EVD.renderTestcases();
    if (name === 'glossary') EVD.renderGlossaryTable();
    if (name === 'evd') {
      EVD.refreshEvdCaseSelect();
      EVD.renderEvdGallery();
    }
    if (name === 'data') {
      renderDataSummary();
      renderTemplatePreview();
    }
  }
  EVD.switchTab = switchTab;

  // ---------- project settings / template ----------
  function renderTemplatePreview() {
    const el = $('#templatePreview');
    if (!el) return;
    const st = EVD.state.project;
    const sample = (st.template || '')
      .replaceAll('{ProjectCode}', st.code || 'PROJECT')
      .replaceAll('{Module}', 'Login')
      .replaceAll('{TC_ID}', 'TC_UT_001')
      .replaceAll('{StepNo}', '02')
      .replaceAll('{Step}', '2')
      .replaceAll('{YYYYMMDD}', EVD.todayStamp())
      .replaceAll('{Seq}', '01');
    el.textContent = 'Ví dụ: ' + EVD.sanitizeFilename(sample) + '.png';
  }

  function syncProjectInputs() {
    const st = EVD.state.project;
    const setVal = (sel, val) => {
      const el = $(sel);
      if (el && document.activeElement !== el) el.value = val;
    };
    setVal('#projectCode', st.code || '');
    setVal('#setProjectCode', st.code || '');
    setVal('#setProjectName', st.name || '');
    setVal('#setTemplate', st.template || '');
    renderTemplatePreview();
  }
  EVD.syncProjectInputs = syncProjectInputs;

  function bindProjectSetting(sel, key) {
    const el = $(sel);
    if (!el) return;
    const saveDebounced = EVD.debounce(() => EVD.saveLocal(), 400);
    el.addEventListener('input', () => {
      let v = el.value;
      if (key !== 'template') v = v.trim();
      EVD.state.project[key] = v;
      syncProjectInputs();
      saveDebounced();
      if (EVD.onProjectChanged) EVD.onProjectChanged();
    });
  }

  // ---------- data tab ----------
  function renderDataSummary() {
    const el = $('#dataSummary');
    if (!el) return;
    const st = EVD.state;
    const transDocs = Object.values(st.translations || {});
    const transBlocks = transDocs.reduce((s, d) => s + ((d.blocks || []).length), 0);
    const translatedBlocks = transDocs.reduce((s, d) => s + ((d.blocks || []).filter((b) => (b.translation || '').trim()).length), 0);
    const rows = [
      ['File đã nạp', (st.files || []).length],
      ['Testcase', (st.testcases || []).length],
      ['Ảnh EVD', (st.evds || []).length],
      ['Glossary', (st.glossary || []).length + ' thuật ngữ'],
      ['Tài liệu đã mở dịch', transDocs.length + ' file · ' + translatedBlocks + '/' + transBlocks + ' đoạn có bản dịch'],
    ];
    el.innerHTML = rows.map(([k, v]) => `<div class="sum-item">${EVD.esc(k)}: <b>${EVD.esc(String(v))}</b></div>`).join('');
  }
  EVD.updateDataSummary = renderDataSummary;

  function resetViewerUI() {
    const empty = $('#viewerEmpty');
    const prev = $('#viewerPreview');
    const trans = $('#viewerTranslate');
    if (empty) empty.hidden = false;
    if (prev) {
      prev.hidden = true;
      prev.innerHTML = '';
    }
    if (trans) trans.hidden = true;
    const sw = $('#viewModeSwitch');
    if (sw) sw.hidden = true;
    const title = $('#docTitle');
    if (title) title.textContent = 'Chọn một file để xem';
    const meta = $('#docMeta');
    if (meta) meta.textContent = '—';
  }

  function exportBackup() {
    const st = EVD.state;
    const payload = {
      app: 'kenshobento',
      version: 1,
      exportedAt: new Date().toISOString(),
      project: st.project,
      glossary: st.glossary,
      testcases: st.testcases,
      translations: st.translations,
      evds: st.evds || [],
    };
    EVD.downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }), `EVD_backup_${st.project.code || 'project'}_${EVD.todayStamp()}.json`);
    EVD.toast('Đã xuất bản sao lưu JSON (gồm ảnh EVD base64)');
  }

  function importBackupFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || '{}').replace(/^\ufeff/, ''));
        if (!data || !['evd-workbench-lite', 'kenshobento'].includes(data.app)) throw new Error('Không đúng định dạng backup KenshoBento');
        if (data.project) EVD.state.project = Object.assign(defaultProject(), data.project);
        EVD.state.glossary = Array.isArray(data.glossary) && data.glossary.length ? data.glossary : EVD.defaultGlossary();
        EVD.state.testcases = Array.isArray(data.testcases) ? data.testcases : [];
        EVD.state.translations = data.translations && typeof data.translations === 'object' ? data.translations : {};
        EVD.state.evds = Array.isArray(data.evds) ? data.evds : [];
        EVD.saveLocal();
        syncProjectInputs();
        EVD.renderGlossaryTable();
        EVD.renderTestcases();
        EVD.refreshEvdCaseSelect();
        EVD.renderEvdGallery();
        renderDataSummary();
        if (EVD.onProjectChanged) EVD.onProjectChanged();
        if (EVD.refreshTranslationIfAny) EVD.refreshTranslationIfAny();
        EVD.toast(`Đã nhập bản sao lưu: ${EVD.state.testcases.length} testcase, ${EVD.state.evds.length} ảnh EVD`);
      } catch (e) {
        EVD.toast('Lỗi nhập backup: ' + e.message, 'error');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function wipeAll() {
    EVD.confirm('Xóa toàn bộ dữ liệu phiên (file đã nạp, testcase, ảnh EVD, bản dịch) và dữ liệu localStorage trên trình duyệt này? Không thể hoàn tác.', () => {
      try {
        localStorage.removeItem(EVD.STORAGE_KEY);
      } catch (e) {}
      EVD.state.project = defaultProject();
      EVD.state.glossary = EVD.defaultGlossary();
      EVD.state.testcases = [];
      EVD.state.translations = {};
      EVD.state.evds = [];
      EVD.state.files = [];
      EVD.state.active.docPath = null;
      EVD.state.active.viewMode = 'preview';
      EVD.ui.collapsedFolders = new Set();
      EVD.ui.selectedSheet = {};
      const resetBtn = $('#btnResetEditor');
      if (resetBtn) resetBtn.click();
      resetViewerUI();
      EVD.renderFileTree();
      EVD.renderGlossaryTable();
      EVD.renderTestcases();
      EVD.refreshEvdCaseSelect();
      EVD.renderEvdGallery();
      syncProjectInputs();
      renderDataSummary();
      EVD.toast('Đã xóa dữ liệu phiên và local');
    }, 'Xóa hết');
  }
  EVD.wipeAll = wipeAll;

  // ---------- init ----------
  function init() {
    // tabs
    EVD.$$('.tab-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

    // project settings
    bindProjectSetting('#projectCode', 'code');
    bindProjectSetting('#setProjectCode', 'code');
    bindProjectSetting('#setProjectName', 'name');
    bindProjectSetting('#setTemplate', 'template');
    syncProjectInputs();

    // modules
    EVD.initDocs();
    EVD.initGlossary();
    EVD.initTestcases();
    EVD.initEvd();

    // data tab exports
    const bind = (sel, fn) => {
      const el = $(sel);
      if (el) el.addEventListener('click', fn);
    };
    bind('#btnExportZip', EVD.exportEvdZip);
    bind('#btnExportCasesCsv2', EVD.exportTestcasesCsv);
    bind('#btnExportReportHtml', EVD.exportEmbeddedHtml);
    bind('#btnExportTranslations', () => EVD.exportTranslationsMd());
    bind('#btnExportBackup', exportBackup);
    bind('#btnImportBackup', () => $('#backupInput').click());
    bind('#btnWipe', wipeAll);
    $('#backupInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) importBackupFile(f);
    });

    renderDataSummary();
    renderTemplatePreview();
    EVD.saveLocal();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
