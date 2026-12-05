# Glass New Tab（毛玻璃新标签页）

Chrome 扩展：把新标签页替换为「桌面壁纸背景 + 毛玻璃搜索栏」的极简首页。

## 功能
- 可将本地图片放到扩展目录并命名为 `wallpaper.png` 作为默认背景，也可在右下角齿轮里更换
- 搜索栏最左侧可切换搜索引擎：Bing（默认）/ Google / DuckDuckGo / 百度
- 搜索栏与联想词下拉均为毛玻璃（backdrop-filter blur）效果
- 联想词实时拉取（Bing / Google / DuckDuckGo / 百度建议接口）
- 键盘操作：`/` 聚焦搜索框，↑↓ 选择联想词，Enter 搜索，Esc 关闭
- 右下角齿轮可更换本地壁纸或恢复默认

## 安装（开发者模式）
1. 打开 `chrome://extensions`
2. 右上角开启「开发者模式」
3. 点击「加载已解压的扩展程序」，选择本文件夹
4. 打开新标签页即可生效

## 文件说明
- `manifest.json` — MV3 清单，`chrome_url_overrides` 覆盖新标签页
- `newtab.html` / `style.css` / `newtab.js` — 页面与逻辑
- `icons/` — 扩展图标
- `scripts/make_icons.py` — 图标生成脚本（可选）

## 权限说明
- `storage` / `unlimitedStorage`：保存引擎选择与自定义壁纸
- `host_permissions`：仅用于请求各搜索引擎的联想词接口
