// 真实浏览器端到端验收（Chrome CDP）：覆盖 TEST.md 的 T01–T09。
// 前置：python app.py 已运行；已用 --remote-debugging-port 启动 Chrome。
// 运行：node e2e_chrome.mjs [port] [outDir]
import http from 'node:http';
import { writeFileSync, mkdirSync } from 'node:fs';

const CDP_PORT = Number(process.argv[2] || 9333);
const OUT = process.argv[3] || 'shots';
const APP = 'http://127.0.0.1:5000';
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  [' + detail + ']' : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const getJson = (url) => new Promise((resolve, reject) => {
  http.get(url, (res) => {
    let d = '';
    res.on('data', (c) => (d += c));
    res.on('end', () => resolve(JSON.parse(d)));
  }).on('error', reject);
});

const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
const page = targets.find((t) => t.type === 'page');
if (!page) throw new Error('未找到可用的 Chrome 页面目标');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let seq = 0;
const pending = new Map();
const consoleErrors = [];
const pageErrors = [];
ws.onmessage = (msg) => {
  const data = JSON.parse(msg.data);
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    data.error ? reject(new Error(JSON.stringify(data.error))) : resolve(data.result);
  } else if (data.method === 'Runtime.consoleAPICalled' && data.params.type === 'error') {
    consoleErrors.push(data.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
  } else if (data.method === 'Runtime.exceptionThrown') {
    pageErrors.push(data.params.exceptionDetails.text + ' ' + (data.params.exceptionDetails.exception?.description || ''));
  }
};
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}

async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, 'base64'));
}

async function api(path, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(APP + path);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: opts.method || 'GET', headers: opts.headers || {} }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable').catch(() => {});
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

// 清空历史数据，从空库开始
for (const t of JSON.parse((await api('/api/tasks')).body).tasks) await api('/api/tasks/' + t.id, { method: 'DELETE' });

// 对话框处理：初始为取消
let dialogAction = 'dismiss';
const dialogs = [];
ws.addEventListener('message', (msg) => {
  const data = JSON.parse(msg.data);
  if (data.method === 'Page.javascriptDialogOpening') {
    dialogs.push(data.params.message);
    send('Page.handleJavaScriptDialog', { accept: dialogAction === 'accept' }).catch(() => {});
  }
});

async function reload() {
  await send('Page.navigate', { url: APP + '/' });
  await sleep(900);
}
const state = () => evaluate(`({
  todo: [...document.querySelectorAll('#todo .task-card .task-title')].map(e => e.textContent),
  doing: [...document.querySelectorAll('#doing .task-card .task-title')].map(e => e.textContent),
  done: [...document.querySelectorAll('#done .task-card .task-title')].map(e => e.textContent),
  empty: [...document.querySelectorAll('.board-empty')].map(e => e.textContent),
  message: document.getElementById('message').textContent,
  messageError: document.getElementById('message').classList.contains('message-error'),
  cards: document.querySelectorAll('.task-card').length,
  cols: getComputedStyle(document.querySelector('.board')).gridTemplateColumns,
});`);
const setTitle = (v) => evaluate(`(() => { const i = document.getElementById('task-title'); i.value = ${JSON.stringify(v)}; return i.value.length; })()`);
const submit = () => evaluate(`document.getElementById('task-form').requestSubmit(), true`);
const pick = (col, value, idx = 0) => evaluate(`(() => {
  const s = document.querySelectorAll('#${col} select.task-status')[${idx}];
  if (!s) return 'no-select';
  s.value = '${value}';
  s.dispatchEvent(new Event('change', { bubbles: true }));
  return s.dataset.id;
})()`);
const clickDelete = (col, idx = 0) => evaluate(`(() => {
  const b = document.querySelectorAll('#${col} button.task-delete')[${idx}];
  if (!b) return 'no-button';
  b.click();
  return b.dataset.id;
})()`);

// ---------- T01 ----------
await reload();
let s = await state();
check('T01 空库：三列可见', (await evaluate(`['todo','doing','done'].map(id => !!document.getElementById(id))`)).every(Boolean));
check('T01 空库：三列显示空状态提示', s.empty.length === 3, s.empty.join('|'));
check('T01 页面无 JS 错误', pageErrors.length === 0 && consoleErrors.length === 0, [...pageErrors, ...consoleErrors].join(' ; '));
await shot('T01-empty-board');

