# API 进帖与搜索栏作者主题检索调研

日期：2026-12-17

## 需求 1：API 一键进帖

### 结论

可以继续采用橙球（S1-Orange）的模式，但目前没有找到现成的、可直接安装的用户脚本。现有“黑科技”脚本实现的是“在帖子页面内替换内容”，不是“整帖通过 API 渲染”。

### 现有 JS 黑科技做了什么

Greasy Fork `查看S1不可见内容(审核中/禁言)自动版/手动版`：

- 匹配 `thread-*`、`forum.php*tid=*`。
- 触发条件只有两个文案：`作者被禁止或删除 内容自动屏蔽`、`内容审核中，即将开放`。代码里的 `shouldAutoRun()` 只检查 `#wp` 是否包含这两个字符串。
- 命中后调用 App API `https://app.stage1st.com/2b/api/app`：
  - `/user/login` 获取 `sid`，保存在 localStorage 的 `app_sid`；
  - `/thread` 获取主题信息；
  - `/thread/page` 获取楼层内容。
- 然后把结果写回当前页面的 `#wp` / `#postlist`。

因此，帖子没有按正常帖子 DOM 打开，或者页面文案不在这两个触发字符串内时，脚本会直接跳过；即使强行调用，依赖的 `#wp` / `#postlist` 结构也可能不存在。这是“帖子本身不能进的还是不能进”的直接原因。

> 待实测：tid=2282947 的具体页面状态（权限、审核、关闭或非标准提示页）。调研时站点对自动化请求返回阿里云 WAF 验证页，未能直接抓取；需要用已登录浏览器打开页面确认文案或抓取 HTML。

### 橙球 S1-Orange 的区别

S1-Orange 不依赖网页论坛的 HTML，进帖时并行调用：

- Mobile API：`stage1st.com/2b/api/mobile/index.php?module=viewthread&version=4&ppp=40`，带 `tid` / `page` / `authorid`；登录态遇到 503 时，先用游客态重试 v4，再用 v1 兜底。
- App API：`https://stage1st.com/2b/api/app/thread/page`，POST `tid` / `pageNo` / `uid`，请求体带 `sid`，直接把返回的 `data.list` 渲染成楼层。

也就是说，橙球从列表进帖开始就由 API 提供内容，网页版错误、无帖子 DOM、WAF 提示都不影响它显示。它的“查看不可见内容”功能也使用 App 接口。

### 用户脚本跟进可行性

可行，但需要做成“整帖 API 渲染”，不是小修补：

1. 在帖子 URL 上检测页面不是正常帖子，或提供手动“API 读取本帖”入口。
2. 复用已有 `app_sid`（直接读旧脚本存在 localStorage 的值），或在 S1Plus 设置里做一次 App 登录。不要持久化密码，只保存 `sid`。
3. 调用 `thread/page`（必要时加 `/thread` 拿标题、fid、总页数），每页 40 楼。
4. 按 `#postlist` / `.plhin` / `.authi` 等 Discuz 结构渲染，尽量保留 S1Plus 的屏蔽、标记、收藏、看图、阅读进度；否则这些功能会失效。

风险和边界：

- App 接口仍按账号权限返回；橙球能看说明当前账号在该接口有权限，但发版前要实测 2282947 的 `thread/page` 返回。
- 旧脚本用 XHR 到 app 域，新实现建议用 `GM_xmlhttpRequest` + `@connect`，或同源 `stage1st.com/2b/api/app`，并考虑 WAF cookie；不要直接照搬客户端里的 WebView 验证逻辑。
- 整帖替换 DOM 工作量大，S1Plus 其他功能都依赖原 DOM。建议先用最小独立原型验证 2282947 的 API 返回，再决定是否并入 S1Plus。

下一步需要的数据：在已登录浏览器里打开 2282947，看页面提示文案；或在控制台带当前 `app_sid` 请求 `thread/page`，确认 `list` 有内容。

## 需求 2：搜索栏增加“用户主题 / 作者”选项

### 结论

可实现，风险低。不需要自己拼 `searchid=`，直接提交高级搜索的 POST 字段即可。

### 现状

顶栏搜索栏：

- `#scbar_form` POST 到 `search.php?searchsubmit=yes`。
- 隐藏字段 `#scbar_mod` 由 `#scbar_type_menu` 的 `rel` 决定：
  - `rel="forum"` → 帖子
  - `rel="user"` → 用户
