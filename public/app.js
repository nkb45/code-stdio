(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const state = {
    files: new Map(), directories: new Set(['', 'src']),
    models: new Map(), handles: new Map(), tabs: [], activePath: null,
    dirty: new Set(), expanded: new Set(['']), selectedPath: null,
    theme: 'dark', fontSize: 14, tabSize: 4, standard: 'c++17', compiler: 'g++',
    panel: 'terminal', panelVisible: true, sidebarVisible: true,
    currentView: 'explorer', running: false, currentJobId: null,
    quickIndex: 0, commandIndex: 0, monacoReady: false, editor: null,
    fallback: false, lastOutput: '', searchDecorations: [], secondaryEditor: null, persistenceTimer: null
  };

  const seedFiles = [
    ['main.cpp', '#include <iostream>\n#include <vector>\n#include <string>\n\nint main() {\n    std::ios::sync_with_stdio(false);\n    std::cin.tie(nullptr);\n\n    std::cout << "Hello, C++!" << \'\\n\';\n    return 0;\n}\n'],
    ['README.md', '# C++ Studio\n\nVS Code風のブラウザーIDEです。\n\n- `main.cpp` を編集して **実行** または `F5`\n- `Ctrl + Shift + B` でビルドのみ\n- 標準入力が必要なプログラムは、ターミナル欄に入力してから実行\n- `Ctrl + S` でソースを保存\n\nコンパイルにはサーバー側の `g++` が使われます。\n'],
    ['input.txt', '']
  ];
  seedFiles.forEach(([name, content]) => state.files.set(name, { content, language: languageFor(name) }));

  function restoreWorkspace() {
    try {
      const saved = JSON.parse(localStorage.getItem('cpp-studio-workspace') || 'null');
      if (!saved || !saved.files || typeof saved.files !== 'object') return;
      state.files.clear();
      Object.entries(saved.files).forEach(([path, value]) => { if (typeof path === 'string' && value && typeof value.content === 'string') state.files.set(path, { content: value.content, language: languageFor(path) }); });
      if (!state.files.size) seedFiles.forEach(([name, content]) => state.files.set(name, { content, language: languageFor(name) }));
      state.directories = new Set(Array.isArray(saved.directories) ? saved.directories.filter(v => typeof v === 'string') : ['', 'src']);
      state.expanded = new Set(Array.isArray(saved.expanded) ? saved.expanded : ['']);
      if (['dark', 'light'].includes(saved.theme)) state.theme = saved.theme;
      if ([10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28].includes(saved.fontSize)) state.fontSize = saved.fontSize;
      if ([2,4,8].includes(saved.tabSize)) state.tabSize = saved.tabSize;
      if (['c++17','c++20','c++23'].includes(saved.standard)) state.standard = saved.standard;
    } catch {}
  }
  function persistWorkspace() {
    clearTimeout(state.persistenceTimer);
    state.persistenceTimer = setTimeout(() => {
      try { localStorage.setItem('cpp-studio-workspace', JSON.stringify({ files: Object.fromEntries(state.files), directories: [...state.directories], expanded: [...state.expanded], theme: state.theme, fontSize: state.fontSize, tabSize: state.tabSize, standard: state.standard })); } catch { /* storage may be unavailable or full */ }
    }, 250);
  }

  function languageFor(filePath) {
    const ext = filePath.split('.').pop().toLowerCase();
    return ({ cpp: 'cpp', cc: 'cpp', cxx: 'cpp', c: 'c', h: 'cpp', hpp: 'cpp', md: 'markdown', json: 'json', txt: 'plaintext' })[ext] || 'plaintext';
  }
  function basename(path) { return path.split('/').pop(); }
  function dirname(path) { return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''; }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  }
  function toast(message, type = '') {
    const el = document.createElement('div'); el.className = `toast ${type}`; el.textContent = message;
    $('toastRegion').appendChild(el); setTimeout(() => el.remove(), 3100);
  }
  function setServerStatus(ok, message) {
    $('serverStatus').innerHTML = `<i class="status-dot" style="background:${ok ? '#9fe29c' : '#f48771'}"></i> ${escapeHtml(message)}`;
  }
  function setPanel(name) {
    state.panel = name;
    document.querySelectorAll('.panel-tab').forEach(btn => btn.classList.toggle('active', btn.dataset.panel === name));
    ['terminal', 'output', 'problems', 'debug'].forEach(key => $(`${key}Panel`).classList.toggle('hidden', key !== name));
    if (!state.panelVisible) togglePanel(true);
  }
  function togglePanel(show) {
    state.panelVisible = typeof show === 'boolean' ? show : !state.panelVisible;
    $('panel').classList.toggle('hidden', !state.panelVisible);
    if (!state.panelVisible) $('panel').style.display = 'none'; else $('panel').style.display = 'flex';
  }
  function toggleSidebar(show) {
    state.sidebarVisible = typeof show === 'boolean' ? show : !state.sidebarVisible;
    $('sidebar').style.display = state.sidebarVisible ? 'flex' : 'none';
  }
  function appendTerminal(text, className = '') {
    const line = document.createElement('div'); line.className = className || 'terminal-pre'; line.textContent = text;
    $('terminalOutput').appendChild(line); $('terminalPanel').scrollTop = $('terminalPanel').scrollHeight;
  }
  function terminalCommand(command) {
    const line = document.createElement('div'); line.className = 'terminal-entry';
    line.innerHTML = `<span class="terminal-prompt">›</span> <span class="terminal-command">${escapeHtml(command)}</span>`;
    $('terminalOutput').appendChild(line);
    const cmd = command.trim().toLowerCase();
    if (!cmd) return;
    if (cmd === 'help') {
      appendTerminal('利用できるコマンド: help, clear, cls, run, build, files, theme', 'terminal-info');
    } else if (cmd === 'clear' || cmd === 'cls') {
      $('terminalOutput').innerHTML = '';
    } else if (cmd === 'run') runCode(true);
    else if (cmd === 'build') runCode(false);
    else if (cmd === 'files') appendTerminal([...state.files.keys()].join('\n') || '(empty)', 'terminal-info');
    else if (cmd === 'theme') toggleTheme();
    else appendTerminal(`'${command}' はこのIDEの組み込みコマンドではありません。help を入力してください。`, 'terminal-error');
    $('terminalPanel').scrollTop = $('terminalPanel').scrollHeight;
  }

  function getContent(filePath) {
    const model = state.models.get(filePath);
    return model && !model.isDisposed() ? model.getValue() : (state.files.get(filePath)?.content || '');
  }
  function markDirty(filePath, dirty) {
    if (dirty) state.dirty.add(filePath); else state.dirty.delete(filePath);
    renderTabs(); renderTree(); persistWorkspace();
  }
  function updateActiveContent() {
    if (!state.activePath) return;
    const current = state.files.get(state.activePath);
    if (current && state.models.has(state.activePath)) current.content = state.models.get(state.activePath).getValue();
    if (state.fallback && state.activePath) state.files.get(state.activePath).content = $('fallbackCode').value;
    persistWorkspace();
  }
  function openFile(filePath) {
    if (!state.files.has(filePath)) return;
    updateActiveContent();
    state.activePath = filePath; state.selectedPath = filePath;
    if (!state.tabs.includes(filePath)) state.tabs.push(filePath);
    if (state.monacoReady) {
      let model = state.models.get(filePath);
      if (!model || model.isDisposed()) {
        model = monaco.editor.createModel(state.files.get(filePath).content, languageFor(filePath), monaco.Uri.parse('file:///' + encodeURI(filePath).replace(/#/g, '%23')));
        state.models.set(filePath, model);
        model.onDidChangeContent(() => {
          state.files.get(filePath).content = model.getValue();
          markDirty(filePath, true);
          updateCursor();
          if (state.activePath === filePath) updateWatermark();
        });
      }
      state.editor.setModel(model);
      if (state.secondaryEditor) state.secondaryEditor.setModel(model);
      state.fallback = false;
      $('editor').classList.remove('hidden'); $('editorFallback').classList.add('hidden');
    } else if (state.fallback) {
      $('fallbackCode').value = state.files.get(filePath).content;
    }
    renderTabs(); renderTree(); updateBreadcrumb(); updateWatermark(); updateCursor();
    $('explorerHint').style.display = state.files.size ? 'none' : 'block';
  }
  function closeTab(filePath) {
    if (state.dirty.has(filePath) && !confirm(`${basename(filePath)} に未保存の変更があります。閉じますか？`)) return;
    const idx = state.tabs.indexOf(filePath); if (idx >= 0) state.tabs.splice(idx, 1);
    state.dirty.delete(filePath);
    const model = state.models.get(filePath); if (model) { model.dispose(); state.models.delete(filePath); }
    if (state.activePath === filePath) {
      state.activePath = null;
      if (state.tabs.length) openFile(state.tabs[Math.max(0, idx - 1)]);
      else { if (state.editor) state.editor.setModel(null); $('fallbackCode').value = ''; updateBreadcrumb(); updateWatermark(); renderTabs(); }
    } else renderTabs();
  }
  function updateWatermark() {
    $('editorWatermark').style.display = state.activePath ? 'none' : 'block';
  }
  function updateBreadcrumb() {
    const path = state.activePath;
    $('breadcrumb').innerHTML = path ? `<span>workspace</span><span>›</span>${(dirname(path) ? `<span>${escapeHtml(dirname(path))}</span><span>›</span>` : '')}<span class="crumb-file">${escapeHtml(basename(path))}</span><span>›</span><span>◇</span>` : '<span>workspace</span><span>›</span><span>ファイルを開いてください</span>';
    $('languageStatus').textContent = path ? languageFor(path).toUpperCase() : 'C++';
  }
  function renderTabs() {
    $('tabs').innerHTML = '';
    state.tabs.forEach(path => {
      const tab = document.createElement('div'); tab.className = `tab ${path === state.activePath ? 'active' : ''}`;
      tab.innerHTML = `<span class="tab-file-icon">${languageFor(path) === 'cpp' ? '◆' : '▤'}</span><span class="tab-name">${escapeHtml(basename(path))}</span>${state.dirty.has(path) ? '<span class="tab-dirty">●</span>' : ''}<button class="tab-close" title="閉じる">×</button>`;
      tab.addEventListener('click', event => { if (!event.target.closest('.tab-close')) openFile(path); });
      tab.querySelector('.tab-close').addEventListener('click', event => { event.stopPropagation(); closeTab(path); });
      $('tabs').appendChild(tab);
    });
  }
  function sortedChildren(dir) {
    const dirs = [...state.directories].filter(d => d && dirname(d) === dir).sort();
    const files = [...state.files.keys()].filter(f => dirname(f) === dir).sort();
    return [...dirs.map(path => ({ path, dir: true })), ...files.map(path => ({ path, dir: false }))];
  }
  function renderTree() {
    const root = $('fileTree'); root.innerHTML = '';
    function addDir(dir, depth) {
      const items = sortedChildren(dir);
      items.forEach(item => {
        const row = document.createElement('div'); row.className = `tree-row ${state.selectedPath === item.path && !item.dir ? 'selected' : ''}`;
        row.style.paddingLeft = `${8 + depth * 14}px`;
        const expanded = state.expanded.has(item.path);
        row.innerHTML = `<span class="tree-chevron">${item.dir ? (expanded ? '⌄' : '›') : ''}</span><span class="tree-icon ${item.dir ? 'folder' : ''}">${item.dir ? (expanded ? '📂' : '📁') : (languageFor(item.path) === 'cpp' ? '◆' : '▤')}</span><span class="tree-name">${escapeHtml(basename(item.path))}</span>${state.dirty.has(item.path) ? '<span class="tree-modified">●</span>' : ''}`;
        row.addEventListener('click', () => {
          if (item.dir) { if (expanded) state.expanded.delete(item.path); else state.expanded.add(item.path); renderTree(); }
          else openFile(item.path);
        });
        row.addEventListener('contextmenu', event => { event.preventDefault(); showContextMenu(event.clientX, event.clientY, item.path, item.dir); });
        root.appendChild(row);
        if (item.dir && expanded) addDir(item.path, depth + 1);
      });
    }
    addDir('', 0);
  }

  async function saveFile(saveAs = false) {
    if (!state.activePath) { toast('保存するファイルがありません。'); return; }
    updateActiveContent();
    const filePath = state.activePath;
    const content = getContent(filePath);
    const existingHandle = state.handles.get(filePath);
    try {
      if (existingHandle && !saveAs) {
        const writable = await existingHandle.createWritable(); await writable.write(content); await writable.close();
      } else if ('showSaveFilePicker' in window) {
        const handle = await window.showSaveFilePicker({ suggestedName: basename(filePath), types: [{ description: 'C++ source', accept: { 'text/plain': ['.cpp', '.cc', '.cxx', '.h', '.hpp', '.txt', '.md'] } }] });
        const writable = await handle.createWritable(); await writable.write(content); await writable.close();
        state.handles.set(filePath, handle);
      } else {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = basename(filePath); a.click(); URL.revokeObjectURL(url);
      }
      markDirty(filePath, false); toast(`${basename(filePath)} を保存しました。`, 'success');
    } catch (error) {
      if (error.name !== 'AbortError') toast(`保存できませんでした: ${error.message}`, 'error');
    }
  }
  function createFile(path) {
    path = path.trim().replace(/^\/+|\/+$/g, '');
    if (!path || state.files.has(path) || state.directories.has(path)) { toast('ファイル名が空か、すでに存在します。', 'error'); return; }
    const dir = dirname(path); if (dir) { let current = ''; dir.split('/').forEach(part => { current = current ? current + '/' + part : part; state.directories.add(current); }); }
    state.files.set(path, { content: '', language: languageFor(path) }); openFile(path); renderTree(); persistWorkspace(); toast(`${basename(path)} を作成しました。`, 'success');
  }
  function createFolder(path) {
    path = path.trim().replace(/^\/+|\/+$/g, '');
    if (!path || state.directories.has(path) || state.files.has(path)) { toast('フォルダー名が空か、すでに存在します。', 'error'); return; }
    let current = ''; path.split('/').forEach(part => { current = current ? current + '/' + part : part; state.directories.add(current); });
    state.expanded.add(dirname(path)); renderTree(); persistWorkspace(); toast(`${basename(path)} フォルダーを作成しました。`, 'success');
  }
  function renamePath(oldPath, isDir) {
    const nextName = prompt('新しい名前を入力してください', basename(oldPath)); if (!nextName || nextName === basename(oldPath)) return;
    const newPath = dirname(oldPath) ? `${dirname(oldPath)}/${nextName}` : nextName;
    if (state.files.has(newPath) || state.directories.has(newPath)) { toast('同名のファイルまたはフォルダーがあります。', 'error'); return; }
    if (isDir) {
      const affectedFiles = [...state.files.keys()].filter(f => f.startsWith(oldPath + '/'));
      const affectedDirs = [...state.directories].filter(d => d === oldPath || d.startsWith(oldPath + '/'));
      affectedFiles.forEach(f => { const value = state.files.get(f); state.files.delete(f); state.files.set(newPath + f.slice(oldPath.length), value); });
      affectedDirs.forEach(d => { state.directories.delete(d); state.directories.add(newPath + d.slice(oldPath.length)); });
      const remap = value => value === oldPath || value.startsWith(oldPath + '/') ? newPath + value.slice(oldPath.length) : value;
      state.tabs = state.tabs.map(remap); state.dirty = new Set([...state.dirty].map(remap));
      if (state.activePath) state.activePath = remap(state.activePath);
      if (state.selectedPath) state.selectedPath = remap(state.selectedPath);
      affectedFiles.forEach(f => { const model = state.models.get(f); if (model) model.dispose(); state.models.delete(f); });
    } else {
      const value = state.files.get(oldPath); if (!value) return;
      state.files.delete(oldPath); state.files.set(newPath, value);
      if (state.tabs.includes(oldPath)) state.tabs[state.tabs.indexOf(oldPath)] = newPath;
      if (state.dirty.has(oldPath)) { state.dirty.delete(oldPath); state.dirty.add(newPath); }
      if (state.activePath === oldPath) state.activePath = newPath;
      if (state.selectedPath === oldPath) state.selectedPath = newPath;
      const model = state.models.get(oldPath); if (model) { model.dispose(); state.models.delete(oldPath); }
    }
    persistWorkspace(); renderTree(); renderTabs(); if (state.activePath) openFile(state.activePath);
  }
  function deletePath(path, isDir) {
    if (!confirm(`${basename(path)} を削除しますか？`)) return;
    const files = isDir ? [...state.files.keys()].filter(f => f === path || f.startsWith(path + '/')) : [path];
    files.forEach(file => { state.files.delete(file); state.dirty.delete(file); const model = state.models.get(file); if (model) model.dispose(); state.models.delete(file); state.tabs = state.tabs.filter(t => t !== file); if (state.activePath === file) state.activePath = null; });
    if (isDir) [...state.directories].filter(d => d === path || d.startsWith(path + '/')).forEach(d => state.directories.delete(d));
    persistWorkspace(); renderTree(); renderTabs(); if (!state.activePath && state.tabs.length) openFile(state.tabs[0]); else if (!state.activePath) { state.editor?.setModel(null); updateWatermark(); updateBreadcrumb(); }
  }
  function openLocalFiles(fileList) {
    [...fileList].forEach(file => {
      const reader = new FileReader(); reader.onload = () => { const name = file.name; state.files.set(name, { content: String(reader.result), language: languageFor(name) }); openFile(name); renderTree(); };
      reader.readAsText(file);
    });
  }

  async function checkHealth() {
    try {
      const response = await fetch('/api/health'); const data = await response.json();
      if (!response.ok || !data.ok) throw new Error('server offline');
      state.compiler = data.compiler || 'g++';
      setServerStatus(true, `C++コンパイラ接続済み · ${data.activeJobs}/${data.maxConcurrent}`);
    } catch { setServerStatus(false, 'サーバー未接続'); }
  }
  function renderOutput(result, mode) {
    const title = mode === 'run' ? '実行結果' : 'ビルド結果';
    let text = `${title}: ${result.message || (result.ok ? '成功' : '失敗')}\n`;
    if (result.compileOutput) text += `\n[コンパイラ]\n${result.compileOutput}\n`;
    if (mode === 'run') {
      if (result.stdout) text += `\n[標準出力]\n${result.stdout}\n`;
      if (result.stderr) text += `\n[標準エラー]\n${result.stderr}\n`;
      if (result.exitCode !== undefined && result.exitCode !== null) text += `\n終了コード: ${result.exitCode}\n`;
    }
    state.lastOutput = text;
    $('outputPanel').innerHTML = `<div class="terminal-pre">${escapeHtml(text)}</div>`;
    $('problemsPanel').innerHTML = '';
    const diagnostics = (result.compileOutput || '').split('\n').filter(line => /:\d+:\d+: (fatal )?(error|warning):/.test(line));
    diagnostics.forEach(line => { const div = document.createElement('div'); div.className = 'terminal-pre'; div.textContent = line; $('problemsPanel').appendChild(div); });
    if (!diagnostics.length) $('problemsPanel').innerHTML = '<div class="empty-panel">問題はありません。</div>';
    $('problemsStatus').textContent = `× ${diagnostics.filter(d => d.includes('error:')).length}　⚠ ${diagnostics.filter(d => d.includes('warning:')).length}`;
    appendTerminal(`[${new Date().toLocaleTimeString()}] ${title}: ${result.message}`, result.ok ? 'terminal-success' : (result.phase === 'compile' || result.phase === 'run' ? 'terminal-error' : 'terminal-info'));
    if (result.compileOutput) appendTerminal(result.compileOutput, 'terminal-pre');
    if (mode === 'run' && result.stdout) appendTerminal(result.stdout, 'terminal-pre');
    if (mode === 'run' && result.stderr) appendTerminal(result.stderr, 'terminal-error');
    setPanel('terminal');
  }
  async function runCode(shouldRun = true) {
    if (state.running) { toast('すでに処理を実行中です。'); return; }
    if (!state.activePath) { toast('先に main.cpp などのソースファイルを開いてください。', 'error'); return; }
    updateActiveContent();
    const code = getContent(state.activePath);
    const stdin = getContent('input.txt');
    const jobId = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, '') : `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    state.currentJobId = jobId; state.running = true;
    $('runBtn').disabled = true; $('compileBtn').disabled = true; $('stopBtn').disabled = false;
    togglePanel(true); setPanel('terminal');
    appendTerminal(`$ ${state.compiler} -std=${state.standard} ${shouldRun ? 'main.cpp && ./program' : 'main.cpp -o program'}`, 'terminal-command');
    appendTerminal(shouldRun ? 'コンパイル中、実行しています…' : 'コンパイル中…', 'terminal-muted');
    try {
      const response = await fetch(shouldRun ? '/api/run' : '/api/compile', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, stdin, standard: state.standard, jobId })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || `HTTP ${response.status}`);
      if (result.phase === 'stopped') appendTerminal(result.message, 'terminal-info');
      else renderOutput(result, shouldRun ? 'run' : 'compile');
      if (result.ok) toast(shouldRun ? '実行が完了しました。' : 'ビルドに成功しました。', 'success');
      else if (result.phase !== 'stopped') toast(result.message || '処理に失敗しました。', 'error');
    } catch (error) {
      appendTerminal(`接続エラー: ${error.message}`, 'terminal-error');
      toast(`コンパイルサーバーに接続できません: ${error.message}`, 'error');
      setServerStatus(false, 'サーバー未接続');
    } finally {
      state.running = false; state.currentJobId = null;
      $('runBtn').disabled = false; $('compileBtn').disabled = false; $('stopBtn').disabled = true;
      checkHealth();
    }
  }
  async function stopRun() {
    if (!state.running || !state.currentJobId) return;
    const jobId = state.currentJobId;
    try { await fetch('/api/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId }) }); } catch {}
    appendTerminal('停止要求を送信しました。', 'terminal-info');
  }

  function updateCursor() {
    if (state.editor && state.monacoReady) {
      const pos = state.editor.getPosition(); if (pos) $('cursorStatus').textContent = `行 ${pos.lineNumber}, 列 ${pos.column}`;
    } else if (state.fallback) $('cursorStatus').textContent = '簡易エディター';
  }
  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.body.classList.toggle('theme-dark', state.theme === 'dark');
    document.body.classList.toggle('theme-light', state.theme === 'light');
    if (state.monacoReady) monaco.editor.setTheme(state.theme === 'dark' ? 'vs-dark' : 'vs');
    $('themeStatus').textContent = state.theme === 'dark' ? '◐ Dark' : '☼ Light'; persistWorkspace();
  }
  function changeFontSize(delta) {
    state.fontSize = Math.min(28, Math.max(10, state.fontSize + delta));
    state.editor?.updateOptions({ fontSize: state.fontSize });
    $('fallbackCode').style.fontSize = `${state.fontSize}px`;
    toast(`フォントサイズ: ${state.fontSize}px`);
  }
  function showModal(title, content, onSave) {
    $('modalContent').innerHTML = `<h2>${escapeHtml(title)}</h2>${content}<div class="modal-actions"><button id="modalCancel">キャンセル</button><button id="modalSave" class="primary">適用</button></div>`;
    $('modalOverlay').classList.remove('hidden');
    $('modalCancel').onclick = () => $('modalOverlay').classList.add('hidden');
    $('modalSave').onclick = () => { onSave?.(); $('modalOverlay').classList.add('hidden'); };
  }
  function openSettings() {
    showModal('設定', `
      <label class="modal-row"><span>カラーテーマ</span><select id="settingTheme"><option value="dark" ${state.theme === 'dark' ? 'selected' : ''}>Dark (Visual Studio Dark)</option><option value="light" ${state.theme === 'light' ? 'selected' : ''}>Light</option></select></label>
      <label class="modal-row"><span>エディターフォントサイズ</span><input id="settingFont" type="number" min="10" max="28" value="${state.fontSize}" /></label>
      <label class="modal-row"><span>タブ幅</span><select id="settingTab"><option value="2" ${state.tabSize === 2 ? 'selected' : ''}>2 スペース</option><option value="4" ${state.tabSize === 4 ? 'selected' : ''}>4 スペース</option><option value="8" ${state.tabSize === 8 ? 'selected' : ''}>8 スペース</option></select></label>
      <label class="modal-row"><span>C++ 標準</span><select id="settingStandard"><option>c++17</option><option ${state.standard === 'c++20' ? 'selected' : ''}>c++20</option><option ${state.standard === 'c++23' ? 'selected' : ''}>c++23</option></select></label>
      <p class="modal-note">設定はこのブラウザーの現在のセッションに適用されます。</p>
    `, () => {
      const theme = $('settingTheme').value; if (theme !== state.theme) toggleTheme();
      state.fontSize = Math.min(28, Math.max(10, Number($('settingFont').value) || 14));
      state.tabSize = Number($('settingTab').value); state.standard = $('settingStandard').value;
      state.editor?.updateOptions({ fontSize: state.fontSize, tabSize: state.tabSize, insertSpaces: true });
      $('fallbackCode').style.fontSize = `${state.fontSize}px`; $('indentStatus').textContent = `スペース: ${state.tabSize}`;
      persistWorkspace(); toast('設定を更新しました。', 'success');
    });
  }

  const commands = [
    ['ファイル: 新しいファイル', 'newFile'], ['ファイル: ファイルを開く', 'openFile'], ['ファイル: 保存', 'save'],
    ['ファイル: 名前を付けて保存', 'saveAs'], ['エクスプローラー: 表示', 'explorer'], ['検索: 表示', 'search'],
    ['表示: サイドバーの切り替え', 'toggleSidebar'], ['表示: パネルの切り替え', 'togglePanel'],
    ['表示: テーマの切り替え', 'theme'], ['設定: 設定を開く', 'settings'],
    ['実行: C++ を実行', 'run'], ['ビルド: C++ をビルド', 'build'], ['ターミナル: クリア', 'clearTerminal'],
    ['エディター: フォントサイズを大きくする', 'fontUp'], ['エディター: フォントサイズを小さくする', 'fontDown'],
    ['エディター: ドキュメントをフォーマット', 'format']
  ];
  function executeCommand(action) {
    switch (action) {
      case 'newFile': promptNewFile(); break; case 'openFile': $('openFileInput').click(); break;
      case 'save': saveFile(false); break; case 'saveAs': saveFile(true); break;
      case 'explorer': setView('explorer'); break; case 'search': setView('search'); break;
      case 'toggleSidebar': toggleSidebar(); break; case 'togglePanel': togglePanel(); break;
      case 'theme': toggleTheme(); break; case 'settings': openSettings(); break;
      case 'run': runCode(true); break; case 'build': runCode(false); break;
      case 'clearTerminal': $('terminalOutput').innerHTML = ''; break;
      case 'fontUp': changeFontSize(1); break; case 'fontDown': changeFontSize(-1); break;
      case 'format': state.editor?.getAction('editor.action.formatDocument')?.run(); break;
    }
  }
  function openCommandPalette() {
    $('commandOverlay').classList.remove('hidden'); $('commandInput').value = ''; state.commandIndex = 0; renderCommandList(''); $('commandInput').focus();
  }
  function renderCommandList(query) {
    const list = commands.filter(item => item[0].toLowerCase().includes(query.toLowerCase()));
    $('commandList').innerHTML = '';
    list.forEach((item, index) => {
      const row = document.createElement('div'); row.className = `quick-option ${index === state.commandIndex ? 'selected' : ''}`; row.textContent = item[0];
      row.onclick = () => { $('commandOverlay').classList.add('hidden'); executeCommand(item[1]); };
      $('commandList').appendChild(row);
    });
    if (!list.length) $('commandList').innerHTML = '<div class="quick-option">該当するコマンドがありません</div>';
    state.filteredCommands = list;
  }
  function openQuickOpen() {
    $('quickOpenOverlay').classList.remove('hidden'); $('quickOpenInput').value = ''; state.quickIndex = 0; renderQuickList(''); $('quickOpenInput').focus();
  }
  function renderQuickList(query) {
    const matches = [...state.files.keys()].filter(path => path.toLowerCase().includes(query.toLowerCase()));
    $('quickOpenList').innerHTML = '';
    matches.forEach((path, index) => {
      const row = document.createElement('div'); row.className = `quick-option ${index === state.quickIndex ? 'selected' : ''}`;
      row.innerHTML = `<span>${languageFor(path) === 'cpp' ? '◆' : '▤'}</span>${escapeHtml(basename(path))}<small>${escapeHtml(dirname(path) || 'workspace')}</small>`;
      row.onclick = () => { $('quickOpenOverlay').classList.add('hidden'); openFile(path); };
      $('quickOpenList').appendChild(row);
    });
    if (!matches.length) $('quickOpenList').innerHTML = '<div class="quick-option">ファイルが見つかりません</div>';
    state.filteredFiles = matches;
  }
  function moveSelection(delta, kind) {
    const arr = kind === 'command' ? state.filteredCommands : state.filteredFiles;
    if (!arr?.length) return;
    const key = kind === 'command' ? 'commandIndex' : 'quickIndex';
    state[key] = (state[key] + delta + arr.length) % arr.length;
    kind === 'command' ? renderCommandList($('commandInput').value) : renderQuickList($('quickOpenInput').value);
    document.querySelector(`#${kind === 'command' ? 'commandList' : 'quickOpenList'} .selected`)?.scrollIntoView({ block: 'nearest' });
  }
  function setView(view) {
    state.currentView = view; toggleSidebar(true);
    document.querySelectorAll('.activity-item[data-view]').forEach(btn => btn.classList.toggle('active', btn.dataset.view === view));
    const map = { explorer: 'エクスプローラー', search: '検索', source: 'ソース管理', run: '実行とデバッグ', extensions: '拡張機能' };
    $('sidebarTitle').textContent = map[view] || 'エクスプローラー';
    ['explorer', 'search', 'source', 'run', 'extensions'].forEach(key => $(`${key}View`).classList.toggle('hidden', key !== view));
  }
  function promptNewFile() {
    const path = prompt('ファイル名（例: src/main.cpp）', 'new.cpp'); if (path) createFile(path);
  }
  function showContextMenu(x, y, path, isDir) {
    const items = isDir ? [['新しいファイル', () => { const name = prompt('ファイル名', `${path}/new.cpp`); if (name) createFile(name); }], ['新しいフォルダー', () => { const name = prompt('フォルダー名', `${path}/new-folder`); if (name) createFolder(name); }], ['名前の変更', () => renamePath(path, true)], ['削除', () => deletePath(path, true)]] : [['開く', () => openFile(path)], ['名前の変更', () => renamePath(path, false)], ['削除', () => deletePath(path, false)]];
    $('contextMenu').innerHTML = '';
    items.forEach(([label, fn]) => { const btn = document.createElement('button'); btn.textContent = label; btn.onclick = () => { $('contextMenu').classList.add('hidden'); fn(); }; $('contextMenu').appendChild(btn); });
    $('contextMenu').style.left = `${Math.min(x, innerWidth - 210)}px`; $('contextMenu').style.top = `${Math.min(y, innerHeight - 150)}px`; $('contextMenu').classList.remove('hidden');
  }

  function doSearch() {
    const query = $('searchInput').value; const results = $('searchResults'); results.innerHTML = '';
    if (!query) { results.textContent = '検索する語句を入力してください。'; return; }
    let regex; try { regex = $('regex').checked ? new RegExp($('wholeWord').checked ? `\\b(?:${query})\\b` : query, $('caseSensitive').checked ? 'g' : 'gi') : new RegExp($('wholeWord').checked ? `\\b${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b` : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $('caseSensitive').checked ? 'g' : 'gi'); }
    catch { results.textContent = '正規表現が正しくありません。'; return; }
    let total = 0;
    for (const [path, file] of state.files) {
      const lines = getContent(path).split('\n');
      lines.forEach((line, index) => {
        regex.lastIndex = 0; if (regex.test(line)) {
          total++; const item = document.createElement('div'); item.className = 'search-result-item'; item.style.cssText = 'padding:5px 12px;cursor:pointer;border-bottom:1px solid #333;font-size:11px;';
          item.innerHTML = `<b>${escapeHtml(basename(path))}:${index + 1}</b><div style="color:#999;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(line.trim())}</div>`;
          item.onclick = () => { openFile(path); if (state.editor) { state.editor.revealLineInCenter(index + 1); state.editor.setPosition({ lineNumber: index + 1, column: 1 }); state.editor.focus(); } };
          results.appendChild(item);
        }
      });
    }
    if (!total) results.textContent = '一致する結果はありません。'; else { const label = document.createElement('div'); label.style.cssText = 'padding:7px 12px;color:#999;font-size:11px'; label.textContent = `${total} 件の結果`; results.prepend(label); }
  }

  function initializeMonaco() {
    const cdnBase = 'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min/';
    if (typeof require === 'undefined') { enableFallback(); return; }
    window.MonacoEnvironment = {
      getWorkerUrl: function () {
        const worker = `self.MonacoEnvironment = { baseUrl: '${cdnBase}' }; importScripts('${cdnBase}vs/base/worker/workerMain.js');`;
        return `data:text/javascript;charset=utf-8,${encodeURIComponent(worker)}`;
      }
    };
    require.config({ paths: { vs: cdnBase + 'vs' } });
    require(['vs/editor/editor.main'], () => {
      state.monacoReady = true;
      monaco.editor.defineTheme('cpp-studio-dark', { base: 'vs-dark', inherit: true, rules: [], colors: { 'editor.background': '#1e1e1e', 'editorLineNumber.foreground': '#858585', 'editorCursor.foreground': '#aeafad', 'editor.selectionBackground': '#264f78' } });
      monaco.editor.setTheme(state.theme === 'dark' ? 'cpp-studio-dark' : 'vs');
      state.editor = monaco.editor.create($('editor'), {
        value: '', language: 'cpp', theme: state.theme === 'dark' ? 'cpp-studio-dark' : 'vs',
        automaticLayout: true, fontFamily: "'Cascadia Code', Consolas, 'Courier New', monospace", fontSize: state.fontSize,
        tabSize: state.tabSize, insertSpaces: true, minimap: { enabled: true, scale: 1 },
        scrollBeyondLastLine: false, smoothScrolling: true, cursorBlinking: 'smooth', cursorSmoothCaretAnimation: 'on',
        renderLineHighlight: 'all', bracketPairColorization: { enabled: true }, guides: { indentation: true, bracketPairs: true },
        wordWrap: 'off', formatOnPaste: true, formatOnType: true, suggestOnTriggerCharacters: true,
        padding: { top: 12, bottom: 12 }, scrollbar: { verticalScrollbarSize: 12, horizontalScrollbarSize: 12 },
        glyphMargin: true, folding: true, lineNumbers: 'on', roundedSelection: false, overviewRulerBorder: false
      });
      state.editor.onDidChangeCursorPosition(updateCursor);
      state.editor.onDidFocusEditorText(updateCursor);
      if (state.activePath) openFile(state.activePath); else updateWatermark();
      $('editorFallback').classList.add('hidden'); $('editor').classList.remove('hidden');
      $('fallbackCode').addEventListener('input', () => { if (state.activePath) { state.files.get(state.activePath).content = $('fallbackCode').value; markDirty(state.activePath, true); persistWorkspace(); } });
    }, () => enableFallback());
  }
  function enableFallback() {
    state.fallback = true;
    $('editor').classList.add('hidden'); $('editorFallback').classList.remove('hidden');
    if (state.activePath) $('fallbackCode').value = getContent(state.activePath);
    $('fallbackCode').addEventListener('input', () => { if (state.activePath) { state.files.get(state.activePath).content = $('fallbackCode').value; markDirty(state.activePath, true); persistWorkspace(); } });
    toast('Monaco Editorを読み込めませんでした。簡易エディターで起動します。', 'error');
  }

  function toggleSplitEditor() {
    const container = $('editorContainer');
    const active = container.classList.toggle('split-active');
    $('editor2').classList.toggle('hidden', !active);
    if (!state.monacoReady) { container.classList.remove('split-active'); $('editor2').classList.add('hidden'); toast('分割表示にはMonaco Editorの読み込みが必要です。', 'error'); return; }
    if (!state.secondaryEditor) {
      state.secondaryEditor = monaco.editor.create($('editor2'), {
        value: '', language: 'cpp', theme: state.theme === 'dark' ? 'cpp-studio-dark' : 'vs',
        automaticLayout: true, fontFamily: "'Cascadia Code', Consolas, 'Courier New', monospace", fontSize: state.fontSize,
        tabSize: state.tabSize, insertSpaces: true, minimap: { enabled: false }, scrollBeyondLastLine: false,
        smoothScrolling: true, cursorBlinking: 'smooth', renderLineHighlight: 'all', bracketPairColorization: { enabled: true },
        padding: { top: 12, bottom: 12 }, lineNumbers: 'on', folding: true
      });
    }
    state.secondaryEditor.setModel(state.activePath ? state.models.get(state.activePath) : null);
    state.secondaryEditor.updateOptions({ fontSize: state.fontSize, tabSize: state.tabSize });
    state.editor?.layout(); state.secondaryEditor.layout();
  }

  function setupEvents() {
    $('runBtn').onclick = () => runCode(true); $('compileBtn').onclick = () => runCode(false); $('stopBtn').onclick = stopRun;
    $('sideRunBtn').onclick = () => runCode(true); $('newFileBtn').onclick = promptNewFile;
    $('newFolderBtn').onclick = () => { const path = prompt('フォルダー名', 'new-folder'); if (path) createFolder(path); };
    $('collapseBtn').onclick = () => { state.expanded.clear(); renderTree(); };
    $('openFileInput').onchange = event => { openLocalFiles(event.target.files); event.target.value = ''; };
    $('terminalInput').addEventListener('keydown', event => { if (event.key === 'Enter') { terminalCommand(event.target.value); event.target.value = ''; } });
    document.querySelectorAll('.panel-tab').forEach(btn => btn.onclick = () => setPanel(btn.dataset.panel));
    $('panelHideBtn').onclick = () => togglePanel(false);
    $('panelMaxBtn').onclick = () => { $('panel').classList.toggle('maximized'); $('panelMaxBtn').textContent = $('panel').classList.contains('maximized') ? '⌄' : '⌃'; };
    $('panelResize').addEventListener('pointerdown', event => {
      event.preventDefault(); const startY = event.clientY; const startHeight = $('panel').getBoundingClientRect().height;
      const move = e => { const height = Math.min(innerHeight * .75, Math.max(100, startHeight + startY - e.clientY)); $('panel').style.height = `${height}px`; $('panel').style.flexBasis = `${height}px`; };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
    $('commandCenter').onclick = openCommandPalette; $('themeBtn').onclick = toggleTheme; $('themeStatus').onclick = toggleTheme;
    $('settingsBtn').onclick = openSettings; $('manageBtn').onclick = openSettings;
    $('layoutBtn').onclick = () => { toggleSidebar(); toast(state.sidebarVisible ? 'サイドバーを表示しました。' : 'サイドバーを非表示にしました。'); };
    $('accountBtn').onclick = () => toast('アカウント連携はこのローカル版では利用できません。');
    $('sidebarMore').onclick = () => showContextMenu($('sidebarMore').getBoundingClientRect().left, $('sidebarMore').getBoundingClientRect().bottom, '', false);
    $('splitBtn').onclick = toggleSplitEditor;
    $('editorMoreBtn').onclick = () => openCommandPalette();
    document.querySelectorAll('.activity-item[data-view]').forEach(btn => btn.onclick = () => setView(btn.dataset.view));
    $('searchInput').addEventListener('input', doSearch); $('caseSensitive').onchange = doSearch; $('wholeWord').onchange = doSearch; $('regex').onchange = doSearch;
    $('replaceInput').addEventListener('keydown', event => { if (event.key === 'Enter') replaceInFiles(); });
    $('searchInput').addEventListener('keydown', event => { if (event.key === 'Enter') doSearch(); });
    function replaceInFiles() {
      const query = $('searchInput').value, replacement = $('replaceInput').value; if (!query) return;
      let regex; try { regex = $('regex').checked ? new RegExp($('wholeWord').checked ? `\\b(?:${query})\\b` : query, $('caseSensitive').checked ? 'g' : 'gi') : new RegExp($('wholeWord').checked ? `\\b${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b` : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $('caseSensitive').checked ? 'g' : 'gi'); } catch { return; }
      if (!confirm(`ワークスペース内の一致箇所を「${replacement}」に置換しますか？`)) return;
      for (const path of state.files.keys()) { const content = getContent(path).replace(regex, replacement); state.files.get(path).content = content; const model = state.models.get(path); if (model) model.setValue(content); }
      doSearch(); toast('置換しました。', 'success');
    }
    $('problemsStatus').onclick = () => { togglePanel(true); setPanel('problems'); };
    $('quickOpenInput').addEventListener('input', event => { state.quickIndex = 0; renderQuickList(event.target.value); });
    $('quickOpenInput').addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') { event.preventDefault(); moveSelection(1, 'file'); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); moveSelection(-1, 'file'); }
      else if (event.key === 'Enter' && state.filteredFiles?.[state.quickIndex]) { $('quickOpenOverlay').classList.add('hidden'); openFile(state.filteredFiles[state.quickIndex]); }
      else if (event.key === 'Escape') $('quickOpenOverlay').classList.add('hidden');
    });
    $('commandInput').addEventListener('input', event => { state.commandIndex = 0; renderCommandList(event.target.value); });
    $('commandInput').addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') { event.preventDefault(); moveSelection(1, 'command'); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); moveSelection(-1, 'command'); }
      else if (event.key === 'Enter' && state.filteredCommands?.[state.commandIndex]) { $('commandOverlay').classList.add('hidden'); executeCommand(state.filteredCommands[state.commandIndex][1]); }
      else if (event.key === 'Escape') $('commandOverlay').classList.add('hidden');
    });
    document.querySelectorAll('.overlay').forEach(overlay => overlay.addEventListener('mousedown', event => { if (event.target === overlay && overlay.id !== 'modalOverlay') overlay.classList.add('hidden'); }));
    document.addEventListener('click', event => { if (!event.target.closest('#contextMenu') && !event.target.closest('#sidebarMore')) $('contextMenu').classList.add('hidden'); });
    document.querySelectorAll('.menu-btn').forEach(btn => btn.onclick = () => showMenuFor(btn.dataset.menu, btn));
    document.addEventListener('keydown', event => {
      const mod = event.ctrlKey || event.metaKey;
      if (event.key === 'Escape') { $('quickOpenOverlay').classList.add('hidden'); $('commandOverlay').classList.add('hidden'); $('modalOverlay').classList.add('hidden'); $('contextMenu').classList.add('hidden'); }
      if (mod && event.shiftKey && event.key.toLowerCase() === 'p') { event.preventDefault(); openCommandPalette(); }
      else if (mod && event.key.toLowerCase() === 'p') { event.preventDefault(); openQuickOpen(); }
      else if (mod && event.shiftKey && event.key.toLowerCase() === 'e') { event.preventDefault(); setView('explorer'); }
      else if (mod && event.shiftKey && event.key.toLowerCase() === 'f') { event.preventDefault(); setView('search'); $('searchInput').focus(); }
      else if (mod && event.key.toLowerCase() === 's') { event.preventDefault(); saveFile(false); }
      else if (mod && event.shiftKey && event.key.toLowerCase() === 'b') { event.preventDefault(); runCode(false); }
      else if (event.key === 'F5') { event.preventDefault(); runCode(true); }
      else if (event.key === 'F6') { event.preventDefault(); stopRun(); }
      else if (mod && event.key === '`') { event.preventDefault(); togglePanel(); }
      else if (mod && event.key.toLowerCase() === 'n') { event.preventDefault(); promptNewFile(); }
    });
  }
  function showMenuFor(menu, button) {
    const rect = button.getBoundingClientRect(); const common = {
      File: [['新しいファイル', () => promptNewFile()], ['ファイルを開く…', () => $('openFileInput').click()], ['保存', () => saveFile()], ['名前を付けて保存…', () => saveFile(true)], ['閉じる', () => state.activePath && closeTab(state.activePath)]],
      Edit: [['元に戻す', () => state.editor?.trigger('menu', 'undo')], ['やり直し', () => state.editor?.trigger('menu', 'redo')], ['検索', () => state.editor?.trigger('menu', 'actions.find')], ['置換', () => state.editor?.trigger('menu', 'editor.action.startFindReplaceAction')], ['すべて選択', () => state.editor?.trigger('menu', 'editor.action.selectAll')]],
      Selection: [['すべて選択', () => state.editor?.trigger('menu', 'editor.action.selectAll')], ['行を複製', () => state.editor?.trigger('menu', 'editor.action.copyLinesDownAction')]],
      View: [['エクスプローラー', () => setView('explorer')], ['検索', () => setView('search')], ['サイドバーの切り替え', () => toggleSidebar()], ['パネルの切り替え', () => togglePanel()], ['テーマの切り替え', () => toggleTheme()]],
      Go: [['ファイルへ移動…', openQuickOpen], ['行へ移動…', () => state.editor?.trigger('menu', 'editor.action.gotoLine')]],
      Run: [['実行', () => runCode(true)], ['ビルド', () => runCode(false)], ['停止', stopRun]],
      Terminal: [['新しいターミナル', () => { togglePanel(true); setPanel('terminal'); }], ['ターミナルをクリア', () => $('terminalOutput').innerHTML = '']],
      Help: [['ショートカット一覧', showShortcuts], ['このアプリについて', () => toast('Code Studio — Monaco Editor + Node.js + g++')]]
    };
    $('contextMenu').innerHTML = '';
    (common[menu] || []).forEach(([label, fn]) => { const btn = document.createElement('button'); btn.textContent = label; btn.onclick = () => { $('contextMenu').classList.add('hidden'); fn(); }; $('contextMenu').appendChild(btn); });
    $('contextMenu').style.left = `${rect.left}px`; $('contextMenu').style.top = `${rect.bottom}px`; $('contextMenu').classList.remove('hidden');
  }
  function showShortcuts() {
    showModal('キーボードショートカット', `<div class="modal-row"><span>コマンドパレット</span><kbd>Ctrl + Shift + P</kbd></div><div class="modal-row"><span>クイックオープン</span><kbd>Ctrl + P</kbd></div><div class="modal-row"><span>保存</span><kbd>Ctrl + S</kbd></div><div class="modal-row"><span>実行</span><kbd>F5</kbd></div><div class="modal-row"><span>ビルド</span><kbd>Ctrl + Shift + B</kbd></div><div class="modal-row"><span>パネル切り替え</span><kbd>Ctrl + &#96;</kbd></div><div class="modal-row"><span>検索</span><kbd>Ctrl + Shift + F</kbd></div>`, () => {});
  }

  function boot() {
    restoreWorkspace();
    document.body.classList.toggle('theme-dark', state.theme === 'dark'); document.body.classList.toggle('theme-light', state.theme === 'light');
    renderTree(); updateWatermark(); updateBreadcrumb(); setupEvents();
    openFile('main.cpp');
    initializeMonaco();
    checkHealth(); setInterval(checkHealth, 12000);
  }
  boot();
})();