// ---------- T02 ----------
await setTitle('写文档');
await submit();
await sleep(700);
s = await state();
check('T02 创建“写文档”后待处理列出现任务', s.todo.length === 1 && s.todo[0] === '写文档', JSON.stringify(s.todo));
check('T02 创建成功后输入框清空', (await evaluate(`document.getElementById('task-title').value`)) === '');
await shot('T02-after-create');

// ---------- T03 ----------
await setTitle('   ');
await submit();
await sleep(500);
let s2 = await state();
check('T03 空白标题被拒绝并提示', s2.todo.length === 1 && s2.message.length > 0 && s2.messageError, s2.message);
await setTitle('长'.repeat(80));
await submit();
await sleep(600);
s = await state();
check('T03 80 字符标题可创建', s.todo.length === 2, JSON.stringify(s.todo.map((t) => t.length)));
await setTitle('超'.repeat(81));
await evaluate(`document.getElementById('task-title').removeAttribute('maxlength')`);
await submit();
await sleep(500);
s = await state();
check('T03 81 字符标题被拒绝并提示', s.todo.length === 2 && s.message.includes('80'), s.message);
await evaluate(`document.getElementById('task-title').setAttribute('maxlength','80')`);
// 清掉 80 字符任务，保持后续状态清晰
await api('/api/tasks/' + (await evaluate(`document.querySelectorAll('#todo button.task-delete')[1].dataset.id`)), { method: 'DELETE' });

// ---------- T08 ----------
await setTitle('<script>alert(1)</script>');
await submit();
await sleep(700);
const xss = await evaluate(`(() => {
  const card = [...document.querySelectorAll('.task-card')].find(c => c.querySelector('.task-title').textContent === '<script>alert(1)</script>');
  return card ? { found: true, scripts: card.querySelectorAll('script').length, text: card.querySelector('.task-title').textContent } : { found: false };
})()`);
check('T08 <script> 作为普通文字显示，不执行', xss.found && xss.scripts === 0 && xss.text === '<script>alert(1)</script>', JSON.stringify(xss));
check('T08 无 alert（对话框未出现）', dialogs.length === 0, dialogs.join('|'));
await shot('T03-T08-validation-and-xss');

// ---------- T04 ----------
await api('/api/tasks/' + (await evaluate(`document.querySelectorAll('#todo button.task-delete')[1].dataset.id`)), { method: 'DELETE' });
await reload();
await pick('todo', 'doing');
await sleep(700);
s = await state();
check('T04 切到 doing：任务出现在进行中列', s.doing.length === 1 && s.todo.length === 0, `todo=${s.todo} doing=${s.doing}`);
await pick('doing', 'done');
await sleep(700);
s = await state();
check('T04 切到 done：任务出现在已完成列', s.done.length === 1 && s.doing.length === 0 && s.todo.length === 0, `done=${s.done}`);
await pick('done', 'todo');
await sleep(700);
s = await state();
check('T04 回到 todo：任务回到待处理列且无重复', s.cards === 1 && s.todo.length === 1, `cards=${s.cards} todo=${s.todo}`);
// 切回进行中做视觉截图
await pick('todo', 'doing');
await sleep(600);
await setTitle('整理需求清单');
await submit();
await sleep(500);
await pick('todo', 'doing', 0);
await sleep(600);
await setTitle('发布 v0.1');
await submit();
await sleep(500);
await pick('todo', 'done');
await sleep(600);
await shot('T04-three-columns');

// ---------- T05 ----------
dialogAction = 'dismiss';
await clickDelete('doing');
await sleep(700);
s = await state();
check('T05 删除时弹出确认框', dialogs.some((d) => d.includes('确定删除')), dialogs[dialogs.length - 1] || '无对话框');
check('T05 点取消后任务保留', s.cards === 3, `cards=${s.cards}`);
dialogAction = 'accept';
await clickDelete('doing');
await sleep(800);
s = await state();
check('T05 点确认后任务消失', s.cards === 2, `cards=${s.cards}`);

