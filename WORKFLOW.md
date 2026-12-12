# Git 与协作流程

## 1. 获取项目并创建分支
```bash
git clone <负责人提供的仓库URL>
cd <仓库目录>
git switch main
git pull --ff-only origin main
git switch -c feature/board
```
示例为 A，其他成员替换为自己的分支。使用 git status 确认分支。首次使用 Git 可设置 git config --global user.name "姓名" 和 git config --global user.email "自己的GitHub邮箱"。

## 2. 开发、提交、推送
```bash
git status
git diff
git add static/board.js
git diff --cached
git commit -m "feat: 实现任务看板"
git push -u origin feature/board
```
仅暂存自己的文件。GitHub 创建 Pull Request：base=main，compare=自己的功能分支。PR 写明功能、文件、测试步骤、结果、依赖与风险。未完成可发 Draft PR。

## 3. 审核与合并
同伴交叉审查，负责人协调合并。检查是否越界、遵守契约、有无意外删除。先做能做的模块测试；依赖尚未合并时标明未验证。建议 D → A → B/C → E 样式及最终测试记录；独立且验证通过的 PR 可以先合。每次合并后验证 main；最终验收前不得称产品完成。

## 4. 同步最新成果
开发分支中先提交或暂存未完成改动，再运行：
```bash
git fetch origin
git merge origin/main
```
如果使用 stash，合并后再恢复并检查冲突。解决冲突后 git add 对应文件、git commit（如 Git 要求），再 git push；重跑测试。不要用一方整文件覆盖另一方。若不确定，git merge --abort（仅在尚未完成的 merge 中）并联系相关成员。

功能 PR 等待期间，可以从最新 main 创建独立新功能分支；依赖未合并功能时先沟通。已合并分支不继续开发新功能。

## 5. 冲突演习（独立于正式练习代码）
所有功能合并后，负责人从 main 建立 training/conflict-base 并提交 conflict-demo.txt，内容为 title=TeamBoard。两位成员分别从该分支创建 training/conflict-a 和 training/conflict-b，将同一行分别改成 title=A 和 title=B，提交推送。由其中一人在 a 分支 fetch 后 merge origin/training/conflict-b，观察冲突标记，共同决定保留内容，删除标记、add、commit、push。演习分支不合并 main；结束后可删除。若时间不足由负责人演示。
