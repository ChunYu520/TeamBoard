# TeamBoard 团队协作实训
重庆玲雨栖信息技术有限公司｜2026-12-12｜内部培训

## 目标与时间
120 分钟完成一次从需求到集成的协作练习。评价重点是协作和可验证的交付，不是代码量。10 分钟读文档，15 分钟环境准备，40 分钟并行开发，20 分钟 PR 审查，25 分钟集成，10 分钟复盘。

## 环境准备（负责人）
提前安装 Git、Python 3、浏览器与各自的 AI 编程工具。创建独立练习仓库，初始化 main，邀请成员并确认写权限；如支持分支保护，禁止直接推送 main。将本包的 Markdown 文档及骨架放入仓库，先验证可以启动，再让成员 clone。不要使用正式项目、真实账号数据或密钥。

```bash
python -m pip install -r requirements.txt
python app.py
```
浏览器打开 http://127.0.0.1:5000 。Windows 若 python 不可用，可尝试 py。初始页面仅为骨架，接口未实现，验收测试应先失败；成员完成任务后再验收。

## 分工
| 人员 | 功能分支 | 独占修改范围 | 交付 |
|---|---|---|---|
| A | feature/board | static/board.js | 渲染三列任务，空状态 |
| B | feature/create-task | static/create.js | 输入标题、创建任务、反馈 |
| C | feature/task-actions | static/actions.js | 修改状态、删除任务 |
| D | feature/backend | app.py | REST API、JSON 文件持久化 |
| E | feature/style-test | static/style.css, TEST-RESULTS.md | 样式、测试与复测记录 |
| 负责人 | main（仅通过 PR 集成） | 初始骨架与公共契约 | 协调、审查、联调 |

人员不足时合并角色，但保留功能分支。每人至少亲手完成一次提交、推送与 PR。E 可在其他成员合并后补交测试结果 PR；不必等待所有功能才开始样式设计。

## 阅读顺序
PRD.md → API.md → AGENTS.md → WORKFLOW.md → TEST.md。每个成员让 AI 先读取这些文档。发现公共契约问题，先在群里沟通，再由负责人统一修改；不要各自另定规则。
