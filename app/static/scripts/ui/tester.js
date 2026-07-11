import { buildCurl, copyText } from '../utils.js';

const dialog = document.getElementById('testDialog');
const title = document.getElementById('testDialogTitle');
const endpoint = document.getElementById('testEndpoint');
const closeButton = document.getElementById('testCloseButton');
const copyUrlButton = document.getElementById('testCopyUrlButton');
const copyCurlButton = document.getElementById('testCopyCurlButton');
const runButton = document.getElementById('runTestButton');
const result = document.getElementById('testResult');
const status = document.getElementById('testStatus');
const duration = document.getElementById('testDuration');
const contentType = document.getElementById('testContentType');
const responseBody = document.getElementById('testResponseBody');

let activeMock = null;
let notify = null;

/** 返回当前测试接口的绝对 URL。 */
function activeUrl() {
  return activeMock ? `${window.location.origin}${activeMock.path}` : '';
}

/** 初始化 GET 测试台的复制、请求与关闭事件。 */
export function initializeTester(showToast) {
  notify = showToast;
  closeButton.addEventListener('click', () => dialog.close());
  copyUrlButton.addEventListener('click', async () => {
    try {
      await copyText(activeUrl());
      notify('接口 URL 已复制', { tone: 'success' });
    } catch (error) {
      notify(error.message, { tone: 'danger' });
    }
  });
  copyCurlButton.addEventListener('click', async () => {
    try {
      await copyText(buildCurl(activeUrl()));
      notify('GET cURL 命令已复制', { tone: 'success' });
    } catch (error) {
      notify(error.message, { tone: 'danger' });
    }
  });
  runButton.addEventListener('click', runTest);
}

/** 请求当前 Mock URL 并展示状态、耗时、内容类型和响应体。 */
async function runTest() {
  if (!activeMock) return;
  runButton.disabled = true;
  runButton.classList.add('is-loading');
  status.textContent = '请求中…';
  duration.textContent = '';
  contentType.textContent = '';
  responseBody.textContent = '正在等待响应…';
  result.dataset.tone = '';
  const startedAt = performance.now();

  try {
    const response = await fetch(activeUrl(), { method: 'GET', cache: 'no-store' });
    const elapsed = Math.round(performance.now() - startedAt);
    const type = response.headers.get('content-type') || '未知类型';
    const rawBody = await response.text();
    let displayedBody = rawBody;
    try {
      displayedBody = JSON.stringify(JSON.parse(rawBody), null, 2);
    } catch {
      // 非 JSON 响应按原文展示。
    }
    status.textContent = `${response.status} ${response.statusText || ''}`.trim();
    duration.textContent = `${elapsed} ms`;
    contentType.textContent = type.split(';')[0];
    responseBody.textContent = displayedBody || '（空响应体）';
    result.dataset.tone = response.ok ? 'success' : 'danger';
  } catch (error) {
    status.textContent = '网络错误';
    duration.textContent = `${Math.round(performance.now() - startedAt)} ms`;
    responseBody.textContent = error.message || '请求未能完成';
    result.dataset.tone = 'danger';
  } finally {
    runButton.disabled = false;
    runButton.classList.remove('is-loading');
  }
}

/** 打开指定 Mock API 的 GET 测试台。 */
export function openTester(mock) {
  activeMock = mock;
  title.textContent = `测试：${mock.name}`;
  endpoint.textContent = activeUrl();
  status.textContent = '等待请求';
  duration.textContent = '';
  contentType.textContent = '';
  responseBody.textContent = '点击“发送请求”查看实时响应。';
  result.dataset.tone = '';
  if (!dialog.open) dialog.showModal();
  queueMicrotask(() => runButton.focus());
}
