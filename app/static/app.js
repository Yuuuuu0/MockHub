const API_BASE = '/api/mocks';

const form = document.getElementById('mockForm');
const formTitle = document.getElementById('formTitle');
const mockIdInput = document.getElementById('mockId');
const nameInput = document.getElementById('name');
const pathInput = document.getElementById('path');
const responseBodyInput = document.getElementById('responseBody');
const submitBtn = document.getElementById('submitBtn');
const cancelBtn = document.getElementById('cancelBtn');
const formError = document.getElementById('formError');
const mockList = document.getElementById('mockList');
const mockCount = document.getElementById('mockCount');
const listToolbar = document.getElementById('listToolbar');
const selectAll = document.getElementById('selectAll');
const batchDeleteBtn = document.getElementById('batchDeleteBtn');

let mocks = [];
let selectedIds = new Set();

async function loadMocks() {
  try {
    const res = await fetch(API_BASE);
    if (!res.ok) throw new Error('加载 Mock API 失败');
    mocks = await res.json();
    selectedIds = new Set([...selectedIds].filter(id => mocks.some(mock => mock.id === id)));
    renderMocks();
  } catch (error) {
    showError(error.message);
  }
}

function renderMocks() {
  mockCount.textContent = `${mocks.length}/100`;
  listToolbar.style.display = mocks.length ? 'flex' : 'none';

  if (mocks.length === 0) {
    mockList.innerHTML = '<div class="empty-state">暂无 Mock API，请新建一个</div>';
    updateSelectionState();
    return;
  }

  mockList.innerHTML = mocks.map(mock => `
    <article class="mock-item" data-id="${mock.id}">
      <label class="mock-selector" aria-label="选择 ${escapeHtml(mock.name)}">
        <input class="mock-checkbox" type="checkbox" data-id="${mock.id}" ${selectedIds.has(mock.id) ? 'checked' : ''}>
      </label>
      <div class="mock-info">
        <div class="mock-name">${escapeHtml(mock.name)}</div>
        <div class="mock-path">${escapeHtml(mock.path)}</div>
        <div class="mock-response-preview">${escapeHtml(compactJson(mock.response_body))}</div>
      </div>
      <div class="mock-actions">
        <button class="btn btn-sm" type="button" data-action="copy" data-id="${mock.id}">复制地址</button>
        <button class="btn btn-sm" type="button" data-action="edit" data-id="${mock.id}">编辑</button>
        <button class="btn btn-danger" type="button" data-action="delete" data-id="${mock.id}">删除</button>
      </div>
    </article>
  `).join('');
  updateSelectionState();
}

function updateSelectionState() {
  const selectedCount = selectedIds.size;
  selectAll.checked = mocks.length > 0 && selectedCount === mocks.length;
  selectAll.indeterminate = selectedCount > 0 && selectedCount < mocks.length;
  batchDeleteBtn.disabled = selectedCount === 0;
  batchDeleteBtn.textContent = selectedCount ? `删除选中 (${selectedCount})` : '删除选中';
}

function compactJson(value) {
  try {
    return JSON.stringify(JSON.parse(value));
  } catch {
    return value;
  }
}

function resetForm() {
  mockIdInput.value = '';
  formTitle.textContent = '新建 Mock API';
  submitBtn.textContent = '创建';
  cancelBtn.style.display = 'none';
  form.reset();
  responseBodyInput.value = '{\n  "code": 200,\n  "data": []\n}';
  hideError();
}

function editMock(id) {
  const mock = mocks.find(item => item.id === id);
  if (!mock) return;
  mockIdInput.value = mock.id;
  nameInput.value = mock.name;
  pathInput.value = mock.path;
  responseBodyInput.value = prettyJson(mock.response_body);
  formTitle.textContent = '编辑 Mock API';
  submitBtn.textContent = '保存';
  cancelBtn.style.display = 'inline-flex';
  hideError();
  document.getElementById('formPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function deleteMock(id) {
  const mock = mocks.find(item => item.id === id);
  if (!mock) return;
  if (!confirm(`确认删除「${mock.name}」吗？`)) return;

  try {
    const res = await fetch(`${API_BASE}/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await getErrorMessage(res));
    selectedIds.delete(id);
    await loadMocks();
    if (mockIdInput.value === String(id)) resetForm();
  } catch (error) {
    showError(error.message);
  }
}

async function deleteSelectedMocks() {
  const ids = [...selectedIds];
  if (ids.length === 0) return;
  if (!confirm(`确认删除选中的 ${ids.length} 个 Mock API 吗？`)) return;

  try {
    const res = await fetch(API_BASE, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids })
    });
    if (!res.ok) throw new Error(await getErrorMessage(res));
    if (ids.includes(Number(mockIdInput.value))) resetForm();
    selectedIds.clear();
    await loadMocks();
  } catch (error) {
    showError(error.message);
  }
}

async function copyUrl(path) {
  const url = `${window.location.origin}${path}`;
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    window.prompt('复制 Mock 地址', url);
  }
}

function prettyJson(value) {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function normalizePath(path) {
  const trimmed = path.trim();
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function validateForm() {
  const name = nameInput.value.trim();
  const path = normalizePath(pathInput.value);
  const responseBody = responseBodyInput.value.trim();

  if (!name) return '请输入 API 名称';
  if (!path || path === '/') return '请输入有效的路由路径，例如 /api/users';
  if (path.startsWith('/api/mocks') || path.startsWith('/static')) return '路由路径不能使用系统保留前缀';
  if (!responseBody) return '请输入 Mock 出参 JSON';

  try {
    JSON.parse(responseBody);
  } catch {
    return 'Mock 出参必须是合法 JSON';
  }

  return null;
}

async function getErrorMessage(response) {
  try {
    const data = await response.json();
    return data.detail || '请求失败';
  } catch {
    return '请求失败';
  }
}

function showError(message) {
  formError.textContent = message;
  formError.style.display = 'block';
}

function hideError() {
  formError.style.display = 'none';
  formError.textContent = '';
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideError();

  const error = validateForm();
  if (error) {
    showError(error);
    return;
  }

  const id = mockIdInput.value;
  const payload = {
    name: nameInput.value.trim(),
    path: normalizePath(pathInput.value),
    response_body: responseBodyInput.value.trim()
  };

  try {
    const res = await fetch(id ? `${API_BASE}/${id}` : API_BASE, {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(await getErrorMessage(res));
    resetForm();
    await loadMocks();
  } catch (error) {
    showError(error.message);
  }
});

mockList.addEventListener('click', (event) => {
  const actionButton = event.target.closest('button[data-action]');
  if (!actionButton) return;

  const id = Number(actionButton.dataset.id);
  const mock = mocks.find(item => item.id === id);
  if (!mock) return;

  if (actionButton.dataset.action === 'copy') copyUrl(mock.path);
  if (actionButton.dataset.action === 'edit') editMock(id);
  if (actionButton.dataset.action === 'delete') deleteMock(id);
});

mockList.addEventListener('change', (event) => {
  if (!event.target.classList.contains('mock-checkbox')) return;
  const id = Number(event.target.dataset.id);
  if (event.target.checked) {
    selectedIds.add(id);
  } else {
    selectedIds.delete(id);
  }
  updateSelectionState();
});

selectAll.addEventListener('change', () => {
  selectedIds = selectAll.checked ? new Set(mocks.map(mock => mock.id)) : new Set();
  renderMocks();
});

batchDeleteBtn.addEventListener('click', deleteSelectedMocks);
cancelBtn.addEventListener('click', resetForm);

resetForm();
loadMocks();
