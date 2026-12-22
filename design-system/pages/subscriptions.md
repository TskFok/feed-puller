# 片库与订阅详情

继承 `design-system/MASTER.md`。

## 首页 `#subscriptions`（`LibraryView`）

- 首屏 `.hero`：左侧为进度最靠前的下载，右侧最多列出另外 4 个任务。没有下载时整块不显示。
- 有失败、丢失或取消的下载时显示 `.problem-link`，指向 `#problems`。
- 封面墙 `.cover-wall`：点击封面进详情，右下按钮直接拉取，拖动封面调整顺序。
- 封面角标只显示一个，优先级：已停用 → 拉取失败 → N 集待下载 → N 集异常。
- 数量来自列表接口的 `item_stats`。

## 详情 `#subscriptions/<id>`（`SubscriptionDetailView`）

- 左侧为封面与配置摘要，右侧为拉取时间、操作和剧集。窄屏时配置移到剧集下方。
- 剧集按发布时间倒序；集数由 `parseEpisode` 从标题识别，识别不出显示「—」。
- 删除需二次确认。

## 弹窗

- 新增、编辑、复制：`SubscriptionModal`
- 拉取结果：`FetchPreviewModal`，可筛选、批量下载、批量改状态
