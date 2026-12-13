import type { Catalog } from "./catalog";

export const zhCN: Catalog = {
  locale: "zh-CN",
  connecting: "连接中…",
  reconnecting: "重新连接中…",
  disconnected: "已断开",
  noWidgets: "没有配置组件。",
  unknownWidget: "未知组件类型 {type}",
  missingBinding: "缺少绑定 {name}",
  configError: "配置错误：{message}",
  option: {
    integerRange: "options.{name} 须为 {min} 到 {max} 的整数",
    string: "options.{name} 须为字符串",
  },
  widgetFailed: "组件渲染失败。",
  wrongKind: "数据源 {source} 提供 {contract}，此输入需要 {kind}",
  status: {
    noData: "暂无数据",
    stale: "已过期",
    missing: "没有此字段",
    invalid: "值无效",
    acquisition: "更新失败",
  },
};
