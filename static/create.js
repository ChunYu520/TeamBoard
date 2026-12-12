// B: 新建任务 —— #task-form submit 调 POST，成功后清空输入并刷新看板。
(function () {
  'use strict';

  var TITLE_MIN = 1;
  var TITLE_MAX = 80;

  function setMessage(text, isError) {
    var box = document.getElementById('message');
    if (!box) return;
    box.textContent = text || '';
    box.classList.toggle('message-error', !!isError);
  }

  // 读取接口返回的错误原因，失败时退回通用提示。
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

  document.addEventListener('DOMContentLoaded', function () {
    var form = document.getElementById('task-form');
    var input = document.getElementById('task-title');
    if (!form || !input) return;

    var submitButton = form.querySelector('button[type="submit"]') || form.querySelector('button');

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (form.dataset.busy === '1') return;

      var title = input.value.trim();
      // 前端先行校验，避免无意义请求；后端仍会再校验一次。
      if (title.length < TITLE_MIN) {
        setMessage('标题不能为空。', true);
        input.focus();
        return;
      }
      if (title.length > TITLE_MAX) {
        setMessage('标题最多 ' + TITLE_MAX + ' 个字符。', true);
        input.focus();
        return;
      }

      form.dataset.busy = '1';
      if (submitButton) submitButton.disabled = true;
      try {
        var res = await fetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ title: title })
        });
        var payload = await parseJson(res);
        if (!res.ok) {
          setMessage('创建失败：' + errorText(payload, 'HTTP ' + res.status), true);
          return;
        }
        // 只有接口明确成功后才清空输入与报成功。
        input.value = '';
        if (typeof window.refreshBoard === 'function') await window.refreshBoard();
        setMessage('已创建任务“' + title + '”。', false);
        input.focus();
      } catch (err) {
        console.error('create task failed:', err);
        setMessage('创建失败：无法连接服务。', true);
      } finally {
        form.dataset.busy = '';
        if (submitButton) submitButton.disabled = false;
      }
    });
  });
})();
