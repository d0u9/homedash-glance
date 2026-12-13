import type { Catalog } from "./catalog";

export const zhCN: Catalog = {
  locale: "zh-CN",
  connection: { connecting: "连接中…", open: "已连接", closed: "已断开" },
  stream: "修订 {revision} · 构建 {build}",
  noSources: "没有配置数据源。",
  noData: "暂无数据。",
  received: "接收于 {at}",
  freshness: { empty: "空", fresh: "最新", stale: "已过期" },
};
