// A: 看板渲染 —— window.refreshBoard() 异步 GET 并渲染三列（PRD 公共契约）。
(function () {
  'use strict';

  var COLUMNS = ['todo', 'doing', 'done'];
  var EMPTY_TEXT = {
    todo: '暂无待处理任务',
    doing: '暂无进行中的任务',
    done: '暂无已完成任务'
  };
  var STATUS_TEXT = { todo: '待处理', doing: '进行中', done: '已完成' };

  // 统一写 #message（公共消息区）。
  function setMessage(text, isError) {
    var box = document.getElementById('message');
    if (!box) return;
    box.textContent = text || '';
    box.classList.toggle('message-error', !!isError);
  }

  function createCard(task) {
    var card = document.createElement('li');
    card.className = 'task-card';
    card.dataset.id = task.id;

    var title = document.createElement('p');
    title.className = 'task-title';
    // 只用 textContent，确保 <script> 等内容按纯文本显示。
    title.textContent = task.title;
    card.appendChild(title);

    var actions = document.createElement('div');
    actions.className = 'task-actions';

    var select = document.createElement('select');
    select.className = 'task-status';
    select.dataset.id = task.id;
    select.setAttribute('aria-label', '修改“' + task.title + '”的状态');
    COLUMNS.forEach(function (status) {
      var option = document.createElement('option');
      option.value = status;
      option.textContent = STATUS_TEXT[status];
      select.appendChild(option);
    });
    select.value = task.status;
    actions.appendChild(select);

    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'task-delete';
    del.dataset.id = task.id;
    del.textContent = '删除';
    del.setAttribute('aria-label', '删除“' + task.title + '”');
    actions.appendChild(del);

    card.appendChild(actions);
    return card;
  }

  function renderEmpty() {
    COLUMNS.forEach(function (status) {
      var container = document.getElementById(status);
      if (!container) return;
      var empty = document.createElement('p');
      empty.className = 'board-empty';
      empty.textContent = EMPTY_TEXT[status];
      container.appendChild(empty);
    });
  }

  function render(tasks) {
    // 先清空，避免重复渲染。
    COLUMNS.forEach(function (status) {
      var container = document.getElementById(status);
      if (container) container.replaceChildren();
    });

    if (tasks.length === 0) {
      renderEmpty();
      return;
    }

    tasks.forEach(function (task) {
      var container = COLUMNS.indexOf(task.status) >= 0
        ? document.getElementById(task.status)
        : null;
      if (container) container.appendChild(createCard(task));
    });

    // 空列仍给出提示。
    COLUMNS.forEach(function (status) {
      var container = document.getElementById(status);
      if (!container || container.children.length > 0) return;
      var empty = document.createElement('p');
      empty.className = 'board-empty';
      empty.textContent = EMPTY_TEXT[status];
      container.appendChild(empty);
    });
  }

  // 失败信息改为与看板并列的独立提示（#board-error），不占用公共 #message，
  // 避免刷新失败的提示覆盖或清除其他模块刚写入的失败原因。
  function showLoadError(isError) {
    var box = document.getElementById('board-error');
    if (!box) return;
    box.textContent = isError ? '看板加载失败，请检查服务是否运行后重试。' : '';
    box.classList.toggle('message-error', !!isError);
  }

  window.refreshBoard = async function refreshBoard() {
    try {
      var res = await fetch('/api/tasks', { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      if (!data || !Array.isArray(data.tasks)) throw new Error('响应格式错误');
      render(data.tasks);
      showLoadError(false);
      return true;
    } catch (err) {
      COLUMNS.forEach(function (status) {
        var container = document.getElementById(status);
        if (container) container.replaceChildren();
      });
      showLoadError(true);
      console.error('refreshBoard failed:', err);
      return false;
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    window.refreshBoard();
  });
})();
