import * as api from './api.js';
import {
  buildCurl,
  copyText,
  createCopyPath,
  downloadJson,
  fileDateStamp,
  normalizePath,
  readJsonFile,
  validateRoutePath,
} from './utils.js';
import { confirmAction, showToast } from './ui/feedback.js';
import { initializeEditor, isEditorOpen, openEditor } from './ui/editor.js';
import {
  filterAndSortMocks,
  renderListState,
  renderMockList,
  renderStats,
  updateSelectionUI,
} from './ui/mock-list.js';
import { initializeTester, openTester } from './ui/tester.js';

const themeColor = document.getElementById('themeColor');
const themeButton = document.getElementById('themeButton');
const versionBadge = document.getElementById('versionBadge');
const serviceStatus = document.getElementById('serviceStatus');
const serviceStatusText = document.getElementById('serviceStatusText');
const authButton = document.getElementById('authButton');
const createButtons = [
  document.getElementById('createButton'),
  document.getElementById('mobileCreateButton'),
  document.getElementById('emptyCreateButton'),
];
const refreshButton = document.getElementById('refreshButton');
const retryButton = document.getElementById('retryButton');
const searchInput = document.getElementById('searchInput');
const sortSelect = document.getElementById('sortSelect');
const mockList = document.getElementById('mockList');
const selectVisibleCheckbox = document.getElementById('selectVisibleCheckbox');
const clearSelectionButton = document.getElementById('clearSelectionButton');
const deleteSelectedButton = document.getElementById('deleteSelectedButton');
const exportButton = document.getElementById('exportButton');
const exportSelectedButton = document.getElementById('exportSelectedButton');
const importButton = document.getElementById('importButton');
const importFileInput = document.getElementById('importFileInput');
const clearSearchButton = document.getElementById('clearSearchButton');

const tokenDialog = document.getElementById('tokenDialog');
const tokenForm = document.getElementById('tokenForm');
const tokenInput = document.getElementById('tokenInput');
const tokenError = document.getElementById('tokenError');
const tokenCancelButton = document.getElementById('tokenCancelButton');
const tokenSubmitButton = document.getElementById('tokenSubmitButton');
const clearTokenButton = document.getElementById('clearTokenButton');

const importDialog = document.getElementById('importDialog');
const importSummary = document.getElementById('importSummary');
const importOverview = document.getElementById('importOverview');
const importIssues = document.getElementById('importIssues');
const conflictPolicyGroup = document.getElementById('conflictPolicyGroup');
const importProgress = document.getElementById('importProgress');
const importProgressBar = document.getElementById('importProgressBar');
const importProgressText = document.getElementById('importProgressText');
const importCloseButton = document.getElementById('importCloseButton');
const importCancelButton = document.getElementById('importCancelButton');
const importStartButton = document.getElementById('importStartButton');

const state = {
  meta: {
    name: 'MockHub',
    version: '',
    max_mocks: 100,
    auth_required: false,
    supported_methods: [],
  },
  mocks: [],
  visibleMocks: [],
  selectedIds: new Set(),
  query: '',
  sort: 'name-asc',
  status: 'loading',
  errorMessage: '',
};

let loadSequence = 0;
let tokenResolver = null;
let tokenPromise = null;
let importPlan = null;
let importPending = false;

/** 更新页面主题并同步浏览器主题色。 */
function applyTheme(theme, persist = true) {
  const normalized = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = normalized;
  themeColor.content = normalized === 'dark' ? '#0b1120' : '#f6f8fb';
  themeButton.setAttribute('aria-label', normalized === 'dark' ? '切换到浅色主题' : '切换到深色主题');
  themeButton.title = normalized === 'dark' ? '切换到浅色主题' : '切换到深色主题';
  if (persist) {
    try {
      localStorage.setItem('mockhub-theme', normalized);
    } catch {
      // 隐私模式下无法持久化时仍保留当前主题。
    }
  }
}

