import fs from "node:fs/promises";
import path from "node:path";
const { version } = JSON.parse(await fs.readFile("package.json", "utf8"));
const target = path.resolve(`release/拾光工作台-v${version}-Windows-x64`);
await fs.mkdir(target, { recursive: true });
// Copy only the Electron runtime and compiled application, never any selected source folders.
await fs.cp(path.resolve("node_modules/electron/dist"), target, {
  recursive: true,
});
await fs.rename(
  path.join(target, "electron.exe"),
  path.join(target, "拾光工作台.exe"),
);
const app = path.join(target, "resources/app");
await fs.mkdir(app, { recursive: true });
for (const name of ["dist", "dist-electron", "assets"])
  await fs.cp(path.resolve(name), path.join(app, name), { recursive: true });
await fs.writeFile(
  path.join(app, "package.json"),
  JSON.stringify(
    {
      name: "shiguang-workbench",
      version,
      main: "dist-electron/main.cjs",
    },
    null,
    2,
  ),
);
await fs.copyFile(
  path.resolve("使用说明.md"),
  path.join(target, "使用说明.md"),
);
await fs.copyFile(
  path.resolve("docs/验证说明.md"),
  path.join(target, "验证说明.md"),
);
await fs.copyFile(
  path.resolve("docs/自动添加验证说明.md"),
  path.join(target, "自动添加验证说明.md"),
);
await fs.copyFile(
  path.resolve("docs/实用优化验证说明.md"),
  path.join(target, "实用优化验证说明.md"),
);
await fs.copyFile(
  path.resolve("docs/夜间优化记录.md"),
  path.join(target, "夜间优化记录.md"),
);
await fs.copyFile(
  path.resolve("docs/验收清单.md"),
  path.join(target, "验收清单.md"),
);
await fs.copyFile(
  path.resolve("docs/草稿保护验证说明.md"),
  path.join(target, "草稿保护验证说明.md"),
);
await fs.copyFile(
  path.resolve("docs/自动索引验证说明.md"),
  path.join(target, "自动索引验证说明.md"),
);
await fs.copyFile(
  path.resolve("docs/导航验证说明.md"),
  path.join(target, "导航验证说明.md"),
);
await fs.copyFile(
  path.resolve("docs/索引恢复验证说明.md"),
  path.join(target, "索引恢复验证说明.md"),
);
await fs.copyFile(
  path.resolve("docs/批量撤销验证说明.md"),
  path.join(target, "批量撤销验证说明.md"),
);
await fs.copyFile(
  path.resolve("docs/使用指引验证说明.md"),
  path.join(target, "使用指引验证说明.md"),
);
await fs.copyFile(
  path.resolve("交付说明.md"),
  path.join(target, "先读这里.md"),
);
await fs.copyFile(
  path.resolve("docs/实际验证报告.md"),
  path.join(target, "实际验证报告.md"),
);
await fs.copyFile(
  path.resolve("docs/恢复与回退.md"),
  path.join(target, "恢复与回退.md"),
);
await fs.writeFile(
  path.join(target, "启动拾光工作台.cmd"),
  '@echo off\r\nchcp 65001 >nul\r\nset ELECTRON_RUN_AS_NODE=\r\nset SHIGUANG_TEST_DATA=\r\nstart "" "%~dp0拾光工作台.exe"\r\n',
  "utf8",
);
console.log(`Windows 免安装目录已生成：${target}`);
