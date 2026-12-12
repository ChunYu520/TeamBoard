"""TeamBoard 后端：REST API + JSON 文件持久化（契约见 API.md）。

D 的独占范围只有本文件，因此不改 templates/index.html 与其他成员的文件。
"""

import json
import os
import tempfile
import threading
import uuid
from pathlib import Path

from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / 'data'
DATA_FILE = DATA_DIR / 'tasks.json'

STATUSES = ('todo', 'doing', 'done')
TITLE_MIN_LEN = 1
TITLE_MAX_LEN = 80

# 单进程内的读改写使用同一把可重入锁；练习不要求多进程安全。
_store_lock = threading.RLock()


class StoreError(Exception):
    """持久化层错误，用于区分“写入失败”与“请求非法”。"""


# ---------------------------------------------------------------- 持久化


def _read_tasks_locked():
    """在已持有锁的前提下读取任务列表；文件不存在视为空库。"""
    try:
        with open(DATA_FILE, 'r', encoding='utf-8') as fp:
            content = fp.read()
    except FileNotFoundError:
        return []
    except OSError as exc:
        raise StoreError(f'读取任务数据失败：{exc.strerror or exc}') from exc
    if not content.strip():
        return []
    try:
        data = json.loads(content)
    except json.JSONDecodeError as exc:
        raise StoreError(f'任务数据文件格式损坏：{exc}') from exc
    if isinstance(data, dict) and 'tasks' in data:
        data = data['tasks']
    if not isinstance(data, list):
        raise StoreError('任务数据文件格式损坏：根节点应为任务数组')
    tasks = []
    for item in data:
        if isinstance(item, dict) and isinstance(item.get('id'), str):
            tasks.append({
                'id': item['id'],
                'title': item.get('title', ''),
                'status': item.get('status', 'todo'),
            })
    return tasks


def _write_tasks_locked(tasks):
    """先写临时文件再原子替换，避免中途失败留下半截文件。需持有锁。"""
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        fd, tmp_path = tempfile.mkstemp(
            prefix='tasks-', suffix='.tmp', dir=str(DATA_DIR))
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as fp:
                json.dump({'tasks': tasks}, fp, ensure_ascii=False, indent=2)
                fp.flush()
                os.fsync(fp.fileno())
            os.replace(tmp_path, DATA_FILE)
        except BaseException:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
            raise
    except OSError as exc:
        raise StoreError(f'保存任务数据失败：{exc.strerror or exc}') from exc


# ---------------------------------------------------------------- 请求工具


def _error(message, status):
    return jsonify(error=message), status


def _parse_json_body():
    """返回 (数据, 错误响应)。只接受 JSON 对象。"""
    if not request.is_json:
        return None, _error('请求必须使用 Content-Type: application/json', 400)
    data = request.get_json(silent=True)
    if data is None:
        return None, _error('请求体不是合法的 JSON', 400)
    if not isinstance(data, dict):
        return None, _error('请求体必须是 JSON 对象', 400)
    return data, None


def _validate_title(raw_title):
    """返回 (标题, 错误响应)。标题必须为字符串，trim 后 1–80 字符。"""
    if not isinstance(raw_title, str):
        return None, _error('标题必须是字符串', 400)
    title = raw_title.strip()
    if len(title) < TITLE_MIN_LEN:
        return None, _error('标题不能为空', 400)
    if len(title) > TITLE_MAX_LEN:
        return None, _error(f'标题长度不能超过 {TITLE_MAX_LEN} 个字符', 400)
    return title, None


def _validate_status(raw_status):
    if not isinstance(raw_status, str):
        return None, _error('状态必须是字符串', 400)
    if raw_status not in STATUSES:
        return None, _error(
            f'状态必须是 {"、".join(STATUSES)} 之一', 400)
    return raw_status, None


# ---------------------------------------------------------------- 路由


@app.get('/')
def index():
    return render_template('index.html')


@app.get('/api/tasks')
def list_tasks():
    try:
        with _store_lock:
            tasks = _read_tasks_locked()
    except StoreError as exc:
        return _error(str(exc), 500)
    return jsonify(tasks=tasks), 200


@app.post('/api/tasks')
def create_task():
    data, error = _parse_json_body()
    if error:
        return error
    title, error = _validate_title(data.get('title'))
    if error:
        return error

    task = {'id': str(uuid.uuid4()), 'title': title, 'status': 'todo'}
    try:
        with _store_lock:
            tasks = _read_tasks_locked()
            tasks.append(task)
            _write_tasks_locked(tasks)
    except StoreError as exc:
        # 写入失败绝不报告成功。
        return _error(str(exc), 500)
    return jsonify(task=task), 201


@app.patch('/api/tasks/<task_id>')
def update_task(task_id):
    data, error = _parse_json_body()
    if error:
        return error
    if 'status' not in data:
        return _error('缺少 status 字段', 400)
    status, error = _validate_status(data.get('status'))
    if error:
        return error

    try:
        with _store_lock:
            tasks = _read_tasks_locked()
            for task in tasks:
                if task['id'] == task_id:
                    task['status'] = status
                    _write_tasks_locked(tasks)
                    return jsonify(task=task), 200
    except StoreError as exc:
        return _error(str(exc), 500)
    return _error('任务不存在', 404)


@app.delete('/api/tasks/<task_id>')
def delete_task(task_id):
    try:
        with _store_lock:
            tasks = _read_tasks_locked()
            remaining = [t for t in tasks if t['id'] != task_id]
            if len(remaining) == len(tasks):
                return _error('任务不存在', 404)
            _write_tasks_locked(remaining)
    except StoreError as exc:
        return _error(str(exc), 500)
    return jsonify(success=True), 200


# ---------------------------------------------------------------- 错误处理


@app.errorhandler(404)
def handle_404(_exc):
    if request.path.startswith('/api/'):
        return _error('接口不存在', 404)
    return _error('页面不存在', 404)


@app.errorhandler(405)
def handle_405(_exc):
    return _error('请求方法不被允许', 405)


@app.errorhandler(500)
def handle_500(_exc):
    return _error('服务器内部错误', 500)


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5000)
