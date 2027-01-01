# BOSS 直聘岗位标题过滤

用 Tampermonkey 在 BOSS 原职位搜索列表中按标题包含词和排除词筛选岗位。搜索词继续使用 BOSS 搜索框。过滤设置、淘汰缓存和日志保存在用户的浏览器中。

## 发布状态

Greasy Fork 安装入口待验收和发布。

## 构建

使用 Node.js 24 或更新版本。

```powershell
node build-search-userscript.mjs w-java123/boss-search-filter 1.0.0 greasy-fork
```

生成的脚本位于 `dist-ssr/greasy-fork/boss-search-filter.user.js`。使用 `raw` 参数可生成直连 GitHub Raw 更新的版本。

脚本复用 [Ocyss/boss-helper](https://github.com/Ocyss/boss-helper) 0.5.7 二开分支的列表过滤代码，按 MIT 许可分发。
