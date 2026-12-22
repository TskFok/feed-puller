# 找片

继承 `design-system/MASTER.md`。两个标签：资源 `#prowlarr`、字幕 `#subtitles`。

## 资源

- 搜索框 `.search-box`，其下为类型、排序、方向与索引器选项。
- 结果 `.prowlarr-results-grid`：1 列；≥640px 2 列；≥1024px 3 列。断点须与 `useGridColumns.ts` 一致。
- 卡片标题固定占两行，使同一行卡片等高。
- 超过阈值（`prowlarrVirtualizeThreshold.ts`，最多 30 条）后由 `ProwlarrVirtualResultsGrid` 虚拟滚动。
- 修改卡片高度后，同步 `prowlarrLayoutConstants.ts`、`styles.css` 回退值与 `check-prowlarr-layout-sync.mjs`，并运行 `npm run check:prowlarr-layout`。
- 「搜索历史」打开弹窗时才加载记录。

## 字幕

- 语言多选为 `.chip-option`；结果表格按语言分组，可再按语言筛选。

## 未配置

显示说明与「前往设置」。
