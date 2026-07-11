import { iconMarkup } from '../icons.js';
import {
  describeJson,
  escapeHtml,
  formatAbsoluteTime,
  formatBytes,
  formatRelativeTime,
  parseTimestamp,
  textByteLength,
} from '../utils.js';

const totalCount = document.getElementById('totalCount');
const remainingCount = document.getElementById('remainingCount');
const payloadSize = document.getElementById('payloadSize');
const quotaProgress = document.getElementById('quotaProgress');
const quotaBar = document.getElementById('quotaBar');
const resultsSummary = document.getElementById('resultsSummary');
const exportButton = document.getElementById('exportButton');
const loadingState = document.getElementById('loadingState');
const errorState = document.getElementById('errorState');
const emptyState = document.getElementById('emptyState');
const noResultsState = document.getElementById('noResultsState');
const listErrorMessage = document.getElementById('listErrorMessage');
const mockCollection = document.getElementById('mockCollection');
const mockList = document.getElementById('mockList');
const selectVisibleCheckbox = document.getElementById('selectVisibleCheckbox');
const selectionBar = document.getElementById('selectionBar');
const selectedCount = document.getElementById('selectedCount');
const refreshButton = document.getElementById('refreshButton');

/** 按当前关键词和排序选项计算可见 Mock API。 */
export function filterAndSortMocks(mocks, query, sort) {
  const needle = query.trim().toLocaleLowerCase('zh-CN');
  const filtered = needle
    ? mocks.filter((mock) => `${mock.name}\n${mock.path}\n${mock.response_body}`.toLocaleLowerCase('zh-CN').includes(needle))
    : [...mocks];

  const compareText = (left, right) => String(left).localeCompare(String(right), 'zh-CN', { numeric: true, sensitivity: 'base' });
  const timestamp = (value) => parseTimestamp(value)?.getTime() || 0;
  filtered.sort((left, right) => {
    if (sort === 'updated-desc') return timestamp(right.updated_at) - timestamp(left.updated_at) || compareText(left.name, right.name);
    if (sort === 'created-desc') return timestamp(right.created_at) - timestamp(left.created_at) || right.id - left.id;
    if (sort === 'path-asc') return compareText(left.path, right.path) || left.id - right.id;
    if (sort === 'payload-desc') return textByteLength(right.response_body) - textByteLength(left.response_body) || compareText(left.name, right.name);
    return compareText(left.name, right.name) || left.id - right.id;
  });
  return filtered;
}

/** 更新总量、剩余容量和响应体积统计。 */
export function renderStats(mocks, maxMocks) {
  const safeMax = Math.max(1, Number(maxMocks) || 100);
  const used = mocks.length;
  const remaining = Math.max(0, safeMax - used);
  const bytes = mocks.reduce((total, mock) => total + textByteLength(mock.response_body), 0);
  const percent = Math.min(100, Math.round((used / safeMax) * 100));

  totalCount.textContent = String(used);
  remainingCount.textContent = String(remaining);
  payloadSize.textContent = formatBytes(bytes);
  quotaProgress.setAttribute('aria-valuemax', String(safeMax));
  quotaProgress.setAttribute('aria-valuenow', String(used));
  quotaProgress.setAttribute('aria-valuetext', `已使用 ${used} 个，共 ${safeMax} 个`);
  quotaBar.style.width = `${percent}%`;
  exportButton.disabled = used === 0;
}

/** 返回一枚带统一图标和可访问名称的行操作按钮。 */
function actionButton(action, icon, label, mock, danger = false) {
  const safeLabel = escapeHtml(`${label}：${mock.name}`);
  return `
    <button class="icon-button${danger ? ' icon-button--danger' : ''}" type="button" data-action="${action}" data-id="${mock.id}" aria-label="${safeLabel}" title="${safeLabel}">
      ${iconMarkup(icon)}
    </button>`;
}

