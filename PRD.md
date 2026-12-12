# PRD — TeamBoard v0.1

目标：通过网页管理简单团队任务。单用户本地练习，无登录、权限、云部署、拖拽或实时协同要求。

## 功能
- 页面分三列：待处理、进行中、已完成；每条任务展示标题。
- 输入标题点击新建，默认进入待处理；去除首尾空格后长度为 1–80 字符。
- 每条任务可修改至任意三个状态之一，可删除（删除前确认）。
- 操作完成后刷新看板；失败显示错误提示，不伪造成功。
- 重启服务后任务仍存在。测试仅使用虚构数据。

## 公共页面契约
index.html 由负责人提供且不在各功能分支中修改。
表单 #task-form，输入框 #task-title，反馈区域 #message；三列容器 #todo、#doing、#done。
A 实现 window.refreshBoard()（异步 GET 并渲染），在 DOMContentLoaded 时首次调用。任务卡 class=task-card，标题用 textContent，状态选择框 class=task-status，删除按钮 class=task-delete；选择框和按钮均使用 data-id 存任务 ID，选择框 value 为当前状态。
B 在 #task-form 注册 submit 监听，调用 POST，成功后清空输入并 await window.refreshBoard()。
C 在 document 注册 change/click 事件委托，匹配上述 class，调用 PATCH/DELETE，完成后刷新；失败也刷新以还原状态并提示错误。
E 使用公共选择器设计样式，不改 HTML/JS。公共消息使用 #message.textContent。
所有 JS 使用 defer 按 board.js、create.js、actions.js 顺序载入；不引入第三方 CDN。未实现的模块可以先以 mock 数据或临时本地改动测试，但不要提交 mock 替换公共文件。
