Miuseshare · Vault 未发行试听
更新 2026-12-20
======================================

一、四个文件各管什么

  pages/vault.html
      订阅者看的试听页。输密码 → 列曲目 → 点加载才解密播放。
      不引站点 style.css，样式全内联，窄屏不会溢出。
      不进 sitemap、不挂导航、noindex。

  pages/vault-tracks.json
      曲目登记表，页面读它。三个字段：updated 日期、
      check 校验串、tracks 曲目数组。
      这个文件是公开可读的，只含密文文件名，不含音频。

  assets/tool/vault-crypt.html
      自己的加密工具。选 mp3 + 填密码 → 下载 .bin，
      同时给出 check 校验串。全部在本机完成，不上传任何东西。

  assets/vault/
      放 .bin 密文和这份说明。

二、上线顺序（照这个顺序不会出错）

  1. 传 assets/tool/vault-crypt.html
  2. 传 pages/vault.html
  3. 传 pages/vault-tracks.json 空模板
     → 页面显示“这一期还没有曲目”，不再报读取失败
  4. 打开工具页填密码 → 复制第③步 check 串 → 填进 json 的 check
     （不填 check，页面会锁死，提示“还没设置校验串”）
  5. 工具页选 mp3 → 加密 → 下载 .bin → 传到 assets/vault/
  6. 在 json 的 tracks 里加一行，刷新页面就能看到

三、密码

  - 至少 8 位，字母＋数字；只在本地加密，不上传、不存服务器
  - 所有 .bin 和 check 串必须用同一个密码。换密码等于全部重做
  - 密码写在订阅邮件里发给订阅者，页面本身不保存密码

四、命名

  YYMMDD_曲目简写_随机6位.bin
  例：261220_apennine_k9d2f4.bin
  日期看批次、简写认得出是哪首、随机段防猜

五、vault-tracks.json 字段

  updated   日期，手改
  check     校验串，v1: 开头，从工具页复制
  tracks[]  每条：
            title     曲名
            album     项目或专辑
            duration  时长，如 5:12
            period    期号，如 01
            file      密文文件名，如 261220_apennine_k9d2f4.bin
            note      备注，可省

六、要知道的两件事

  - 仓库是公开的，json 和 .bin 的文件名别人都看得到；
    但音频是 AES-GCM 密文，没有密码解不开也播不出。
  - 一首曲正式发行后：json 里删掉那行，同时删掉对应 .bin。
