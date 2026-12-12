# API 契约 v1
同源请求，相对路径 /api/tasks。Content-Type: application/json。
任务对象：`{"id":"uuid字符串","title":"写文档","status":"todo"}`。状态只允许 todo、doing、done。

| 方法 | 路径 | 请求体 | 成功响应 |
|---|---|---|---|
| GET | /api/tasks | 无 | 200 `{"tasks":[]}`（数组元素为任务对象） |
| POST | /api/tasks | `{"title":"写文档"}` | 201 `{"task":{"id":"生成的UUID","title":"写文档","status":"todo"}}` |
| PATCH | /api/tasks/{id} | `{"status":"doing"}` | 200 `{"task":{...}}`（完整任务对象） |
| DELETE | /api/tasks/{id} | 无 | 200 `{"success":true}` |

失败统一返回 `{"error":"可读错误原因"}`，非法 JSON、标题或状态返回 400；任务不存在返回 404。客户端必须检查 response.ok。标题应为字符串，trim 后 1–80 字符，ID 由服务端生成，不由客户端指定。GET 初始空数组。

D 将任务保存到 data/tasks.json（运行时自动创建，gitignore 排除），单进程内读改写使用锁，写入临时文件后原子替换。练习不要求多进程安全。接口成功后才返回结果；不得在写入失败时报告成功。不要更改 API 路径、字段名或状态值，变更先经团队确认。
