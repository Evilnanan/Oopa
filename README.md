# Oopa

Oopa 是给 [Oopz 网页端](https://web.oopz.cn/) 用的油猴脚本。它把桌面布局分成几个手机上可以切换的视图，并精简广告、发现推荐和商城推广。

## 安装

1. 在手机上安装 Tampermonkey。安卓可使用 [Edge 版](https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndfphd) 或 [Firefox 版](https://addons.mozilla.org/android/addon/tampermonkey/)，iPhone 可使用 [Safari 版](https://www.tampermonkey.net/?browser=safari)。
2. [安装 Oopa](https://raw.githubusercontent.com/Evilnanan/Oopa/main/oopa.user.js)，在 Tampermonkey 中确认安装。
3. 打开或刷新 [Oopz 网页端](https://web.oopz.cn/)。默认在窄屏显示底栏，广告和推荐过滤也适用于桌面。

安卓版 Edge 需要在「扩展 → 管理扩展 → Tampermonkey 的 ⋮」里开启「允许用户脚本」。部分版本用管理扩展页面右上角齿轮里的「开发者模式」开关。[Tampermonkey 官方图解](https://www.tampermonkey.net/faq.php?locale=zh&q=Q209)

## 手机上怎么用

| 视图 | 用途 |
| --- | --- |
| 列表 | 切换域、频道，访问头像和语音控件 |
| 内容 | 看聊天和使用输入框，独立登录页中聚焦登录表单 |
| 右侧 | 查看成员栏和右侧控件 |
| 全览 | 缩放查看整个界面，方便操作弹窗或查看登录协议 |
| 调整 | 手动拖动横向位置，也可点击「原版」临时停用脚本 |

如果遇到 Oopz 的弹窗超出当前视图，先点「全览」。切到原版后，点右下角的「恢复 Oopa」即可切回。地址栏删除 `oopa=off` 参数也能恢复。

## 覆盖范围

- 过滤 Oopz 已确认的广告列表、发现推荐和下发的发现及商城菜单。Flutter 画布内固定的导航图标仍可能显示。
- 登录、私信、频道和语音沿用 Oopz 的界面和操作。已用 Chromium 手机视口验证脚本启动、视图切换和官方登录表单交互。已登录账号的收发消息和语音通话尚未实测。