/** 更新页头服务连接状态。 */
function setServiceStatus(status, text) {
  serviceStatus.dataset.state = status;
  serviceStatusText.textContent = text;
  serviceStatus.title = text;
}

/** 根据当前会话令牌同步鉴权按钮的名称和提示。 */
function updateAuthButtonLabel() {
  const label = api.getAdminToken() ? '更换管理令牌' : '设置管理令牌';
  authButton.title = label;
  authButton.setAttribute('aria-label', label);
}

/** 将元数据映射到版本、鉴权入口和容量 UI。 */
function applyMeta(meta) {
  state.meta = { ...state.meta, ...meta };
  versionBadge.textContent = `v${state.meta.version}`;
  versionBadge.hidden = !state.meta.version;
  authButton.hidden = !state.meta.auth_required;
  updateAuthButtonLabel();
}

/** 判断是否还有创建新接口的容量，并提供反馈。 */
function canCreate(showMessage = true) {
  const allowed = state.mocks.length < state.meta.max_mocks;
  if (!allowed && showMessage) {
    showToast(`当前已达到 ${state.meta.max_mocks} 个接口的容量上限`, {
      title: '无法创建接口',
      tone: 'warning',
    });
  }
  return allowed;
}

/** 同步创建按钮容量状态。 */
function updateCreateButtons() {
  const atCapacity = state.mocks.length >= state.meta.max_mocks;
  createButtons.forEach((button) => {
    button.disabled = atCapacity;
    button.title = atCapacity ? `已达到 ${state.meta.max_mocks} 个接口上限` : '新建 Mock API';
  });
}

/** 根据当前状态重新计算并渲染集合。 */
function renderCollection(rebuildRows = true) {
  state.visibleMocks = filterAndSortMocks(state.mocks, state.query, state.sort);
  renderStats(state.mocks, state.meta.max_mocks);
  if (rebuildRows && state.status === 'ready') renderMockList(state.visibleMocks, state.selectedIds);
  renderListState({
    status: state.status,
    mocks: state.mocks,
    visibleMocks: state.visibleMocks,
    query: state.query,
    errorMessage: state.errorMessage,
  });
  updateSelectionUI(state.visibleMocks, state.selectedIds);
  updateCreateButtons();
}

/** 完成令牌弹窗 Promise 并关闭弹窗。 */
function resolveTokenDialog(value) {
  const resolver = tokenResolver;
  tokenResolver = null;
  tokenPromise = null;
  if (tokenDialog.open) tokenDialog.close();
  resolver?.(value);
}

/** 打开管理令牌弹窗并等待验证结果。 */
function requestAdminToken(message = '') {
  if (tokenPromise) return tokenPromise;
  tokenInput.value = api.getAdminToken();
  tokenError.textContent = message;
  tokenError.hidden = !message;
  clearTokenButton.hidden = !api.getAdminToken();
  tokenSubmitButton.disabled = false;
  tokenSubmitButton.classList.remove('is-loading');
  tokenDialog.showModal();
  queueMicrotask(() => tokenInput.focus());
  tokenPromise = new Promise((resolve) => {
    tokenResolver = resolve;
  });
  return tokenPromise;
}

/** 对需要鉴权的操作进行令牌补全和一次 401 重试。 */
async function authorized(operation) {
  if (state.meta.auth_required && !api.getAdminToken()) {
    const accepted = await requestAdminToken();
    if (!accepted) throw new api.ApiError('需要管理令牌才能执行此操作', 401);
  }
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof api.ApiError) || error.status !== 401 || !state.meta.auth_required) throw error;
    api.clearAdminToken();
    updateAuthButtonLabel();
    const accepted = await requestAdminToken('令牌无效或已变更，请重新输入');
    if (!accepted) throw error;
    return operation();
  }
}

