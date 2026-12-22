# 设置

继承 `design-system/MASTER.md`。

- `.settings-grid` 为两列瀑布，窄屏一列；每块是一个 `.settings-panel`。
- 外观：深色、浅色、跟随系统。
- 飞书绑定弹窗使用 `AnimatedModal` 与 `.feishu-qr-inline`。

## AI 配置

- 位于外观之后，`#ai-config` 会滚动到这里。
- 每条配置可检查连通、编辑、删除。
- 新增与编辑使用 `.ai-config-form-modal`，仅字段区滚动。
