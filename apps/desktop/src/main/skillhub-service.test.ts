import { describe, expect, it } from "vitest";
import { IPC_CHANNELS, type SkillHubPluginQuery } from "@mochen/contracts";
import {
  createSkillHubService,
  registerSkillHubIpc,
  type FetchLike,
  type FetchResponseLike
} from "./skillhub-service.js";

function fakeFetch(bodyByUrl: (url: string) => unknown): {
  fetchImpl: FetchLike;
  urls: string[];
} {
  const urls: string[] = [];
  return {
    urls,
    fetchImpl: async (url): Promise<FetchResponseLike> => {
      urls.push(url);
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(bodyByUrl(url))
      };
    }
  };
}

const query: SkillHubPluginQuery = {
  page: 2,
  pageSize: 3,
  category: "fun-dressup",
  query: "壁纸"
};

describe("SkillHub 目录服务", () => {
  it("分类只留 key + displayName 都有的那几项", async () => {
    const { fetchImpl, urls } = fakeFetch(() => ({
      items: [
        { key: "fun-dressup", displayName: "趣味换装" },
        { key: "", displayName: "空 key" },
        { key: "web-tools", displayName: "" }
      ]
    }));
    const result = await createSkillHubService({ fetchImpl }).categories();
    expect(result).toEqual({
      ok: true,
      items: [{ key: "fun-dressup", displayName: "趣味换装" }],
      message: ""
    });
    expect(urls).toEqual(["https://api.skillhub.cn/api/v1/plugins/categories"]);
  });

  it("分页与筛选只在主进程拼 URL，坏条目与 banned 条目不上屏", async () => {
    const { fetchImpl, urls } = fakeFetch(() => ({
      total: 204,
      page: 2,
      pageSize: 3,
      items: [
        {
          owner: "alchaincyf",
          name: "nuwa-skill",
          fullName: "alchaincyf/nuwa-skill",
          description: "蒸馏思维",
          stars: 40387,
          categoryKey: "fun-dressup",
          license: "MIT",
          installability: "verified",
          banned: false
        },
        { owner: "bad", name: "banned", banned: true },
        { owner: "", name: "no-owner" }
      ]
    }));
    const result = await createSkillHubService({ fetchImpl }).plugins(query);
    expect(urls[0]).toBe(
      "https://api.skillhub.cn/api/v1/plugins?page=2&pageSize=3&category=fun-dressup&q=%E5%A3%81%E7%BA%B8"
    );
    expect(result.ok).toBe(true);
    expect(result.total).toBe(204);
    expect(result.items).toEqual([
      {
        owner: "alchaincyf",
        name: "nuwa-skill",
        fullName: "alchaincyf/nuwa-skill",
        description: "蒸馏思维",
        stars: 40387,
        categoryKey: "fun-dressup",
        license: "MIT",
        installability: "verified"
      }
    ]);
  });

  it("页码与每页条数被夹在合法区间，渲染层递不了任意大的一页", async () => {
    const { fetchImpl, urls } = fakeFetch(() => ({ total: 0, items: [] }));
    await createSkillHubService({ fetchImpl }).plugins({ ...query, page: -4, pageSize: 999 });
    expect(urls[0]).toContain("page=1&pageSize=50");
  });

  it("安装计划只认钉了 commit 的 source，名字非法时根本不发请求", async () => {
    const { fetchImpl, urls } = fakeFetch(() => ({
      source: "github:dsh-market/dsh-market#0158fa4b",
      profile: "web",
      steps: ["审查脚本", "执行安装"],
      plugin: {
        fullName: "dsh-market/dsh-market",
        repositoryUrl: "https://github.com/dsh-market/dsh-market",
        headSha: "0158fa4b"
      }
    }));
    const service = createSkillHubService({ fetchImpl });
    const bad = await service.installPlan("../evil", "x");
    expect(bad.ok).toBe(false);
    expect(bad.message).toContain("不合法");
    expect(urls).toEqual([]);

    const plan = await service.installPlan("dsh-market", "dsh-market");
    expect(plan.ok).toBe(true);
    expect(plan.source).toBe("github:dsh-market/dsh-market#0158fa4b");
    expect(plan.steps).toEqual(["审查脚本", "执行安装"]);
    expect(urls[0]).toBe(
      "https://api.skillhub.cn/api/v1/plugins/dsh-market/dsh-market/install-plan"
    );
  });

  it("列不出来是 ok:false + 一句中文，不伪装成空目录", async () => {
    const fetchImpl: FetchLike = async () => ({
      ok: false,
      status: 503,
      text: async () => ""
    });
    const result = await createSkillHubService({ fetchImpl }).categories();
    expect(result.ok).toBe(false);
    expect(result.message).toContain("SkillHub 分类没有列出来");
    expect(result.message).toContain("503");
  });

  it("三条只读通道都经来源闸登记，装卸仍不在这一组里", () => {
    const registered: string[] = [];
    registerSkillHubIpc((channel) => registered.push(channel), createSkillHubService());
    expect(registered).toEqual([
      IPC_CHANNELS.skillHubCategories,
      IPC_CHANNELS.skillHubPlugins,
      IPC_CHANNELS.skillHubInstallPlan
    ]);
  });
});