// ---------- T06 ----------
await reload();
s = await state();
check('T06 刷新页面后数据保留', s.cards === 2, `cards=${s.cards}`);

// ---------- T09a 服务端失败（模拟 PATCH 返回 500） ----------
// 先采集服务端真实状态，失败后界面必须与之保持一致。
// 确保待处理列有任务（T04/T05 之后位置不固定）。
const parked = JSON.parse((await api('/api/tasks')).body).tasks.find((t) => t.status !== 'todo')
  || JSON.parse((await api('/api/tasks')).body).tasks[0];
if (parked) await api('/api/tasks/' + parked.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'todo' }) });
await reload();
const beforeT09 = JSON.parse((await api('/api/tasks')).body).tasks;
await evaluate(`(() => {
  const realFetch = window.fetch;
  window.__realFetch = realFetch;
  window.fetch = (url, opts = {}) => {
    const m = (opts.method || 'GET').toUpperCase();
    if (m === 'PATCH' || m === 'POST' || m === 'DELETE') {
      return Promise.resolve(new Response(JSON.stringify({ error: '模拟服务端错误' }), { status: 500, headers: { 'Content-Type': 'application/json' } }));
    }
    return realFetch(url, opts);
  };
  return true;
})()`);
// 记录 actions.js 的行为：等到它最后一次 refresh 完成再断言。
const fakeId = await evaluate(`(() => {
  window.__refreshed = 0;
  const real = window.refreshBoard;
  window.refreshBoard = async (...a) => { const r = await real(...a); window.__refreshed++; return r; };
  const s = document.querySelector('#todo select.task-status');
  s.value = 'done';
  s.dispatchEvent(new Event('change', { bubbles: true }));
  return s.dataset.id;
})()`);
await sleep(1200);
s = await state();
const afterT09 = JSON.parse((await api('/api/tasks')).body).tasks;
const countBy = (st) => arr => arr.filter((x) => x === st).length;
const serverCounts = [countBy('todo')(afterT09.map((t) => t.status)), countBy('doing')(afterT09.map((t) => t.status)), countBy('done')(afterT09.map((t) => t.status))];
const uiCounts = [s.todo.length, s.doing.length, s.done.length];
const layoutSame = JSON.stringify(serverCounts) === JSON.stringify(uiCounts);
check('T09 操作失败：显示错误提示（含服务端原因）', s.message.includes('修改状态失败') && s.messageError && s.message.includes('模拟服务端错误'), s.message);
check('T09 操作失败：不伪造成功，界面与服务端一致',
  afterT09.length === beforeT09.length && layoutSame && s.cards === 2 && s.todo.length === 1,
  `server=${JSON.stringify(afterT09.map((t) => t.status))} ui todo=${s.todo.length} doing=${s.doing.length} done=${s.done.length}`);
check('T09 操作失败后仍触发刷新还原状态', (await evaluate('window.__refreshed')) >= 1);
await shot('T09-error-message');

// ---------- T09b 网络中断 ----------
await evaluate(`window.fetch = () => Promise.reject(new Error('network down')); true`);
await sleep(50);
await setTitle('离线任务');
await submit();
await sleep(800);
s = await state();
const inputVal = await evaluate(`document.getElementById('task-title').value`);
check('T09 网络失败：提示错误且不清空输入', s.message.includes('失败') && inputVal === '离线任务', s.message);
await evaluate(`window.fetch = window.__realFetch; document.getElementById('task-title').value = ''; true`);
await reload();

// ---------- 响应式 ----------
await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 1, mobile: true });
await sleep(400);
const narrow = await evaluate(`getComputedStyle(document.querySelector('.board')).gridTemplateColumns`);
check('窄屏下看板变为单列', !narrow.includes(' '), narrow);
await shot('responsive-mobile');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(300);
await shot('desktop-final');

check('全程无未捕获 JS 异常', pageErrors.length === 0, pageErrors.join(' ; '));
console.log(consoleErrors.length ? '\n控制台错误（含 T09 故意触发的模拟失败）：\n' + consoleErrors.join('\n') : '');
console.log(failures === 0 ? '\nALL BROWSER CHECKS PASSED' : `\n${failures} BROWSER CHECK(S) FAILED`);
ws.close();
process.exit(failures === 0 ? 0 : 1);