/** 从服务端刷新全部 Mock，并避免旧请求覆盖新状态。 */
async function refreshMocks({ showLoading = true } = {}) {
  const requestId = ++loadSequence;
  if (showLoading) {
    state.status = 'loading';
    state.errorMessage = '';
    setServiceStatus('loading', '正在连接');
    renderCollection(false);
  }

  try {
    const mocks = await authorized(() => api.listMocks());
    if (requestId !== loadSequence) return;
    state.mocks = mocks;
    const ids = new Set(mocks.map((mock) => mock.id));
    state.selectedIds = new Set([...state.selectedIds].filter((id) => ids.has(id)));
    state.status = 'ready';
    state.errorMessage = '';
    setServiceStatus('ready', state.meta.auth_required ? '服务可用 · 已鉴权' : '服务可用');
    renderCollection(true);
  } catch (error) {
    if (requestId !== loadSequence) return;
    state.status = 'error';
    state.errorMessage = error.message || '无法连接 MockHub 服务';
    setServiceStatus(error.status === 401 ? 'locked' : 'error', error.status === 401 ? '需要管理令牌' : '连接失败');
    renderCollection(false);
  }
}

/** 初始化公开元数据并加载管理列表。 */
async function initializeApplication() {
  state.status = 'loading';
  renderCollection(false);
  try {
    applyMeta(await api.getMeta());
    await refreshMocks({ showLoading: false });
  } catch (error) {
    state.status = 'error';
    state.errorMessage = error.message || '无法获取服务元数据';
    setServiceStatus('error', '连接失败');
    renderCollection(false);
  }
}

/** 保存编辑器 payload，并在成功后刷新列表。 */
async function saveMock(payload, context) {
  if (context.mode === 'create' && !canCreate()) throw new Error('已达到接口容量上限');
  if (context.mode === 'edit') {
    await authorized(() => api.updateMock(context.id, payload));
    showToast(`「${payload.name}」已更新`, { title: '保存成功', tone: 'success' });
  } else {
    await authorized(() => api.createMock(payload));
    showToast(`「${payload.name}」已创建`, { title: '创建成功', tone: 'success' });
  }
  await refreshMocks({ showLoading: false });
}

/** 打开空白创建抽屉。 */
function openCreateEditor() {
  if (!canCreate()) return;
  openEditor({ mode: 'create' });
}

/** 删除单条 Mock API。 */
async function removeMock(mock) {
  const confirmed = await confirmAction({
    title: '删除这个 Mock API？',
    message: '删除后，请求此路径将立即返回 404，且无法撤销。',
    confirmLabel: '确认删除',
    details: [`${mock.name} · ${mock.path}`],
  });
  if (!confirmed) return;
  try {
    await authorized(() => api.deleteMock(mock.id));
    state.selectedIds.delete(mock.id);
    showToast(`「${mock.name}」已删除`, { tone: 'success' });
    await refreshMocks({ showLoading: false });
  } catch (error) {
    showToast(error.message, { title: '删除失败', tone: 'danger' });
  }
}

/** 删除当前选中的全部 Mock API。 */
async function removeSelectedMocks() {
  const mocks = state.mocks.filter((mock) => state.selectedIds.has(mock.id));
  if (mocks.length === 0) return;
  const confirmed = await confirmAction({
    title: `删除选中的 ${mocks.length} 个接口？`,
    message: '这些路径会立即停止响应，删除操作无法撤销。',
    confirmLabel: `删除 ${mocks.length} 个接口`,
    details: mocks.slice(0, 8).map((mock) => `${mock.name} · ${mock.path}`).concat(mocks.length > 8 ? [`以及另外 ${mocks.length - 8} 个接口`] : []),
  });
  if (!confirmed) return;
  try {
    const result = await authorized(() => api.deleteMocks(mocks.map((mock) => mock.id)));
    state.selectedIds.clear();
    showToast(`已删除 ${result.deleted_count ?? mocks.length} 个接口`, { tone: 'success' });
    await refreshMocks({ showLoading: false });
  } catch (error) {
    showToast(error.message, { title: '批量删除失败', tone: 'danger' });
  }
}

