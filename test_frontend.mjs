// 前端逻辑自测：极简 DOM 桩 + 真实后端，验证 board.js / create.js / actions.js 与公共契约。
// 无第三方依赖。先启动 `python app.py`，再运行：node test_frontend.mjs
import { readFileSync } from 'node:fs';
import http from 'node:http';

const BASE = 'http://127.0.0.1:5000';
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  [' + detail + ']' : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 真实 HTTP（绕过伪 fetch） ----------
function rawCall(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = http.request(
      { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: opts.method || 'GET', headers: opts.headers || {} },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, body: data }));
      }
    );
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

// ---------- 极简 DOM ----------
class El {
  constructor(tag) {
    this.tag = tag.toLowerCase();
    this.children = [];
    this.parent = null;
    this.attrs = {};
    this.dataset = {};
    this._text = '';
    this.value = '';
    this.disabled = false;
    this.listeners = {};
    this.classList = {
      _s: new Set(),
      add: (...c) => c.forEach((x) => this.classList._s.add(x)),
      remove: (...c) => c.forEach((x) => this.classList._s.delete(x)),
      contains: (c) => this.classList._s.has(c),
      toggle: (c, on) => {
        const want = on === undefined ? !this.classList._s.has(c) : !!on;
        want ? this.classList._s.add(c) : this.classList._s.delete(c);
        return want;
      },
    };
  }
  get className() { return [...this.classList._s].join(' '); }
  set className(v) { this.classList._s = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = v; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; }
  setAttribute(k, v) { if (k === 'class') this.className = v; else this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  append(...cs) { cs.forEach((c) => this.appendChild(c)); }
  replaceChildren(...cs) { this.children = []; this._text = ''; cs.forEach((c) => this.appendChild(c)); }
  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
  focus() {}
  matches(sel) { return matches(this, sel); }
  closest(sel) {
    for (let n = this; n && n.tag; n = n.parent) if (n !== DOC && matches(n, sel)) return n;
    return null;
  }
  querySelector(sel) { return find(this, sel)[0] || null; }
  querySelectorAll(sel) { return find(this, sel); }
}

function parseSel(sel) {
  const m = sel.trim().match(/^([\w-]*)(.*)$/);
  const classes = [...(m[2].match(/\.([\w-]+)/g) || [])].map((s) => s.slice(1));
  const attr = (m[2].match(/\[([\w-]+)(?:="([^"]*)")?\]/g) || []).map((s) => {
    const a = s.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
    return [a[1], a[2]];
  });
  return { tag: m[1] ? m[1].toLowerCase() : null, classes, attr };
}
function matches(el, sel) {
  return sel.split(',').some((one) => {
    const p = parseSel(one);
    if (p.tag && el.tag !== p.tag) return false;
    if (!p.classes.every((c) => el.classList.contains(c))) return false;
    return p.attr.every(([k, v]) => (v === undefined ? el.getAttribute(k) !== null : el.getAttribute(k) === v));
  });
}
function find(root, sel) {
  const out = [];
  const walk = (n) => n.children.forEach((c) => { if (matches(c, sel)) out.push(c); walk(c); });
  walk(root);
  return out;
}

const DOC_LISTENERS = {};
class Doc {
  tag = '#doc';
  children = [];
  addEventListener(t, fn) { (DOC_LISTENERS[t] ||= []).push(fn); }
  dispatch(type, target) {
    const ev = { type, target, preventDefault() {}, stopPropagation() {} };
    for (const fn of DOC_LISTENERS[type] || []) fn(ev);
  }
}
const DOC = new Doc();

// 按 templates/index.html 骨架搭建（保持契约结构）
const body = new El('body');
const form = new El('form'); form.id = 'task-form';
const input = new El('input'); input.id = 'task-title';
const submitBtn = new El('button'); submitBtn.setAttribute('type', 'submit');
form.append(input, submitBtn);
const message = new El('p'); message.id = 'message';
const boardError = new El('p'); boardError.id = 'board-error';
body.append(form, message, boardError);
const boardEl = new El('main'); boardEl.className = 'board';
const COL = {};
for (const s of ['todo', 'doing', 'done']) {
  const sec = new El('section');
  const div = new El('div'); div.id = s;
  sec.appendChild(div);
  boardEl.appendChild(sec);
  COL[s] = div;
}
body.appendChild(boardEl);

const BY_ID = { 'task-form': form, 'task-title': input, message, 'board-error': boardError, todo: COL.todo, doing: COL.doing, done: COL.done };
globalThis.document = {
  addEventListener: (t, fn) => (DOC_LISTENERS[t] ||= []).push(fn),
  getElementById: (id) => BY_ID[id] || null,
  createElement: (tag) => new El(tag),
};
globalThis.window = globalThis;
let confirmAnswer = true;
globalThis.confirm = () => confirmAnswer;

// ---------- 可注入故障的 fetch ----------
let failMode = null; // null | 'patch' | 'all'
globalThis.fetch = async (url, opts = {}) => {
  const method = (opts.method || 'GET').toUpperCase();
  if (failMode === 'all') throw new Error('network down');
  if (failMode === 'patch' && method === 'PATCH') {
    return { ok: false, status: 500, json: async () => ({ error: '模拟失败' }) };
  }
  const res = await rawCall(BASE + url, opts);
  return { ok: res.ok, status: res.status, json: async () => JSON.parse(res.body || 'null') };
};

// ---------- 载入被测算脚本（顺序同 index.html） ----------
const src = (f) => readFileSync(f, 'utf8');
(0, eval)(src('static/board.js'));
(0, eval)(src('static/create.js'));
(0, eval)(src('static/actions.js'));

const cardCount = (s) => COL[s].querySelectorAll('.task-card').length;
const cards = (s) => COL[s].querySelectorAll('.task-card');
const submitForm = () => { const ev = { type: 'submit', target: form, preventDefault() {} }; form.listeners.submit.forEach((fn) => fn(ev)); };

// 清空历史数据，保证从空库开始
for (const t of JSON.parse((await rawCall(BASE + '/api/tasks')).body).tasks) {
  await rawCall(BASE + '/api/tasks/' + t.id, { method: 'DELETE' });
}

DOC.dispatch('DOMContentLoaded');
await sleep(300);

// T01
check('T01 空库：三列均渲染空状态', ['todo', 'doing', 'done'].every((s) => COL[s].querySelectorAll('.board-empty').length === 1),
  ['todo', 'doing', 'done'].map((s) => COL[s].textContent).join(' | '));
check('T01 页面无消息错误', !message.classList.contains('message-error'), message.textContent);

// T02
input.value = '  写文档  ';
submitForm();
await sleep(400);
check('T02 创建“写文档”出现在待处理列', cardCount('todo') === 1 && COL.todo.textContent.includes('写文档'), COL.todo.textContent);
check('T02 成功后清空输入', input.value === '');
check('T02 成功反馈写入 #message', message.textContent.includes('已创建'), message.textContent);

// T08
input.value = '<script>alert(1)</script>';
submitForm();
await sleep(400);
const evil = cards('todo').find((c) => c.textContent.includes('<script>alert(1)</script>'));
check('T08 <script> 标题按纯文本渲染（无 script 节点）', !!evil && evil.querySelector('script') === null, evil ? evil.textContent : '未找到');

// T03
input.value = '   ';
const beforeSubmit = cardCount('todo');
message.textContent = '';
submitForm();
await sleep(200);
check('T03 空白标题被拒绝且不新增任务', cardCount('todo') === beforeSubmit && message.textContent.includes('不能为空'), message.textContent);
input.value = 'x'.repeat(81);
message.textContent = '';
submitForm();
await sleep(200);
check('T03 超过 80 字符被前端拒绝', cardCount('todo') === beforeSubmit && message.textContent.includes('80'), message.textContent);

// 公共契约元素
const first = cards('todo').find((c) => c.classList.contains('task-card'));
const sel0 = first.querySelector('select.task-status');
const del0 = first.querySelector('button.task-delete');
check('契约：task-status 有 data-id 且 value=当前状态', sel0 && sel0.dataset.id === first.dataset.id && sel0.value === 'todo', sel0 && sel0.dataset.id);
check('契约：task-delete 有 data-id', del0 && del0.dataset.id === first.dataset.id, del0 && del0.dataset.id);

// T04
let sel = COL.todo.querySelector('select.task-status');
sel.value = 'doing';
DOC.dispatch('change', sel);
await sleep(400);
check('T04 切到 doing：进行中出现 1 条，待处理剩 1 条', cardCount('doing') === 1 && cardCount('todo') === 1, `todo=${cardCount('todo')} doing=${cardCount('doing')}`);

sel = COL.doing.querySelector('select.task-status');
sel.value = 'done';
DOC.dispatch('change', sel);
await sleep(400);
check('T04 切到 done：已完成出现 1 条', cardCount('done') === 1, `done=${cardCount('done')}`);

sel = COL.done.querySelector('select.task-status');
sel.value = 'todo';
DOC.dispatch('change', sel);
await sleep(400);
check('T04 回到 todo 且无重复任务', cardCount('todo') === 2 && cardCount('doing') === 0 && cardCount('done') === 0, `todo=${cardCount('todo')} doing=${cardCount('doing')} done=${cardCount('done')}`);

// T05
const victim = cards('todo')[0];
const titleOfVictim = victim.querySelector('.task-title').textContent;
const victimDel = victim.querySelector('button.task-delete');
confirmAnswer = false;
DOC.dispatch('click', victimDel);
await sleep(300);
check('T05 取消确认：任务保留', cardCount('todo') === 2, `todo=${cardCount('todo')}`);
confirmAnswer = true;
DOC.dispatch('click', victimDel);
await sleep(400);
const remaining = cards('todo').map((c) => c.querySelector('.task-title').textContent);
check('T05 确认删除：任务消失', cardCount('todo') === 1 && !remaining.includes(titleOfVictim), remaining.join(','));

// T09
failMode = 'patch';
sel = COL.todo.querySelector('select.task-status');
sel.value = 'done';
message.textContent = '';
DOC.dispatch('change', sel);
await sleep(400);
check('T09 PATCH 失败：错误提示 + message-error', message.textContent.includes('失败') && message.classList.contains('message-error'), message.textContent);
const afterFail = await window.refreshBoard();
check('T09 失败后刷新：任务仍在待处理列', afterFail && cardCount('todo') === 1 && cardCount('done') === 0, `todo=${cardCount('todo')} done=${cardCount('done')}`);

failMode = 'all';
input.value = '离线任务';
message.textContent = '';
submitForm();
await sleep(300);
check('T09 网络失败：提示错误且不清空输入（不伪造成功）', message.textContent.includes('失败') && input.value === '离线任务', message.textContent);
const loadOk = await window.refreshBoard();
check('T09 GET 失败：独立区域提示看板加载失败', loadOk === false && boardError.textContent.includes('加载失败') && boardError.classList.contains('message-error'), boardError.textContent);
check('T09 GET 失败不覆盖 #message 中的操作失败原因', message.textContent.includes('创建失败'), message.textContent);

// 关键场景：操作失败的原因刚写入，紧接着的刷新也失败 —— 原因必须仍可见。
message.textContent = '';
const stillCard = cards('todo')[0];
if (stillCard) {
  const delBtn = stillCard.querySelector('button.task-delete');
  confirmAnswer = true;
  DOC.dispatch('click', delBtn);
  await sleep(300);
  check('T09 操作失败原因在刷新也失败后仍可见', message.textContent.includes('删除失败'), message.textContent || '(空)');
}
failMode = null;
const recovered = await window.refreshBoard();
check('恢复后清除加载错误提示', recovered === true && boardError.textContent === '', boardError.textContent);

// 收尾清理
await window.refreshBoard();
for (const c of [...cards('todo'), ...cards('doing'), ...cards('done')]) {
  await rawCall(BASE + '/api/tasks/' + c.dataset.id, { method: 'DELETE' });
}
await window.refreshBoard();
check('清理后回到空看板', COL.todo.querySelectorAll('.board-empty').length === 1 && cardCount('todo') === 0);

console.log(failures === 0 ? '\nALL FRONTEND CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
