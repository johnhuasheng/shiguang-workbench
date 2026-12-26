import { test } from "node:test";
import assert from "node:assert/strict";
import { NavigationHistory } from "../src/navigation";
test("后退前进恢复独立状态，新导航清除前进分支", () => {
  const h = new NavigationHistory<{ name: string; filters: string[] }>();
  const first = { name: "搜索", filters: ["重点"] };
  h.push(first);
  first.filters.push("后来变化");
  assert.deepEqual(h.travel("back", { name: "目录", filters: [] }), {
    name: "搜索",
    filters: ["重点"],
  });
  assert.equal(h.canForward, true);
  assert.equal(
    h.travel("forward", { name: "搜索", filters: ["重点"] })?.name,
    "目录",
  );
  h.travel("back", { name: "目录", filters: [] });
  h.push({ name: "新导航", filters: [] });
  assert.equal(h.canForward, false);
});
test("会话历史最多60步，跳过失效条目，清理后不保留历史", () => {
  const h = new NavigationHistory<number>();
  for (let i = 0; i < 65; i++) h.push(i);
  assert.equal(
    h.travel("back", 65, (n) => n < 63),
    62,
  );
  let count = 1;
  while (h.travel("back", -1) !== undefined) count++;
  assert.equal(count, 58);
  h.clear();
  assert.equal(h.canBack, false);
  assert.equal(h.canForward, false);
});