/** 将指定集合导出为可再次导入的 JSON 文件。 */
function exportMocks(mocks, suffix = 'all') {
  if (mocks.length === 0) {
    showToast('没有可导出的接口', { tone: 'warning' });
    return;
  }
  downloadJson({
    schema_version: 1,
    exported_at: new Date().toISOString(),
    source: { name: state.meta.name, version: state.meta.version },
    mocks: mocks.map((mock) => ({
      name: mock.name,
      path: mock.path,
      response_body: mock.response_body,
      created_at: mock.created_at,
      updated_at: mock.updated_at,
    })),
  }, `mockhub-${suffix}-${fileDateStamp()}.json`);
  showToast(`已导出 ${mocks.length} 个接口`, { tone: 'success' });
}

/** 校验一条导入记录并返回清洗后的可编辑字段。 */
function normalizeImportRecord(record, index) {
  if (!record || typeof record !== 'object') throw new Error(`第 ${index + 1} 项不是对象`);
  const name = String(record.name ?? '').trim();
  const path = normalizePath(record.path ?? '');
  const responseBody = typeof record.response_body === 'string'
    ? record.response_body.trim()
    : JSON.stringify(record.response_body);
  if (!name) throw new Error(`第 ${index + 1} 项缺少 API 名称`);
  if (name.length > 200) throw new Error(`第 ${index + 1} 项名称超过 200 字符`);
  if (path.length > 500 || validateRoutePath(path)) throw new Error(`第 ${index + 1} 项路由路径无效`);
  try {
    JSON.parse(responseBody);
  } catch {
    throw new Error(`第 ${index + 1} 项响应不是合法 JSON`);
  }
  return { name, path, response_body: responseBody };
}

/** 分析导入数据，区分新增、冲突和无效记录。 */
function buildImportPlan(data) {
  const records = Array.isArray(data) ? data : data?.mocks;
  if (!Array.isArray(records)) throw new Error('导入文件应为数组，或包含 mocks 数组');
  const existingByPath = new Map(state.mocks.map((mock) => [normalizePath(mock.path), mock]));
  const seenPaths = new Set();
  const items = [];
  const issues = [];
  records.forEach((record, index) => {
    try {
      const item = normalizeImportRecord(record, index);
      if (seenPaths.has(item.path)) throw new Error(`第 ${index + 1} 项路径在文件中重复`);
      seenPaths.add(item.path);
      items.push({ ...item, existing: existingByPath.get(item.path) || null });
    } catch (error) {
      issues.push(error.message);
    }
  });
  return {
    items,
    issues,
    newCount: items.filter((item) => !item.existing).length,
    conflictCount: items.filter((item) => item.existing).length,
  };
}

/** 将导入分析结果渲染到确认弹窗。 */
function renderImportPlan() {
  if (!importPlan) return;
  const remaining = Math.max(0, state.meta.max_mocks - state.mocks.length);
  const overCapacity = importPlan.newCount > remaining;
  importSummary.textContent = `共识别 ${importPlan.items.length} 条可导入记录。`;
  importOverview.innerHTML = `
    <div class="import-overview__item"><span>新增接口</span><strong>${importPlan.newCount}</strong></div>
    <div class="import-overview__item"><span>路径冲突</span><strong>${importPlan.conflictCount}</strong></div>
    <div class="import-overview__item"><span>无效记录</span><strong>${importPlan.issues.length}</strong></div>`;
  const messages = [];
  if (overCapacity) messages.push(`新增数量超过当前剩余容量 ${remaining}，请先删除部分接口。`);
  if (importPlan.issues.length) messages.push(`${importPlan.issues.slice(0, 3).join('；')}${importPlan.issues.length > 3 ? `；另有 ${importPlan.issues.length - 3} 条问题` : ''}`);
  importIssues.textContent = messages.join(' ');
  importIssues.hidden = messages.length === 0;
  importStartButton.disabled = importPlan.items.length === 0 || overCapacity;
  importProgress.hidden = true;
  conflictPolicyGroup.disabled = false;
}

