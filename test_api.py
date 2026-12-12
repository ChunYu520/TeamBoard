"""API 契约自测：对照 API.md / TEST.md 的 T07 等条目。运行：python test_api.py"""
import json
import urllib.error
import urllib.request

BASE = 'http://127.0.0.1:5000'
results = []


def call(method, path, body=None, raw=None, ctype='application/json'):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(BASE + path, data=data, method=method)
    if data is not None and ctype:
        req.add_header('Content-Type', ctype)
    try:
        with urllib.request.urlopen(req) as res:
            return res.status, json.loads(res.read().decode() or 'null')
    except urllib.error.HTTPError as err:
        text = err.read().decode()
        try:
            return err.code, json.loads(text)
        except ValueError:
            return err.code, text


def check(name, ok, detail=''):
    results.append((name, ok, detail))
    print(('PASS' if ok else 'FAIL'), name, detail)


# --- GET ---
status, payload = call('GET', '/api/tasks')
check('GET /api/tasks 返回 200 且 tasks 为数组', status == 200 and isinstance(payload.get('tasks'), list), f'{status} {payload}')
initial = len(payload['tasks'])

# --- 首页 ---
req = urllib.request.urlopen(BASE + '/')
html = req.read().decode()
check('GET / 返回 index.html', req.status == 200 and 'id="task-form"' in html and 'id="done"' in html, f'{req.status}')

# --- POST 正常 ---
status, payload = call('POST', '/api/tasks', {'title': '  写文档  '})
task = payload.get('task') if isinstance(payload, dict) else None
check('POST 成功 201，标题已 trim，status=todo，服务端生成 id',
      status == 201 and task and task['title'] == '写文档' and task['status'] == 'todo' and isinstance(task['id'], str) and len(task['id']) == 36,
      f'{status} {payload}')
tid = task['id'] if task else None

# --- POST 校验 ---
for name, body in [
    ('POST 空白标题 400', {'title': '   '}),
    ('POST 非字符串标题 400', {'title': 123}),
    ('POST 缺 title 400', {}),
    ('POST 81 字符标题 400', {'title': 'a' * 81}),
]:
    status, payload = call('POST', '/api/tasks', body)
    check(name, status == 400 and isinstance(payload.get('error'), str), f'{status} {payload}')

status, payload = call('POST', '/api/tasks', {'title': 'b' * 80})
check('POST 恰好 80 字符标题 201', status == 201, f'{status}')
long_id = payload['task']['id'] if status == 201 else None

status, payload = call('POST', '/api/tasks', raw=b'{bad json')
check('POST 非法 JSON 400', status == 400 and payload.get('error'), f'{status} {payload}')

status, payload = call('POST', '/api/tasks', raw=json.dumps({'title': '无 content-type'}).encode(), ctype=None)
check('POST 非法 JSON（无 content-type）400', status == 400, f'{status} {payload}')

# --- PATCH ---
for st in ('doing', 'done', 'todo'):
    status, payload = call('PATCH', f'/api/tasks/{tid}', {'status': st})
    check(f'PATCH 状态改为 {st} 返回完整任务对象',
          status == 200 and payload.get('task', {}).get('status') == st and payload['task'].get('title') == '写文档',
          f'{status} {payload}')

status, payload = call('PATCH', f'/api/tasks/{tid}', {'status': 'archived'})
check('PATCH 非法状态 400 且有 error', status == 400 and payload.get('error'), f'{status} {payload}')

status, payload = call('PATCH', '/api/tasks/not-exist-id', {'status': 'doing'})
check('PATCH 未知 ID 404 且有 error', status == 404 and payload.get('error'), f'{status} {payload}')

# --- 持久化文件 ---
with open('data/tasks.json', encoding='utf-8') as f:
    saved = json.load(f)
check('data/tasks.json 为数组且包含新建任务', isinstance(saved, list) and any(t['id'] == tid for t in saved), f'{len(saved)} 条')

# --- 无重复：状态切换后仍只有一条 ---
items = [t for t in call('GET', '/api/tasks')[1]['tasks'] if t['title'] == '写文档']
check('状态多次切换后任务不重复', len(items) == 1, f'{len(items)} 条')

# --- DELETE ---
status, payload = call('DELETE', f'/api/tasks/{tid}')
check('DELETE 成功 200 {"success":true}', status == 200 and payload.get('success') is True, f'{status} {payload}')
status, payload = call('DELETE', f'/api/tasks/{tid}')
check('DELETE 不存在的任务 404', status == 404 and payload.get('error'), f'{status} {payload}')

# --- 清理 ---
for leftover in (long_id,):
    if leftover:
        call('DELETE', f'/api/tasks/{leftover}')

status, payload = call('GET', '/api/tasks')
check('清理后任务数恢复', len(payload['tasks']) == initial, f'{len(payload["tasks"])} vs {initial}')

failed = [r for r in results if not r[1]]
print(f'\n{len(results) - len(failed)}/{len(results)} passed')
raise SystemExit(1 if failed else 0)
