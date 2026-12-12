import json
import os
import tempfile
import threading
import uuid

from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data')
DATA_FILE = os.path.join(DATA_DIR, 'tasks.json')
STATUSES = ('todo', 'doing', 'done')
TITLE_MAX = 80

# 单进程内读改写使用锁；API.md 不要求多进程安全。
_lock = threading.Lock()


class ApiError(Exception):
    def __init__(self, message, status):
        super().__init__(message)
        self.message = message
        self.status = status


@app.errorhandler(ApiError)
def handle_api_error(err):
    return jsonify(error=err.message), err.status


def _load_tasks():
    """读取任务列表；文件不存在或为空视为空列表。"""
    try:
        with open(DATA_FILE, 'r', encoding='utf-8') as f:
            text = f.read()
    except FileNotFoundError:
        return []
    if not text.strip():
        return []
    data = json.loads(text)
    if not isinstance(data, list):
        raise ValueError('tasks.json 格式不是数组')
    return data


def _save_tasks(tasks):
    """写入临时文件后原子替换，避免半截文件。"""
    os.makedirs(DATA_DIR, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(dir=DATA_DIR, prefix='.tasks-', suffix='.tmp')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            json.dump(tasks, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, DATA_FILE)
    except BaseException:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise


def _json_body():
    """解析 JSON 请求体；非法 JSON 或非对象返回 400。"""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError('请求体必须是合法的 JSON 对象', 400)
    return data


def _clean_title(raw):
    if not isinstance(raw, str):
        raise ApiError('标题必须是字符串', 400)
    title = raw.strip()
    if not (1 <= len(title) <= TITLE_MAX):
        raise ApiError('标题去除首尾空格后需为 1–80 个字符', 400)
    return title


def _clean_status(raw):
    if not isinstance(raw, str) or raw not in STATUSES:
        raise ApiError('状态只能是 todo、doing 或 done', 400)
    return raw


def _find(tasks, task_id):
    for task in tasks:
        if task.get('id') == task_id:
            return task
    raise ApiError('任务不存在', 404)


@app.get('/')
def index():
    return render_template('index.html')


@app.get('/api/tasks')
def list_tasks():
    with _lock:
        try:
            tasks = _load_tasks()
        except (OSError, ValueError):
            raise ApiError('任务数据读取失败', 500)
    return jsonify(tasks=tasks), 200


@app.post('/api/tasks')
def create_task():
    title = _clean_title(_json_body().get('title'))
    task = {'id': str(uuid.uuid4()), 'title': title, 'status': 'todo'}
    with _lock:
        try:
            tasks = _load_tasks()
        except (OSError, ValueError):
            raise ApiError('任务数据读取失败', 500)
        tasks.append(task)
        try:
            _save_tasks(tasks)
        except OSError:
            raise ApiError('任务保存失败', 500)
    return jsonify(task=task), 201


@app.patch('/api/tasks/<task_id>')
def update_task(task_id):
    status = _clean_status(_json_body().get('status'))
    with _lock:
        try:
            tasks = _load_tasks()
        except (OSError, ValueError):
            raise ApiError('任务数据读取失败', 500)
        task = _find(tasks, task_id)
        task['status'] = status
        try:
            _save_tasks(tasks)
        except OSError:
            raise ApiError('任务保存失败', 500)
    return jsonify(task=task), 200


@app.delete('/api/tasks/<task_id>')
def delete_task(task_id):
    with _lock:
        try:
            tasks = _load_tasks()
        except (OSError, ValueError):
            raise ApiError('任务数据读取失败', 500)
        task = _find(tasks, task_id)
        tasks.remove(task)
        try:
            _save_tasks(tasks)
        except OSError:
            raise ApiError('任务保存失败', 500)
    return jsonify(success=True), 200


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5000)
