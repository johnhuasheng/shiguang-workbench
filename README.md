# 拾光工作台

关联已有文件夹，在本地检索资料、记录项目进度，用系统默认程序打开文件。基于 Electron、React 和 TypeScript。

[手机与电脑浏览](https://johnhuasheng.github.io/project-gallery/shiguang-workbench/) · [作品目录](https://johnhuasheng.github.io/project-gallery/)

## 从这里开始

- [使用说明](https://github.com/johnhuasheng/shiguang-workbench/blob/main/%E4%BD%BF%E7%94%A8%E8%AF%B4%E6%98%8E.md)
- [实现源码](https://github.com/johnhuasheng/shiguang-workbench/tree/main/src)
- [桌面端](https://github.com/johnhuasheng/shiguang-workbench/tree/main/electron)

手机可阅读说明并查看项目资料。完整功能需要在电脑上安装依赖或连接相应设备。

[MIT 许可](./LICENSE) · MIT 仅适用于 johnhuasheng 有权许可的原创程序代码。第三方代码、教程与示例、课程文档、数据、模型、硬件设计、字体和影音图片均保留各自权利及原许可。

---

## 原项目文档

# 拾光工作台

Windows 本地个人文件工作台，Electron + React + TypeScript。关联已有文件夹，以只读方式浏览、后台搜索实际文件，记录项目进度，并通过 Windows 默认程序打开资料。

直接双击 **启动拾光工作台.cmd**。先看 [交付说明](交付说明.md) 和 [使用说明](使用说明.md)；当前验证范围见 [实际验证报告](docs/实际验证报告.md)，数据恢复见 [恢复与回退](docs/恢复与回退.md)。各版本历史验证继续保留在 docs 中。

1.1.0 新增 **自动添加文件夹**（选择后直接保存并浏览）和 **一键批量添加**（系统窗口多选，自动去重并汇总结果）。原表单入口改为“详细添加”。本次验证见 [自动添加验证说明](docs/自动添加验证说明.md)。

1.2.0 增加“全部资料”紧凑列表、目录查找、批量分类与置顶、首页文件搜索、常用类型快捷筛选、相关目录结果和持久索引缓存。默认空进度不展示，后台索引并发限制为两个目录。详见 [实用优化验证说明](docs/实用优化验证说明.md)。

1.3.0 增加当前文件夹内筛选（Ctrl+F）与目录批量标签，修复无效标签筛选和弹窗快捷键焦点。夜间持续工作安排与证据见 [夜间优化交接](docs/夜间优化交接.md) 和 [夜间优化记录](docs/夜间优化记录.md)。

1.4.0 增加文件标签、备注的本机草稿保护：切换文件、关闭详情或正常退出后可继续编辑；仍由“保存标签与备注”应用到搜索。窗口退出前等待写入，写入失败可返回应用；导入前另存草稿备份。文件分页后自动回到结果起点。证据见 [草稿保护验证说明](docs/草稿保护验证说明.md)。

1.5.0 增加只读的目录自动更新：每 15 秒分批检查已索引目录，发现新增、改名、删除或失效后更新对应条目；失效根目录恢复后可自动恢复搜索。每批最多 64 个目录，不创建递归系统监听器，不跟随链接。大量目录有检查延迟，手动刷新仍可立即重建。实际说明见 [自动索引验证说明](docs/自动索引验证说明.md)。

1.6.0 增加后退/前进和 Alt+左右，恢复文件浏览及搜索条件、页码、滚动位置，并保留目录列表查找条件。弹窗期间不切换背景，移除条目的历史被跳过，会话历史最多 60 步。详见 [导航验证说明](docs/导航验证说明.md)。

1.7.0 修复搜索后台意外退出后刷新卡住的问题，增加有限自动恢复、暂停与“恢复文件搜索”入口，及时结束中断请求，保留浏览、草稿和管理数据。无需重启整个应用。实际故障与恢复验证见 [索引恢复验证说明](docs/索引恢复验证说明.md)。

1.8.0 增加本次会话最近一次批量分类、置顶和目录标签的安全撤销，显示实际修改数；遇到后续相关编辑冲突时整笔拒绝，保留新编辑。无变化和失败不丢弃有效撤销，历史不进入配置或导出。详见 [批量撤销验证说明](docs/批量撤销验证说明.md)。

1.9.0 增加离线“使用帮助”和 F1，直接连接添加、查找、备份入口，解释手动进度、草稿与最近使用；说明文档改为先上手再查功能。修复 Esc 同时关闭背景详情、短窗口帮助入口被遮挡的问题，并让侧栏准确反映搜索暂停状态。详见 [使用指引验证说明](docs/使用指引验证说明.md)。

## 项目结构

```text
src/                    React 中文界面、样式与共享接口类型
electron/main.ts        桌面窗口、受控 IPC、系统对话框和打开文件
electron/preload.ts     白名单操作桥接，不暴露 fs 或任意 IPC
electron/core.ts        配置仓库、输入验证、路径边界、排序筛选
electron/drafts.ts      独立文件草稿仓库、合并写入与恢复保护
electron/indexer.ts     后台线程：只读递归索引和搜索
scripts/                编译、启动、桌面验证与运行包生成
tests/                  单元测试与验证结果 output/
测试资料/               隔离验证用中文目录，不加入正式工作台
dist/                   构建后的界面
dist-electron/          构建后的主进程、桥接和索引线程
release/                Windows 免安装运行目录及压缩包
docs/                   实际验证结果和架构说明
```

## 开发

Node.js 22.12+。安装：`npm ci`，运行时安装：`node node_modules/electron/install.js`。构建：`npm run build`，运行：`npm start`。没有本地 Web 服务，不依赖在线接口。

`npm test` 检查路径边界、持久化、筛选和后台真实索引；先构建再运行测试。`npm run test:desktop` 启动真实 Electron 进程运行集成验证，使用独立数据目录。系统对话框的自动测试使用受控替身选择测试目录，不修改正式代码；原生对话框另行人工/桌面检查。

`npm run test:quick-add` 在隔离目录验证快捷添加、多选、去重、取消、分类和重启恢复。

`npm run package` 将已安装的 Electron Windows x64 运行时与编译产物打包到 `release/拾光工作台-v1.9.0-Windows-x64`，该目录可脱离源码运行。旧版运行包保留。

交付前在项目根目录运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify-release.ps1 -Version 1.9.0`，逐文件核对已有ZIP和运行目录、当前构建文件及对应运行包报告，结果写入 `tests/output/v1.9.0/交付校验.json`。可加 `-UpdateChecksums` 更新 `release/SHA256SUMS.txt` 中该版本的校验行；此脚本不负责生成ZIP，不访问原始资料。已验证 Windows PowerShell 5.1 与 PowerShell 7 可执行。

## 数据与访问边界

正式数据：`%APPDATA%/ShiguangWorkbench/workbench.json`。索引在后台线程内存中建立，并缓存到用户数据目录的 index-cache。配置事务串行写入，写临时文件后替换，并保留 `.bak`；导入另保留带时间戳的管理数据备份。

渲染页面禁用 Node.js、启用上下文隔离和沙箱；CSP 禁止外部连接。所有 IPC 检查调用窗口、主框架和页面来源。根路径只能由主进程系统选择窗口产生的一次性凭据授权，或在明确确认后的配置导入授权。路径操作拒绝越界、符号链接和目录联接点。窗口拒绝网页导航、弹窗和权限请求。实现参考 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security/) 与 [上下文隔离文档](https://www.electronjs.org/docs/latest/tutorial/context-isolation)。

本应用不执行资料删除、移动、重命名或写回；打开文件后，外部程序由用户控制。导出仅写管理配置，拒绝写入已添加的资料目录。生产包没有测试专用 IPC；桌面测试的 `SHIGUANG_TEST_DATA` 环境变量仅用于在启动前隔离 Electron 用户数据目录。
