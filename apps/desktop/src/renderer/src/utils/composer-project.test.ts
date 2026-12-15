import { describe, expect, it } from "vitest";
import { PROJECT_PICK_ID, projectBookPath, projectPickOptions } from "./composer-project";

/**
 * 「选择作品」名单里的目录状态（2026-12-12）。
 *
 * 真机症状：作品库里那条《听稿测试》的目录早删了，名单里它长得跟一本好端端在盘上的书一模一样，
 * 点下去只换来一句「找不到这本书的目录」，用户以为是「选不上」这个功能坏了。
 * 这一格 `missing` 就是让名单先说实话：那一行的副标题要写明「目录不在了」。
 */
describe("projectPickOptions · 目录已经不在了的书", () => {
  it("副标题先说「目录不在了」，但仍旧可选（目录挪回来就能开）", () => {
    const options = projectPickOptions({
      books: [
        {
          rootPath: "D:\\旧盘\\听稿测试",
          title: "听稿测试",
          lastOpenedAt: "2026-12-12T00:00:00.000Z",
          missing: true
        }
      ],
      currentRoot: null,
      busy: false
    });
    const row = options.find((option) => option.id.startsWith("book:"));
    expect(row?.detail).toContain("目录不在了");
    expect(row?.disabled).toBe(false);
    expect(projectBookPath(row?.id ?? "")).toBe("D:\\旧盘\\听稿测试");
  });

  it("还在的书照旧只写缩短路径，不许多出那句警告", () => {
    const options = projectPickOptions({
      books: [
        {
          rootPath: "D:\\书\\还在的书",
          title: "还在的书",
          lastOpenedAt: "2026-12-12T00:00:00.000Z"
        }
      ],
      currentRoot: null,
      busy: false
    });
    const row = options.find((option) => option.id.startsWith("book:"));
    expect(row?.detail).not.toContain("目录不在了");
  });

  it("两条动作恒在：新建作品与打开作品目录不随作品库变化", () => {
    const options = projectPickOptions({ books: [], currentRoot: null, busy: false });
    const ids = options.map((option) => option.id);
    expect(ids).toContain("new");
    expect(ids).toContain(PROJECT_PICK_ID);
  });
});
