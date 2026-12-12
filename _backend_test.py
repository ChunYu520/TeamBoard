"""TeamBoard 后端验收测试（D：app.py）。

以真实 HTTP 请求访问实际启动的 Flask 进程，覆盖 API.md 契约，以及
TEST.md 中可由后端单独验证的条目（T02/T03/T05 后端部分/T06/T07/T08）。

用法（在项目根目录）：
    .\\.venv\\Scripts\\python.exe _backend_test.py

服务在临时目录中启动，使用独立数据文件，不会改动项目 data/tasks.json。
"""

import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
WORK_DIR = Path(tempfile.mkdtemp(prefix='teamboard-test-'))
DATA_DIR = WORK_DIR / 'data'
PORT = 5099
BASE = f'http://127.0.0.1:{PORT}'

results = []


def record(tid, name, passed, detail):
    results.append((tid, name, bool(passed), detail))
    print(f'[{"PASS" if passed else "FAIL"}] {tid} {name} :: {detail}')


def request(method, path, body=None, raw=None, content_type='application/json'):
    data = None
    headers = {}
    if raw is not None:
        data = raw.encode('utf-8')
        headers['Content-Type'] = content_type
    elif body is not None:
        data = json.dumps(body).encode('utf-8')
        headers['Content-Type'] = content_type
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            text = resp.read().decode('utf-8')
            return resp.status, (json.loads(text) if text.strip() else None)
    except urllib.error.HTTPError as exc:
        text = exc.read().decode('utf-8')
        try:
            payload = json.loads(text) if text.strip() else None
        except json.JSONDecodeError:
            payload = text
        return exc.code, payload


def start_server():
    runner = (
        'import sys; sys.path.insert(0, r"%s"); import app; '
        'from pathlib import Path; '
        'app.DATA_DIR = Path(r"%s"); app.DATA_FILE = app.DATA_DIR / "tasks.json"; '
        'app.app.run(host="127.0.0.1", port=%d, use_reloader=False)'
        % (BASE_DIR, DATA_DIR, PORT)
    )
    env = dict(os.environ, PYTHONUTF8='1', PYTHONIOENCODING='utf-8')
    proc = subprocess.Popen([sys.executable, '-c', runner], cwd=str(BASE_DIR),
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)
    for _ in range(100):
        try:
            request('GET', '/api/tasks')
            return proc
        except (urllib.error.URLError, ConnectionError, TimeoutError):
            time.sleep(0.2)
    proc.kill()
    raise SystemExit('服务启动超时')


def stop_server(proc):
    proc.terminate()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()


