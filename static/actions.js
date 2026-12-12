// C: 任务操作 —— document 事件委托处理状态修改（change）与删除（click）。
(function () {
  'use strict';

  function setMessage(text, isError) {
    var box = document.getElementById('message');
    if (!box) return;
    box.textContent = text || '';
    box.classList.toggle('message-error', !!isError);
  }

  function errorText(payload, fallback) {
    return payload && typeof payload.error === 'string' && payload.error
      ? payload.error
      : fallback;
  }

  async function parseJson(res) {
    try {
      return await res.json();
    } catch (err) {
      return null;
    }
  }

  async function refresh() {
    // 无论成功失败都从服务端重新渲染，避免界面与数据不一致。
    if (typeof window.refreshBoard === 'function') await window.refreshBoard();
  }

  function titleOf(el) {
    var card = el.closest ? el.closest('.task-card') : null;
    var title = card && card.querySelector('.task-title');
    return title ? title.textContent : '';
  }

  async function changeStatus(select) {
    var id = select.dataset.id;
    var status = select.value;
    var name = titleOf(select);
    select.disabled = true;
    try {
      var res = await fetch('/api/tasks/' + encodeURIComponent(id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ status: status })
      });
      var payload = await parseJson(res);
      if (!res.ok) {
        setMessage('修改状态失败：' + errorText(payload, 'HTTP ' + res.status), true);
        return;
      }
      setMessage('已更新任务“' + name + '”的状态。', false);
    } catch (err) {
      console.error('change status failed:', err);
      setMessage('修改状态失败：无法连接服务。', true);
    } finally {
      await refresh();
    }
  }

  async function deleteTask(button) {
    var id = button.dataset.id;
    var name = titleOf(button);
    // 删除前确认；用户取消则保留任务。
    if (!window.confirm('确定删除任务“' + name + '”吗？')) return;

    button.disabled = true;
    try {
      var res = await fetch('/api/tasks/' + encodeURIComponent(id), {
        method: 'DELETE',
        headers: { Accept: 'application/json' }
      });
      var payload = await parseJson(res);
      if (!res.ok) {
        setMessage('删除失败：' + errorText(payload, 'HTTP ' + res.status), true);
        return;
      }
      setMessage('已删除任务“' + name + '”。', false);
    } catch (err) {
      console.error('delete task failed:', err);
      setMessage('删除失败：无法连接服务。', true);
    } finally {
      await refresh();
    }
  }

  document.addEventListener('change', function (event) {
    var target = event.target;
    if (target && target.matches && target.matches('select.task-status')) {
      changeStatus(target);
    }
  });

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var button = target.closest('button.task-delete');
    if (button) deleteTask(button);
  });
})();