- 输入框是 `#scbar_txt`，参数名 `srchtxt`。
- 选“用户”实际提交 `mod=user&srchtxt=用户名`，只是 Discuz 的用户搜索（查用户/资料），不是按作者搜索主题。

高级搜索页面表单 POST 到 `search.php?mod=forum`，关键字段：

- `formhash`：CSRF
- `srchtxt`：关键词，可为空
- `srchuname`：作者用户名
- `searchsubmit=yes`
- 高级默认全部版块需 `srchfid[]=all`

只搜作者时实测有效字段组合：

```text
formhash=<页面 formhash>
srchtxt=
srchuname=<用户名>
searchsubmit=yes
srchfid[]=all
```

提交后服务端返回 302，跳到：

```text
search.php?mod=forum&searchid=<服务端生成>&searchsubmit=yes
```

翻页地址再带 `searchid=<...>&page=2`。`searchid` 是服务端生成的搜索会话 ID，绑定本次查询且会过期，不能给任意用户名手工拼 `searchid`。正确做法是客户端提交高级搜索 POST，让浏览器跟随跳转，`searchid` 自然出现。

### S1Plus 改动点

当前 S1Plus 只在 `src/ui-lib/navbar/index.js` 里把 `#scbar` 移到窄屏 popover。已实现方式：

1. 在 `#scbar_type_menu` 增加第三项，标签采用短文本“作者”，避免 S1 NUX 固定菜单宽度 `48px` 下溢出；该功能随 `enableGeneralSettings` 开关启停，关闭时移除菜单项并恢复原生状态。
2. 拦截新菜单项点击，避免 Discuz `initSearchmenu` 把 `#scbar_mod` 改成未知 `rel`；点击原生菜单项时退出自定义模式并清理选中状态，同时记录/恢复该原生项（`curtype` 与标签一致），点击菜单空白处不误复位。作者项使用 `aria-current` 标记，不写原生 `curtype`，避免重新初始化时把它当作默认项。
3. 在 `#scbar_form` 的 submit 拦截中，如果当前是自定义模式：
   - preventDefault；
   - 读取 `#scbar_txt`，trim，校验非空和 40 字上限（超限拒绝提交并提示，不截断）；
   - 构造独立隐藏 POST 表单提交到 `search.php?mod=forum`，字段如上；
   - 从当前表单取 `formhash`（缺失则中止并提示，回退查找页面内 `formhash`）；
   - 保留原搜索的 `target`，缺省 `_blank`。
4. 窄屏搜索栏折叠时，`#scbar_type_menu` 随 `#scbar` 一起移入 popover，并跨 popover 打开/关闭保持在内；恢复正常导航/清理时按原顺序/原内联样式放回。popover 内通过 `left: 0 !important` / `top: 100% !important` 定位，并用 `MutationObserver` 在 Discuz `showMenu` 重写内联样式后重新应用，避免相对 fixed popover 坐标偏移。

注意事项：

- `#scbar_type_menu` 在当前论坛 DOM 里是 `#scbar` 的兄弟节点；正常导航和窄屏 popover 两种状态都要测菜单定位/宽度。
- 搜索需要登录，且有服务端频率限制（常见 30 秒），过快会返回提示页，按原页显示即可。
- `srchuname` 搜的是主题发帖人，不包含该用户的回复。要查回复需另走个人空间回复列表（`home.php?mod=space&do=thread&view=me&type=reply&from=space&uid=<uid>`）。
- 禁言用户不影响 `srchuname` 主题检索，符合观察到的“高级搜索能搜出该用户主题”。

## 参考来源

- Greasy Fork `查看S1不可见内容(审核中/禁言)自动版` 源代码与反馈：<https://greasyfork.org/zh-CN/scripts/419494>
- S1-Orange 线程加载与 App API：<https://github.com/wly5556/S1-Orange/blob/main/entry/src/main/ets/pages/NavDest/ThreadPostList.ets>
- S1-Orange API 常量：<https://github.com/wly5556/S1-Orange/blob/main/entry/src/main/ets/api/base.ets>
- S1er Discuz API 参考（搜索字段与 searchid 翻页）：<https://github.com/Shirolin/s1er/blob/main/docs/api_reference.md>
- S1er 高级搜索参数模型：<https://github.com/Shirolin/s1er/blob/main/lib/models/forum_search_query.dart>