def run_contract_suite():
    # --- 基础契约 ---
    status, body = request('GET', '/api/tasks')
    record('API-GET', '空库返回 200 与 {"tasks": []}',
           status == 200 and body == {'tasks': []}, f'{status} {body}')

    status, body = request('POST', '/api/tasks', {'title': '写文档'})
    task = (body or {}).get('task') or {}
    try:
        uuid.UUID(str(task.get('id', '')))
        id_ok = True
    except (ValueError, AttributeError, TypeError):
        id_ok = False
    record('T02', '创建任务返回 201 与 id/title/status 完整对象',
           status == 201 and task.get('title') == '写文档' and task.get('status') == 'todo'
           and id_ok and set(task) == {'id', 'title', 'status'}, f'{status} {body}')
    first_id = task.get('id')

    status, body = request('GET', '/api/tasks')
    ids = [t.get('id') for t in (body or {}).get('tasks', [])]
    record('API-LIST', 'GET 返回已创建任务', status == 200 and ids == [first_id], f'{status} {body}')

    # --- 标题校验 T03 ---
    for name, payload, expected in [
        ('空白标题', {'title': '   '}, 400),
        ('空字符串', {'title': ''}, 400),
        ('制表符换行', {'title': '\t\n '}, 400),
        ('81 字符', {'title': '字' * 81}, 400),
        ('数字标题', {'title': 123}, 400),
        ('缺少 title', {}, 400),
    ]:
        status, body = request('POST', '/api/tasks', payload)
        record('T03', f'拒绝{name}',
               status == expected and isinstance((body or {}).get('error'), str), f'{status} {body}')

    status, body = request('POST', '/api/tasks', {'title': '  ' + '字' * 76 + '  '})
    record('T03', 'trim 后恰好 80 字符应接受并去掉首尾空格',
           status == 201 and (body or {}).get('task', {}).get('title') == '字' * 76, f'{status} {body}')
    if status == 201:
        request('DELETE', '/api/tasks/' + body['task']['id'])

    # --- 非法请求体 ---
    status, body = request('POST', '/api/tasks', raw='{not json')
    record('API-BADJSON', '非法 JSON 返回 400 与 error',
           status == 400 and isinstance((body or {}).get('error'), str), f'{status} {body}')

    status, body = request('POST', '/api/tasks', raw='{"title":"x"}', content_type='text/plain')
    record('API-CTYPE', '非 application/json 返回 400',
           status == 400 and isinstance((body or {}).get('error'), str), f'{status} {body}')

    status, body = request('POST', '/api/tasks', raw='["a"]')
    record('API-NOTOBJ', 'JSON 数组请求体返回 400',
           status == 400 and isinstance((body or {}).get('error'), str), f'{status} {body}')

    # --- 状态切换 T04 ---
    for target in ('doing', 'done', 'todo'):
        status, body = request('PATCH', f'/api/tasks/{first_id}', {'status': target})
        t = (body or {}).get('task') or {}
        record('T04', f'PATCH 状态切到 {target}',
               status == 200 and t.get('status') == target and t.get('id') == first_id
               and t.get('title') == '写文档' and set(t) == {'id', 'title', 'status'},
               f'{status} {body}')

    status, body = request('PATCH', f'/api/tasks/{first_id}', {'status': 'archived'})
    record('T07', '非法状态返回 400 与 error',
           status == 400 and isinstance((body or {}).get('error'), str), f'{status} {body}')

    status, body = request('PATCH', f'/api/tasks/{first_id}', {'status': 1})
    record('T07', '非字符串状态返回 400 与 error',
           status == 400 and isinstance((body or {}).get('error'), str), f'{status} {body}')

    status, body = request('PATCH', f'/api/tasks/{first_id}', {'title': '只改标题'})
    record('API-NOSTATUS', 'PATCH 缺少 status 返回 400',
           status == 400 and isinstance((body or {}).get('error'), str), f'{status} {body}')

    status, body = request('GET', '/api/tasks')
    still = [t for t in (body or {}).get('tasks', []) if t['id'] == first_id]
    record('T04', '反复切换后任务不重复且状态为 todo',
           len(still) == 1 and still[0]['status'] == 'todo', f'{body}')

    # --- 未知 ID T07 ---
    missing = str(uuid.uuid4())
    status, body = request('PATCH', f'/api/tasks/{missing}', {'status': 'done'})
    record('T07', 'PATCH 未知 ID 返回 404 与 error',
           status == 404 and isinstance((body or {}).get('error'), str), f'{status} {body}')

    status, body = request('DELETE', f'/api/tasks/{missing}')
    record('T07', 'DELETE 未知 ID 返回 404 与 error',
           status == 404 and isinstance((body or {}).get('error'), str), f'{status} {body}')

    # --- 删除 T05（后端部分）---
    status, body = request('DELETE', f'/api/tasks/{first_id}')
    record('T05', 'DELETE 返回 200 与 {"success": true}',
           status == 200 and body == {'success': True}, f'{status} {body}')

    status, body = request('GET', '/api/tasks')
    record('T05', '删除后不再出现在列表',
           status == 200 and first_id not in [t['id'] for t in body['tasks']], f'{body}')

    status, body = request('DELETE', f'/api/tasks/{first_id}')
    record('T05', '重复删除返回 404', status == 404, f'{status} {body}')

    # --- 特殊字符与中文 T08（后端只负责原样存取；页面转义属 A 的范围）---
    tricky = '<script>alert(1)</script>'
    status, body = request('POST', '/api/tasks', {'title': tricky})
    sid = (body or {}).get('task', {}).get('id')
    status2, body2 = request('GET', '/api/tasks')
    fetched = [t for t in body2['tasks'] if t['id'] == sid]
    record('T08', '标题原样存取（不转义、不截断）',
           status == 201 and fetched and fetched[0]['title'] == tricky, f'{status} {body2}')

    unicode_title = '重庆·团队协作 ✅ emoji 🎉'
    status, body = request('POST', '/api/tasks', {'title': unicode_title})
    uid = (body or {}).get('task', {}).get('id')
    status2, body2 = request('GET', '/api/tasks')
    record('API-I18N', '中文与 emoji 标题无损持久化',
           status == 201 and any(t['id'] == uid and t['title'] == unicode_title
                                 for t in body2['tasks']), f'{status2} {body2}')

    status, body = request('GET', '/api/tasks')
    return body['tasks'] if status == 200 else []