/** 执行当前导入计划，并按冲突策略创建或覆盖接口。 */
async function executeImport() {
  if (!importPlan || importPending) return;
  const policy = conflictPolicyGroup.querySelector('input[name="conflictPolicy"]:checked')?.value || 'skip';
  importPending = true;
  importStartButton.disabled = true;
  importCancelButton.disabled = true;
  importCloseButton.disabled = true;
  conflictPolicyGroup.disabled = true;
  importProgress.hidden = false;
  importProgressBar.max = Math.max(1, importPlan.items.length);
  importProgressBar.value = 0;

  const summary = { created: 0, updated: 0, skipped: 0, failed: 0 };
  for (const [index, item] of importPlan.items.entries()) {
    importProgressText.textContent = `正在处理 ${index + 1} / ${importPlan.items.length}：${item.name}`;
    const payload = {
      name: item.name,
      path: item.path,
      response_body: item.response_body,
    };
    try {
      if (item.existing && policy === 'skip') {
        summary.skipped += 1;
      } else if (item.existing) {
        await authorized(() => api.updateMock(item.existing.id, payload));
        summary.updated += 1;
      } else {
        await authorized(() => api.createMock(payload));
        summary.created += 1;
      }
    } catch {
      summary.failed += 1;
    }
    importProgressBar.value = index + 1;
  }

  importPending = false;
  importCancelButton.disabled = false;
  importCloseButton.disabled = false;
  importDialog.close();
  await refreshMocks({ showLoading: false });
  const message = `创建 ${summary.created}，更新 ${summary.updated}，跳过 ${summary.skipped}，失败 ${summary.failed}`;
  showToast(message, {
    title: '导入完成',
    tone: summary.failed ? 'warning' : 'success',
    duration: 6000,
  });
}

/** 处理列表内所有快捷操作。 */
async function handleListAction(action, mock) {
  if (action === 'edit') {
    openEditor({ mode: 'edit', mock });
    return;
  }
  if (action === 'test') {
    openTester(mock);
    return;
  }
  if (action === 'duplicate') {
    if (!canCreate()) return;
    const existingPaths = new Set(state.mocks.map((item) => normalizePath(item.path)));
    openEditor({
      mode: 'create',
      draft: {
        name: `${mock.name} 副本`,
        path: createCopyPath(mock.path, existingPaths),
        response_body: mock.response_body,
      },
    });
    return;
  }
  if (action === 'delete') {
    await removeMock(mock);
    return;
  }

  const url = `${window.location.origin}${mock.path}`;
  try {
    await copyText(action === 'copy-curl' ? buildCurl(url) : url);
    showToast(action === 'copy-curl' ? 'GET cURL 命令已复制' : '接口 URL 已复制', { tone: 'success' });
  } catch (error) {
    showToast(error.message, { tone: 'danger' });
  }
}

initializeEditor({
  getMocks: () => state.mocks,
  onSave: saveMock,
  showToast,
  confirmDiscard: () => confirmAction({
    title: '放弃未保存的修改？',
    message: '关闭编辑器后，本次输入将不会保留。',
    confirmLabel: '放弃修改',
  }),
});
initializeTester(showToast);

themeButton.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});
applyTheme(document.documentElement.dataset.theme, false);

createButtons.forEach((button) => button.addEventListener('click', openCreateEditor));
refreshButton.addEventListener('click', () => refreshMocks());
retryButton.addEventListener('click', initializeApplication);
clearSearchButton.addEventListener('click', () => {
  state.query = '';
  searchInput.value = '';
  renderCollection(true);
  searchInput.focus();
});

searchInput.addEventListener('input', () => {
  state.query = searchInput.value;
  renderCollection(true);
});

