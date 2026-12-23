# Royal TSX 中文汉化脚本

这个仓库用于直接汉化你本机已安装的 `Royal TSX.app`（不是源码编译），并提供 26.0.1001.0 的本地许可补丁。

## 适用版本

- `Royal TSX 26.0.1001.0`（默认）
- `Royal TSX 26.0.1000.0`
- `Royal TSX 6.4.5.1000`
- `Royal TSX 6.4.3.1000`
- `Royal TSX 6.3.0.1000`

## 汉化方式

采用固定模板替换：

1. 仓库内保存已完成汉化的目标文件
2. 执行脚本时先备份原文件
3. 再把模板文件直接覆盖到 App 对应路径
4. 清理影响签名的扩展属性，以本机 ad-hoc 签名重新签名并校验 App

不依赖在线翻译，不做动态词条处理，结果可复现。

## 目录结构

- `royal_chinese.sh`：汉化入口脚本（推荐）
- `royal_license.sh`：26.0.1001.0 本地许可补丁入口脚本
- `scripts/royal_chinese.mjs`：汉化主逻辑
- `scripts/royal_license.mjs`：许可补丁主逻辑
- `templates/26.0.1001.0/`：26.0.1001.0 汉化模板（默认）
- `templates/26.0.1001.0/MANIFEST.txt`：26.0.1001.0 模板文件校验清单（sha256）
- `templates/26.0.1000.0/`：26.0.1000.0 汉化模板
- `templates/26.0.1000.0/MANIFEST.txt`：26.0.1000.0 模板文件校验清单（sha256）
- `templates/6.4.5.1000/`：6.4.5.1000 汉化模板
- `templates/6.4.5.1000/MANIFEST.txt`：6.4.5.1000 模板文件校验清单（sha256）
- `templates/6.4.3.1000/`：6.4.3.1000 汉化模板
- `templates/6.4.3.1000/MANIFEST.txt`：6.4.3.1000 模板文件校验清单（sha256）
- `templates/6.3.0.1000/`：该版本的汉化模板文件
- `templates/6.3.0.1000/MANIFEST.txt`：模板文件校验清单（sha256）
- `license/26.0.1001.0.json`：26.0.1001.0 许可补丁规范
- `license/26.0.1000.0.json`：26.0.1000.0 许可补丁规范
- `backups/`：每次执行前自动备份

执行前会自动校验所选模板的 `MANIFEST.txt` 和全部 SHA-256 摘要。模板内容缺失、重复、意外或被修改时，脚本会在备份和覆盖 App 之前终止。

替换应用资源会使厂商签名失效，因此正常执行会将 App 重签名为本机 ad-hoc 签名，并保留原有 entitlements、hardened runtime 标记，最后用 `codesign --verify --deep --strict` 校验。`--dry-run` 不会修改 App、扩展属性或签名。官方更新或重新安装会恢复厂商签名，但也会覆盖汉化，更新后重新执行脚本即可。

## 当前替换文件

- `Contents/Resources/zh-Hans.lproj/Localizable.strings`
- `Contents/Frameworks/RoyalTSXNativeUI.framework/Versions/A/Resources/PluginGallery/index.html`
- `Contents/Frameworks/RoyalTSXNativeUI.framework/Versions/A/Resources/PluginGallery/js/language.js`
- `Contents/Frameworks/RoyalTSXNativeUI.framework/Versions/A/Resources/PluginGallery/js/language_zh.js`

26.0.1001.0 的主界面字符串共有 2064 条，模板完整覆盖全部条目，并加入 `zh-Hans.lproj` 和 PluginGallery 的中文语言文件。26.0.1001.0 与 26.0.1000.0 的界面字符串、PluginGallery 资源一致，因此模板复用同一份译文。

## 使用方法

### 1) 首次赋权

```bash
chmod +x royal_chinese.sh royal_license.sh
```

### 2) 直接执行汉化（自动识别 `/Applications/Royal TSX.app`）

```bash
./royal_chinese.sh
```

### 3) 指定 App 路径（如果不在默认位置）

```bash
./royal_chinese.sh --app "/Applications/Royal TSX.app"
```

### 4) 仅预览，不写入

```bash
./royal_chinese.sh --dry-run
```

### 5) 指定模板版本

```bash
./royal_chinese.sh --version 6.4.5.1000
```

不指定 `--version` 时使用 26.0.1001.0；需要处理其他已支持版本时显式指定对应版本。

## 26.0.1001.0 本地许可补丁

在退出 `Royal TSX` 后执行：

```bash
./royal_license.sh --dry-run
./royal_license.sh
```

可选参数：

```bash
./royal_license.sh --name "cracked@macked.app" --to "2099-12-31"
./royal_license.sh --app "/Applications/Royal TSX.app"
```

许可补丁会：

1. 校验 App 构建号和 `RoyalApps.Licensing.dll` 原始 SHA-256
2. 备份并修改 `RoyalApps.Licensing.dll` 的许可签名校验逻辑
3. 生成新版 CBOR 格式许可密钥并写入
   `~/Library/Application Support/Royal TSX/License.xml`
4. 在 `Info.plist` 的 `LSEnvironment` 中设置
   `ROYALAPPS_LICENSECHECK_URL=about:blank`，让在线许可检查直接失败，避免本地许可被远端清空
5. 对 App 做本机 ad-hoc 重签名并校验

`--version` 默认值为 `26.0.1001.0`，对应规范文件 `license/26.0.1001.0.json`。26.0.1001.0 的 `RoyalApps.Licensing.dll` 与 26.0.1000.0 完全相同，因此复用同一处校验补丁。补丁只适配对应构建；App 更新或重装后原始文件会恢复，需要重新处理或补充新的规范文件。

许可补丁生成的 key 只有在应用了同一补丁的 App 上才会通过校验；未修改的原版 App 仍会按厂商 ECDSA 公钥校验签名。

## 回滚

每次执行都会生成备份目录，例如：

- `backups/20260302-231500/...`

汉化脚本会备份被替换的资源文件；许可脚本会备份 `RoyalApps.Licensing.dll`、`License.xml` 和 `Info.plist`。把备份文件复制回原 App 路径（或用户目录路径）即可回滚。

备份用于回滚本地修改；若需恢复 Royal Apps 的厂商签名，请重新安装官方版本。

## 生效方式

- 完全退出并重启 `Royal TSX`
- 可在 `Royal TSX -> Licensing...` 面板确认许可状态

## 常见问题

### 1) 权限不足

如果没有写入 `/Applications` 权限：

```bash
sudo ./royal_chinese.sh
sudo ./royal_license.sh
```

### 2) 版本不一致

脚本会显示当前 App 构建号和模板/规范版本。26.0 许可补丁目前支持构建 `26.0.1001.0`（默认）和 `26.0.1000.0`；汉化脚本若构建号不一致会给出提示，确认兼容性后再替换。

### 3) 应用正在运行

许可脚本写入 `License.xml` 和 App 文件前需要先退出 `Royal TSX`，否则会终止并提示退出应用；汉化脚本建议退出后执行，最后重启生效。
