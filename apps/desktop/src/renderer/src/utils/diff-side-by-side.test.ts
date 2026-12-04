import { describe, expect, it } from "vitest";
import { buildSideBySide } from "./diff-side-by-side";

describe("并排对照：删块与加块按行配对", () => {
  it("紧挨着的删/加逐行左右对齐，行数不等时多出来的那侧留空格", () => {
    const diff = [
      "--- a/章节.md",
      "+++ b/章节.md",
      "@@ -1,3 +1,4 @@",
      "-旧一",
      "-旧二",
      "+新一",
      " 没动的那行",
      "-旧三",
      "+新三",
      "+新四"
    ].join("\n");
    const rows = buildSideBySide(diff);
    // 两行文件头 + hunk 头 = 3 条 header 行
    expect(rows.filter((row) => row.kind === "header")).toHaveLength(3);
    const changes = rows.filter((row) => row.kind === "change");
    // 第一处：2 删 + 1 加 → 两行（第二行右侧是空格）
    expect(changes[0]?.left?.text).toBe("旧一");
    expect(changes[0]?.right?.text).toBe("新一");
    expect(changes[1]?.left?.text).toBe("旧二");
    expect(changes[1]?.right).toBeNull();
    // 第二处：1 删 + 2 加 → 两行（第二行左侧是空格）
    expect(changes[2]?.left?.text).toBe("旧三");
    expect(changes[2]?.right?.text).toBe("新三");
    expect(changes[3]?.left).toBeNull();
    expect(changes[3]?.right?.text).toBe("新四");
  });

  it("上下文行左右同一份；空 diff 给空表（与 parseDiffLines 同一口径）", () => {
    expect(buildSideBySide("")).toEqual([]);
    const rows = buildSideBySide(" 同一行");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe("context");
    expect(rows[0]?.left?.text).toBe(" 同一行");
    expect(rows[0]?.right?.text).toBe(" 同一行");
  });
});