sortSelect.addEventListener('change', () => {
  state.sort = sortSelect.value;
  renderCollection(true);
});

mockList.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const mock = state.mocks.find((item) => item.id === Number(button.dataset.id));
  if (mock) handleListAction(button.dataset.action, mock);
});

mockList.addEventListener('change', (event) => {
  const checkbox = event.target.closest('.mock-checkbox');
  if (!checkbox) return;
  const id = Number(checkbox.dataset.id);
  if (checkbox.checked) state.selectedIds.add(id);
  else state.selectedIds.delete(id);
  updateSelectionUI(state.visibleMocks, state.selectedIds);
});

selectVisibleCheckbox.addEventListener('change', () => {
  state.visibleMocks.forEach((mock) => {
    if (selectVisibleCheckbox.checked) state.selectedIds.add(mock.id);
    else state.selectedIds.delete(mock.id);
  });
  updateSelectionUI(state.visibleMocks, state.selectedIds);
});

clearSelectionButton.addEventListener('click', () => {
  state.selectedIds.clear();
  updateSelectionUI(state.visibleMocks, state.selectedIds);
});
deleteSelectedButton.addEventListener('click', removeSelectedMocks);
exportButton.addEventListener('click', () => exportMocks(state.mocks));
exportSelectedButton.addEventListener('click', () => {
  exportMocks(state.mocks.filter((mock) => state.selectedIds.has(mock.id)), 'selected');
});

importButton.addEventListener('click', () => importFileInput.click());
importFileInput.addEventListener('change', async () => {
  const [file] = importFileInput.files;
  importFileInput.value = '';
  if (!file) return;
  try {
    importPlan = buildImportPlan(await readJsonFile(file));
    renderImportPlan();
    importDialog.showModal();
  } catch (error) {
    showToast(error.message, { title: '无法导入文件', tone: 'danger' });
  }
});

function closeImportDialog() {
  if (!importPending) importDialog.close();
}
importCloseButton.addEventListener('click', closeImportDialog);
importCancelButton.addEventListener('click', closeImportDialog);
importStartButton.addEventListener('click', executeImport);
importDialog.addEventListener('cancel', (event) => {
  if (importPending) event.preventDefault();
});

tokenForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const token = tokenInput.value.trim();
  if (!token) {
    tokenError.textContent = '请输入管理令牌';
    tokenError.hidden = false;
    tokenInput.focus();
    return;
  }
  api.setAdminToken(token);
  tokenSubmitButton.disabled = true;
  tokenSubmitButton.classList.add('is-loading');
  tokenError.hidden = true;
  try {
    await api.listMocks();
    updateAuthButtonLabel();
    resolveTokenDialog(true);
  } catch (error) {
    api.clearAdminToken();
    tokenError.textContent = error.message;
    tokenError.hidden = false;
    tokenInput.select();
  } finally {
    tokenSubmitButton.disabled = false;
    tokenSubmitButton.classList.remove('is-loading');
  }
});

tokenCancelButton.addEventListener('click', () => resolveTokenDialog(false));
clearTokenButton.addEventListener('click', () => {
  api.clearAdminToken();
  updateAuthButtonLabel();
  tokenInput.value = '';
  clearTokenButton.hidden = true;
  tokenError.textContent = '当前会话令牌已清除';
  tokenError.hidden = false;
  tokenInput.focus();
});
tokenDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  resolveTokenDialog(false);
});
tokenDialog.addEventListener('close', () => {
  if (tokenResolver) resolveTokenDialog(false);
});
authButton.addEventListener('click', async () => {
  if (await requestAdminToken()) refreshMocks({ showLoading: false });
});

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target;
  const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable;
  if (event.key === '/' && !typing && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    searchInput.focus();
  }
  if (event.key.toLowerCase() === 'n' && !typing && !document.querySelector('dialog[open]') && !isEditorOpen()) {
    event.preventDefault();
    openCreateEditor();
  }
});

initializeApplication();