/** 将当前可见 Mock API 渲染为响应式列表。 */
export function renderMockList(mocks, selectedIds) {
  mockList.innerHTML = mocks.map((mock) => {
    const name = escapeHtml(mock.name);
    const path = escapeHtml(mock.path);
    const relativeTime = formatRelativeTime(mock.updated_at);
    const absoluteTime = formatAbsoluteTime(mock.updated_at);
    const bytes = formatBytes(textByteLength(mock.response_body));
    const description = describeJson(mock.response_body);
    const selected = selectedIds.has(mock.id);
    return `
      <li class="mock-row" data-id="${mock.id}" data-selected="${selected}">
        <div class="mock-row__select">
          <label class="checkbox-control">
            <input class="mock-checkbox" type="checkbox" data-id="${mock.id}" ${selected ? 'checked' : ''} aria-label="选择 ${name}">
          </label>
        </div>
        <button class="mock-row__identity" type="button" data-action="edit" data-id="${mock.id}" aria-label="编辑 ${name}">
          <span class="mock-row__title">
            <span class="mock-row__name" title="${name}">${name}</span>
            <span class="method-badge">ANY</span>
          </span>
          <code class="mock-row__path">${path}</code>
        </button>
        <div class="mock-row__updated" title="${escapeHtml(absoluteTime)}">
          ${escapeHtml(relativeTime)}
          <span>${escapeHtml(absoluteTime)}</span>
        </div>
        <div class="mock-row__payload">
          ${escapeHtml(bytes)}
          <span>${escapeHtml(description)}</span>
        </div>
        <div class="mock-row__actions">
          ${actionButton('copy-url', 'copy', '复制 URL', mock)}
          ${actionButton('copy-curl', 'terminal', '复制 cURL', mock)}
          ${actionButton('test', 'play', 'GET 测试', mock)}
          ${actionButton('duplicate', 'duplicate', '复制为新接口', mock)}
          ${actionButton('edit', 'edit', '编辑', mock)}
          ${actionButton('delete', 'trash', '删除', mock, true)}
        </div>
      </li>`;
  }).join('');
}

/** 在 loading、error、empty、no-results 和 ready 之间切换列表状态。 */
export function renderListState({ status, mocks, visibleMocks, query, errorMessage = '' }) {
  loadingState.hidden = status !== 'loading';
  errorState.hidden = status !== 'error';
  emptyState.hidden = status !== 'ready' || mocks.length !== 0;
  noResultsState.hidden = status !== 'ready' || mocks.length === 0 || visibleMocks.length !== 0;
  mockCollection.hidden = status !== 'ready' || visibleMocks.length === 0;
  refreshButton.classList.toggle('is-loading', status === 'loading');
  refreshButton.disabled = status === 'loading';

  if (status === 'loading') {
    resultsSummary.textContent = '正在加载接口…';
  } else if (status === 'error') {
    resultsSummary.textContent = '服务同步失败';
    listErrorMessage.textContent = errorMessage || '请检查服务状态后重试。';
  } else if (mocks.length === 0) {
    resultsSummary.textContent = '尚未配置任何接口';
  } else if (visibleMocks.length === mocks.length) {
    resultsSummary.textContent = `共 ${mocks.length} 个接口`;
  } else {
    resultsSummary.textContent = `找到 ${visibleMocks.length} 个接口，共 ${mocks.length} 个${query ? ` · “${query}”` : ''}`;
  }
}

/** 同步行复选框、全选状态和批量操作条。 */
export function updateSelectionUI(visibleMocks, selectedIds) {
  const visibleIds = visibleMocks.map((mock) => mock.id);
  const selectedVisibleCount = visibleIds.filter((id) => selectedIds.has(id)).length;
  selectVisibleCheckbox.checked = visibleIds.length > 0 && selectedVisibleCount === visibleIds.length;
  selectVisibleCheckbox.indeterminate = selectedVisibleCount > 0 && selectedVisibleCount < visibleIds.length;
  selectVisibleCheckbox.disabled = visibleIds.length === 0;

  mockList.querySelectorAll('.mock-checkbox').forEach((checkbox) => {
    const id = Number(checkbox.dataset.id);
    checkbox.checked = selectedIds.has(id);
    checkbox.closest('.mock-row').dataset.selected = String(checkbox.checked);
  });

  selectedCount.textContent = String(selectedIds.size);
  selectionBar.hidden = selectedIds.size === 0;
}
