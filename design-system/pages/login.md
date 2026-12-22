# 登录

继承 `design-system/MASTER.md`。

- 左侧为封面拼图 `.login-art`（装饰，`aria-hidden`），右侧为表单；≤700px 隐藏拼图。
- 密码与飞书两个标签按 `/api/auth/options` 显示；两种方式都可用时显示迁移提示。
- 页底为图标版主题切换，每个按钮有 `aria-label`。
- 二维码容器固定白底，保证能扫。