def run_concurrency_suite():
    """并发创建/读取，检查锁与原子写入未导致数据丢失或损坏。"""
    n = 40
    created, errors = [], []

    def worker(i):
        status, body = request('POST', '/api/tasks', {'title': f'并发任务 {i}'})
        if status == 201:
            created.append(body['task']['id'])
        else:
            errors.append((status, body))

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    status, body = request('GET', '/api/tasks')
    listed = {t['id'] for t in (body or {}).get('tasks', [])}
    record('CONC', f'{n} 个并发 POST 全部成功且无丢失',
           len(created) == n and not errors and set(created) <= listed,
           f'创建 {len(created)} 条，错误 {len(errors)} 条，列表 {len(listed)} 条')

    # 并发 PATCH 不同任务 + DELETE，随后检查文件仍是合法 JSON
    if created:
        del_ids = created[:10]
        threads = []
        for i, tid in enumerate(created[10:]):
            t = threading.Thread(target=request, args=('PATCH', f'/api/tasks/{tid}', {'status': 'done'}))
            threads.append(t)
        for tid in del_ids:
            threads.append(threading.Thread(target=request, args=('DELETE', f'/api/tasks/{tid}')))
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        try:
            with open(DATA_DIR / 'tasks.json', encoding='utf-8') as fp:
                data = json.load(fp)
            file_tasks = data.get('tasks') if isinstance(data, dict) else data
            file_ok = isinstance(file_tasks, list)
        except (OSError, json.JSONDecodeError) as exc:
            file_ok, file_tasks = False, str(exc)

        status, body = request('GET', '/api/tasks')
        api_ids = [t['id'] for t in body['tasks']]
        record('CONC', '并发 PATCH/DELETE 后数据文件合法且与 API 一致',
               file_ok and sorted(api_ids) == sorted(t['id'] for t in file_tasks)
               and not any(tid in api_ids for tid in del_ids)
               and len(api_ids) == len(set(api_ids)),
               f'API {len(api_ids)} 条，文件 {len(file_tasks) if file_ok else "解析失败"} 条')


def run_reload_through_api_check():
    """验证写入的是有效 JSON 并且重启后能读回（T06 的后端部分）。"""
    return request('GET', '/api/tasks')


def main():
    server = start_server()
    try:
        run_contract_suite()
        run_concurrency_suite()
        status, before = request('GET', '/api/tasks')
        expected = sorted(t['id'] for t in before['tasks'])
    finally:
        stop_server(server)

    # --- T06 重启持久化 ---
    server = start_server()
    try:
        status, after = request('GET', '/api/tasks')
        actual = sorted(t['id'] for t in (after or {}).get('tasks', []))
        record('T06', '重启服务后任务仍在（%d 条）' % len(expected),
               status == 200 and actual == expected, f'重启前 {len(expected)} 条，重启后 {len(actual)} 条')
    finally:
        stop_server(server)

    passed = sum(1 for r in results if r[2])
    total = len(results)
    print(f'\n合计 {passed}/{total} 通过')
    failed = [r for r in results if not r[2]]
    if failed:
        print('失败用例：')
        for tid, name, _ok, detail in failed:
            print(f'  - [{tid}] {name}: {detail}')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
