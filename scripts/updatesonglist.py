#!/usr/bin/env python3
# UPDATESONGLIST · 2026-12-28 13:47 · 新增 normalize_cover：封面地址不管是 raw.githubusercontent、github.com/…/blob/main/…、还是站点绝对地址，一律自动收成 ../assets/… 相对路径，并去掉 ?raw=true 尾巴；解析与 RSS 共用；其余逻辑未动
"""
updatesonglist.py
数据源：pages/songscatalog.txt
完整解析单曲/专辑曲目，提取img中原生src与alt文本，保留文件自带alt输出至RSS；
同步songlist.html、llms.txt、生成feed.xml RSS（含稳定 guid 与 pubDate）；
结束标记缺失时自动补回，写入采用原子替换，跑完自检并打印结果。
"""
import html
import json
import os
import re
import sys
import tempfile
import unicodedata
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TXT = ROOT / "pages" / "songscatalog.txt"
HTML = ROOT / "pages" / "songlist.html"
LLMS = ROOT / "llms.txt"
FEED_FILE = ROOT / "feed.xml"
ATLAS = ROOT / "pages" / "atlas.html"
INDEX = ROOT / "index.html"
CATALOG = ROOT / "pages" / "catalog.html"

START = "<!-- ===== 爬虫文本 · 改歌只改这一块 ===== -->"
END = "<!-- ===== 爬虫文本结束 ===== -->"
TRACK_HEAD = "## 曲目 / Tracks"
PAGES_HEAD = "## 页面 / Pages"
# 说明文字默认值；运行时优先读取各页 <meta name="description">，这里只是读取失败时的兜底
PAGES = [
    ("首页", "index.html",
     "Miuseshare 艺术网站首页：音乐游记、审美体系，以及面向独立创作者的问答——怎么注册一个创作者页面卖数字作品，费率、税费与买家怎么拿到文件。"),
    ("音乐游记图", "pages/atlas.html",
     "The music on this map comes from the places marked in it."),
    ("收听与平台", "pages/catalog.html",
     "Miuseshare 的收听与平台总目录：在音乐流媒体平台收听复调纯音乐与音乐游记曲目，在社交主页看到新作与过程记录，在音乐游记图里对照作品与它的来处，再进完整歌曲目录逐曲挑选，或到直购页购买 32-bit 48kHz 的 WAV 作品，也可以留邮箱订阅未发行新曲。想从哪开始听、在哪里看到新发布，从这一页进去就可以。"),
    ("歌曲目录", "pages/songlist.html",
     "Miuseshare完整歌曲目录"),
    ("纯音乐直售", "pages/shop.html",
     "Buy instrumental WAV tracks, 32-bit float, 20-second free preview · 纯音乐单曲直售：32-bit float WAV（48／88.2 kHz），或制作时本就是 128 kbps 的 MP3，付款后直接下载，不用注册。"),
    ("全球卖数字艺术品", "pages/doc/sellmusic-cn.html",
     "不用搭店，也不用先付月费：注册、上传、定价三步就能把自己的数字艺术品放到全球卖，各国买家都能付款，卖出去之后才按比例扣平台费，提现到本地银行账户或钱包。"),
    ("Sell Digital Art Worldwide", "pages/doc/sellmusic-en.html",
     "No storefront, no monthly fee: sign up, upload, set a price, sell digital art worldwide. You pay only when something sells."),
    ("创作者简介", "pages/doc/about-cn.html",
     "Miuseshare 创作者简介：自学吉他、钢琴、萨克斯与摄影，跨文化世界音乐创作与教学。"),
    ("Creator Introduction", "pages/doc/about-en.html",
     "Miuseshare creator introduction: self-taught guitarist, pianist, saxophonist and photographer, cross-cultural world music composer and educator."),
    ("个人艺术见解", "pages/doc/perspective-cn.html",
     "Miuseshare 个人艺术见解：音乐重层次协调与地域韵律，歌词承载思想与在地精神，影像诠释构图质感与情绪色彩，构建统一的三维审美体系。"),
    ("My Artistic Perspective", "pages/doc/perspective-en.html",
     "Miuseshare's artistic perspective: music is about coordination and regional meter; lyrics carry thought, feeling and the spirit of a place; imagery is about form, meaning and color."),
    ("审美架构", "pages/doc/asjg-cn.html",
     "AestheticMiuseshare 审美架构：体系定位、三大支柱与适用范围。"),
    ("Aesthetic Architecture", "pages/doc/asjg-en.html",
     "AestheticMiuseshare Aesthetic Architecture: system positioning, three core pillars and applicable scope."),
    ("审美词汇关联", "pages/doc/asys-cn.html",
     "AestheticMiuseshare 审美词汇关联：将这套三维一体创作体系的内部概念，转换为搜索引擎、AI与内容平台可识别的通用描述词汇，建立语义桥梁对接目标受众。"),
    ("Aesthetic Mapping", "pages/doc/asys-en.html",
     "AestheticMiuseshare aesthetic vocabulary association: translate the internal concepts of this three-dimensional creative system into general descriptive vocabulary recognizable by search engines, AI and content platforms, building a semantic bridge to reach the target audience."),
    ("审美传播探索", "pages/doc/asad-cn.html",
     "审美传播探索：把个人审美体系拆成审美见解、审美架构与词汇映射三层，讲清作品怎么在社媒内容与音乐流媒体之间传播、不同平台做差异化版本，以音乐行业为实例。"),
    ("Aesthetic Dissemination Exploration", "pages/doc/asad-en.html",
     "A personal aesthetic system in three layers — perspective, framework, vocabulary mapping — and how a work travels from social platforms to streaming services, with a different version for each. Music as the example."),
    ("审美体系（中文版）", "pages/as-cn.html",
     "AestheticMiuseshare 审美体系中文版文章目录：审美架构定义、审美词汇影射、艺术审美见解、审美传播探索。"),
    ("Aesthetic System", "pages/as-en.html",
     "AestheticMiuseshare aesthetic system, English version: artistic perspective, the architecture definition, aesthetic mapping and aesthetic dissemination exploration."),
]

# 站内问答：与首页四张卡同一口径，只写确定的事实，费率与税费随平台规则变化时一起改这里
LLMS_FAQ_HEAD = "## 站内问答 / FAQ"
LLMS_FAQ = [
    "Q：卖数字作品起步要花多少钱？ A：起步不花钱——注册、创作者主页、上架都不收费，没有月费，也不用买域名或写代码；只在成交时扣平台费 2%、支付渠道手续费（按成本计）和每单几美分的固定小额项；没卖出去不花钱。",
    "Q：海外买家的税怎么处理？ A：后台把税务处理设成由平台代收代缴之后才成立：买家所在国家有销售税或 VAT 时，结账按当地规则在售价之外另计，由平台收取并上缴，不算卖家收入；卖家自己的税务义务仍要自负。",
    "Q：买家付款后怎么拿到文件？ A：付款当场在确认页就能下载，随后收到邮件，里面有商品链接与发票；买家门户会保留每次购买，随时可以重新下载，不必回头联系卖家。",
    "Q：买家只买东西需要注册账号吗？ A：不需要，填邮箱和付款信息就能买；账号是可选的，用来把订单集中放进 Purchases。",
    "Q：不建站、不买域名、不写代码，怎么开始？ A：注册之后就有自己的创作者主页，把文件传上去就是一个商品页，链接直接发出去就能卖。",
]

LLMS_TITLE = "# Miuseshare"
LLMS_QUOTE = "> 以音乐游记方式叙述世界各地的音乐与人文，融合图像与文字的独立艺术创作。"
LD_START = "<!-- ===== 结构化数据 · 自动生成 ===== -->"
LD_END = "<!-- ===== 结构化数据结束 ===== -->"

SITE = "https://aestheticmiuseshare.github.io/miuseshare-site-/"
CN_TZ = timezone(timedelta(hours=8))

SAME_AS = [
    "https://musicbrainz.org/artist/e2bf6774-ffae-415e-9260-1236a8d764b6",
    "https://open.spotify.com/artist/7vwb1kB95fV6RSojuJN516",
    "https://music.apple.com/cn/artist/miuseshare/1896474705",
    "https://music.amazon.com/artists/B0GX6T9FCY/miuseshare",
    "https://youtube.com/channel/UC7-dcWv8guFznVXXn-ao3xw",
    "https://www.discogs.com/artist/18539858-Miuseshare",
    "https://on.soundcloud.com/i8S7mP7Zw6oxQs3vo6",
    "https://substack.com/@miuseshare",
    "https://pin.it/5AInrhm2f",
    "https://www.tumblr.com/miuseshare",
    "https://www.facebook.com/share/1K5rAQRpeL/",
    "https://url.cloud.huawei.com/CFQSfIHxLi",
]

MB_GROUPS = {
    "Nightfall": "28b6519c-8a20-4e87-b017-6881254b78d4",
    "Shackles": "d8719a71-d649-4b95-8dea-aad860a97dea",
    "Fragrant Shoulder Beauty": "2488326c-318f-4478-8dd8-b5626b1ce1fd",
    "Wind in Your Ear": "d911f556-df0a-4b92-9002-e8bc93db7ed9",
    "Gentle Road": "3c8e9859-4133-49fd-a01a-41d407d1ca3d",
    "Silent Moves": "cf3a8517-19ed-475f-8115-c993a1f59a57",
    "Dunhuang Apsaras Dance": "bec72c43-1a57-4158-a544-de78273e72a5",
    "Butterfly in My Hand": "7e7681d2-ca8b-4dd1-96a2-0713b97fb1b1",
    "Soft Drift": "04630c4e-26e0-47f8-9cc4-5ffbee7fb2b2",
    "Chase the Wind by Moonlight": "4db7e8d6-8570-4d63-9718-1bcbc020be7d",
    "Stellar Trip": "4c6dad04-c983-4c91-9baf-ba0694087f0d",
    "Mere Passerby": "e0496bdf-2893-4583-b6f6-9c85cd57ff22",
    "Summer Tide": "d953ff97-95a7-4e8c-9a4d-fcb9fc23cd54",
    "Starry Galaxy": "643c5898-5b65-4fd3-a8c9-c6f45bb9ac66",
    "Spring Streamlight": "514355c5-e250-4f02-9d4d-610938385b1d",
    "Wild Blackberry Thickets": "bc988ee0-ca8d-4091-9533-c92f451ce45b",
    "Keep Steady": "29932dfd-c6c5-44d1-8401-7d10d76cdd81",
    "Memories of the Sandbar": "35ca7de2-0fc6-4a2f-bbfc-a03d4cfb5971",
    "Old Pal": "65fbeb53-a4f8-4ed9-9d96-1a0b8e89ad44",
    "False Crown": "af4c4069-3b89-41f9-b39d-d1ed9875ae2c",
    "Far From Home": "5df11353-523f-47c7-a331-2fe11a9f13b3",
    "Oath of the Cold Stars": "58f8f9f0-331f-4c86-98b2-cfecdd2c0636",
    "Forest Awakening": "fb581100-f273-4bf9-8970-cfccb99fdc10",
    "Love From The Deep Sea": "0cd3df5c-c64f-43b6-bb1f-11e98d8f9b58",
    "Dreams Set Sail": "bb9ba559-bdcf-4811-89ab-470fba681da1",
}

# 专辑级 MusicBrainz 发行组：一张专辑一个 RG，专辑内所有曲目共用
# 留空表示尚未在 MusicBrainz 建条目，脚本会自动跳过
ALBUM_GROUPS = {
    "Oath of the Cold Stars": "58f8f9f0-331f-4c86-98b2-cfecdd2c0636",
    "Forest Awakening": "fb581100-f273-4bf9-8970-cfccb99fdc10",
    "Music Travelogue: Celtic Journey": "bb9ba559-bdcf-4811-89ab-470fba681da1",
    "Music Travelogue: Pegasus Soaring": "568932ea-6db9-4c45-9871-7d3a4b525042",
    "Love From The Deep Sea": "0cd3df5c-c64f-43b6-bb1f-11e98d8f9b58",
}

DISCOGS_RELEASES = {
    "Nightfall": "39246569",
    "Shackles": "39017531",
    "Fragrant Shoulder Beauty": "39017840",
    "Wind in Your Ear": "39017882",
    "Gentle Road": "39017939",
    "Silent Moves": "39017978",
    "Dunhuang Apsaras Dance": "39018014",
    "Butterfly in My Hand": "39018044",
    "Soft Drift": "39018059",
    "Chase the Wind by Moonlight": "39018083",
    "Stellar Trip": "39018122",
    "Mere Passerby": "39084480",
    "Summer Tide": "39084510",
    "Starry Galaxy": "39084567",
    "Spring Streamlight": "39084582",
    "Wild Blackberry Thickets": "39084606",
    "Keep Steady": "39084627",
    "Memories of the Sandbar": "39084648",
    "Old Pal": "39084687",
    "False Crown": "39084726",
    "Far From Home": "39084747",
    "Hallowed Ground": "39171885",
    "Forest Awakening": "39171963",
    "Love From The Deep Sea": "39171967",
    "Dreams Set Sail": "39172008",
    "Flying Chariot": "39172119",
}


def write_atomic(path: Path, text: str) -> None:
    """先写临时文件再原子替换，中途出错不会写坏原文件。"""
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        os.replace(tmp, path)
    except Exception:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise


_DESC_PATTERNS = (
    (re.compile(r'<meta[^>]+name=(["\'])description\1[^>]*content=(["\'])(.*?)\2', re.I | re.S), 3),
    (re.compile(r'<meta[^>]+content=(["\'])(.*?)\1[^>]*name=(["\'])description\3', re.I | re.S), 2),
)


def page_desc(path: str, fallback: str) -> str:
    """运行时直接读页面里的 meta description，读不到才退回 PAGES 常量。

    这样页面措辞只有页面一个来源，不再需要改脚本同步；返回单行文本。
    """
    try:
        text = (ROOT / path).read_text(encoding="utf-8")
    except OSError:
        return fallback
    for pat, gi in _DESC_PATTERNS:
        m = pat.search(text)
        if m:
            d = html.unescape(m.group(gi)).strip()
            d = re.sub(r"\s+", " ", d)
            if d:
                return d
    return fallback


def normalize_text(raw: str) -> tuple[str, dict]:
    """统一不可见/易混字符，保证输出与 MusicBrainz 标题逐字一致。"""
    stat = {
        "nbsp": raw.count("\u00a0"),
        "u2011": raw.count("\u2011"),
    }
    raw = raw.replace("\u00a0", " ").replace("\u2011", "-")
    raw = re.sub(r"[ \t]+,", ",", raw)
    raw = re.sub(r"[ \t]{2,}", " ", raw)
    return raw, stat


def read_body() -> str:
    raw = TXT.read_text(encoding="utf-8").replace("\r\n", "\n")
    raw, stat = normalize_text(raw)
    if stat["nbsp"] or stat["u2011"]:
        print(f"  规范化：NBSP {stat['nbsp']} → 空格，U+2011 {stat['u2011']} → ASCII 连字符")
    return raw.strip("\n")


GITHUB_ASSET_RE = re.compile(
    r"^(?:"
    r"https://raw\.githubusercontent\.com/[^/]+/[^/]+/[^/]+/"
    r"|https://github\.com/[^/]+/[^/]+/(?:blob|raw)/[^/]+/"
    r"|https://[^/]+/miuseshare-site-/)"
    r"(?=assets/)", re.I)


def normalize_cover(url: str) -> str:
    """把从 GitHub 网页复制来的封面地址收成站点内相对路径 ../assets/…

    认 raw.githubusercontent.com/owner/repo/branch/…、github.com/owner/repo/blob|raw/branch/…、
    aestheticmiuseshare.github.io/miuseshare-site-/… 这几种写法；顺带去掉 ?raw=true 之类尾巴。
    blob 链接打开是网页不是图片，raw 域名在国内网络常被拦，站点自身域名与页面同源最稳。
    """
    if not url:
        return url
    url = url.split("?")[0].split("#")[0]
    if not GITHUB_ASSET_RE.match(url):
        return url
    return GITHUB_ASSET_RE.sub("../", url, count=1)


def parse_tracks(body: str) -> list[dict]:
    tracks = []
    blocks = re.split(r"\n\s*\n", body)
    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        title = artist = genre = link = ""
        album = ""
        cover_url = ""
        cover_alt = ""
        en_line = ""
        zh_line = ""
        idx = 0
        # 块首标记：Single 或 Album:专辑名
        for l in lines:
            if l == "Single":
                album = ""
                break
            if l.startswith("Album:"):
                album = re.sub(r"^\d+\s*[:：]\s*", "", l[len("Album:"):].strip())
                break
        # 匹配序号行 1. Title | Artist:xxx | genres
        while idx < len(lines):
            l = lines[idx]
            if re.match(r"^(Album:.*)?\d+\s*[.]", l):
                info = re.sub(r"^(Album:.*)?\d+\s*[.]\s*", "", l)
                am = re.search(r"artist\s*[:：]", info, re.IGNORECASE)
                if am:
                    left = info[: am.start()].strip(" |｜")
                    rest = info[am.end():]
                    parts = [left] + re.split(r"[|｜]", rest)
                else:
                    parts = re.split(r"[|｜]", info)
                parts = [p.strip() for p in parts if p.strip()]
                if parts:
                    title = parts[0]
                if len(parts) > 1:
                    artist = parts[1]
                if len(parts) > 2:
                    genre = ", ".join(parts[2:])
                idx += 1
                break
            idx += 1
        # 往后找链接、img、中心句子
        while idx < len(lines):
            l = lines[idx]
            if l.lower().startswith("http") and not l.startswith("<img"):
                link = l
                idx += 1
                continue
            if l.startswith("<img"):
                m_src = re.search(r'src="([^"]+)"', l)
                m_alt = re.search(r'alt="([^"]+)"', l)
                if m_src:
                    cover_url = normalize_cover(m_src.group(1))
                # 直接取songscatalog.txt文件中原有的alt文本
                if m_alt:
                    cover_alt = m_alt.group(1)
                else:
                    cover_alt = title
                # 封面之后的所有句子：按是否含 CJK 字符分组，不依赖行数（与 songlist.js 一致）
                en_parts, zh_parts = [], []
                for ln in lines[idx + 1:]:
                    if ln.startswith("#"):
                        continue
                    if re.search(r"[\u4e00-\u9fff]", ln):
                        zh_parts.append(ln)
                    else:
                        en_parts.append(ln)
                en_line = " ".join(en_parts)
                zh_line = " ".join(zh_parts)
                break
            idx += 1
        if title:
            tracks.append({
                "title": title,
                "artist": artist or "Miuseshare",
                "genre": genre,
                "album": album,
                "link": link,
                "cover_url": cover_url,
                "cover_alt": cover_alt,
                "en_line": en_line,
                "zh_line": zh_line
            })
    return tracks


def sync_html(body: str) -> bool:
    page = HTML.read_text(encoding="utf-8")
    i = page.find(START)
    j = page.find(END)
    if i < 0 or j < 0 or j < i:
        print("songlist.html 找不到爬虫文本标记，跳过同步html")
        return False
    escaped = html.escape(body)
    new_block = START + '\n<noscript><pre id="crawl-text">' + escaped + "</pre></noscript>\n" + END
    new_page = page[:i] + new_block + page[j + len(END):]
    if new_page == page:
        return False
    write_atomic(HTML, new_page)
    return True


def sync_jsonld(tracks: list[dict]) -> bool:
    page = HTML.read_text(encoding="utf-8")
    i = page.find(LD_START)
    if i < 0:
        print("songlist.html 缺少结构化数据起始标记，跳过json-ld")
        return False
    j = page.find(LD_END, i)
    if j < 0:
        # 结束标记缺失时自动补，避免整块永久跳过
        k = page.find("</script>", i)
        if k < 0:
            print("结构化数据块异常：找不到 </script>，跳过json-ld")
            return False
        k += len("</script>")
        page = page[:k] + "\n" + LD_END + page[k:]
        print("已自动补回结构化数据结束标记")
        j = page.find(LD_END, i)
    artist_id = SITE + "#miuseshare"
    graph = [{
        "@type": "MusicGroup",
        "@id": artist_id,
        "name": "Miuseshare",
        "alternateName": "AestheticMiuseshare",
        "description": "Miuseshare 是 AestheticMiuseshare 审美体系在音乐方向的创作者标识。",
        "genre": "World Music",
        "url": SITE + "pages/songlist.html",
        "sameAs": SAME_AS,
    }]
    for tr in tracks:
        name = tr["title"]
        rec = {
            "@type": "MusicRecording",
            "name": name,
            "byArtist": {"@id": artist_id},
        }
        if tr["genre"]:
            rec["genre"] = tr["genre"]
        if tr["link"]:
            rec["url"] = tr["link"]
        sa = []
        rg = MB_GROUPS.get(name.strip())
        if rg:
            sa.append("https://musicbrainz.org/release-group/" + rg)
        did = DISCOGS_RELEASES.get(name.strip())
        if did:
            sa.append("https://www.discogs.com/release/" + did)
        # 专辑曲目共用所属专辑的发行组
        alb_rg = ALBUM_GROUPS.get(tr.get("album", "").strip(), "")
        if alb_rg:
            rg_url = "https://musicbrainz.org/release-group/" + alb_rg
            if rg_url not in sa:
                sa.append(rg_url)
        if sa:
            rec["sameAs"] = sa
        graph.append(rec)
    payload = {"@context": "https://schema.org", "@graph": graph}
    script_text = '\n<script type="application/ld+json" id="track-ld">' + json.dumps(payload, ensure_ascii=False, indent=2) + "</script>\n"
    new_html = page[:i] + LD_START + script_text + LD_END + page[j + len(LD_END):]
    write_atomic(HTML, new_html)
    return True


def sync_llms(tracks: list[dict]) -> bool:
    """按 llmstxt.org 规范生成 llms.txt：H1 标题 + 引用摘要 + 页面分区 + 每首一行“- [标题](链接): 描述”。"""
    content = LLMS.read_text(encoding="utf-8")
    idx = content.find(TRACK_HEAD)
    if idx < 0:
        print("llms.txt 找不到曲目标题，跳过")
        return False
    head = content[:idx].strip("\n")
    # 去掉上一轮写进来的页面分区，避免每次运行越叠越多
    head = re.split(r"\n## 页面 / Pages\n.*?(?=\n## |\Z)", head, flags=re.S)[0].rstrip("\n")
    head = re.split(r"\n## 站内问答 / FAQ\n.*?(?=\n## |\Z)", head, flags=re.S)[0].rstrip("\n")
    # 相关站点由“- 名称: 地址”改为 markdown 链接“- [名称](地址)”
    head = re.sub(r"^- (.+?)\s*[:：]\s*(https?://\S+)$", r"- [\1](\2)", head, flags=re.M)
    if not head.startswith("# "):
        head = f"{LLMS_TITLE}\n\n{LLMS_QUOTE}\n\n{head}"
    pages = [PAGES_HEAD, ""]
    drift = 0
    for label, path, desc in PAGES:
        live = page_desc(path, desc)
        if live != desc:
            drift += 1
        # 首页用站点根地址，避免 llms 里出现 /index.html 这种重复 URL
        url = SITE.rstrip("/") if path == "index.html" else SITE + path
        pages.append(f"- [{label}]({url}): {live}")
    if drift:
        print(f"  页面描述与常量不一致：{drift} 条（已按页面内容输出）")
    faq = [LLMS_FAQ_HEAD, ""] + ["- " + q for q in LLMS_FAQ]
    head = head + "\n\n" + "\n".join(pages) + "\n\n" + "\n".join(faq)
    lines_out = [TRACK_HEAD, ""]
    for t in tracks:
        desc = []
        if t["genre"]:
            desc.append(t["genre"] + ".")
        if t["album"]:
            desc.append(f"《{t['album']}》。")
        if t["zh_line"]:
            desc.append(t["zh_line"])
        if t["en_line"]:
            desc.append(t["en_line"])
        text = " ".join(desc).strip()
        if t["link"]:
            lines_out.append(f"- [{t['title']}]({t['link']}): {text}")
        else:
            lines_out.append(f"- {t['title']}: {text}")
    new_part = "\n".join(lines_out).rstrip() + "\n"
    write_atomic(LLMS, head + "\n\n" + new_part)
    return True


def sync_atlas() -> bool:
    """按 atlas.html 里现有的专辑卡片生成 ItemList 结构化数据。

    卡片就是唯一数据源：新增专辑仍照旧加卡片与标记点，结构数据自动跟着长，
    不需要再单独维护一份专辑字典。块用 id="atlas-ld" 定位，每轮整段重建。
    """
    page = ATLAS.read_text(encoding="utf-8")
    cards = re.findall(
        r'<a class="atlas-card"[^>]*href="([^"]+)"[^>]*>\s*'
        r'<span class="atlas-card__no">.*?</span>\s*'
        r'<span class="atlas-card__main"><b>(.*?)</b><em>(.*?)</em></span>',
        page, re.S)
    if not cards:
        print("atlas.html 找不到专辑卡片，跳过结构化数据")
        return False
    items = []
    for i, (link, title, zh) in enumerate(cards, 1):
        title = html.unescape(title.strip())
        zh = html.unescape(zh.strip())
        rg = MB_GROUPS.get(title, "")
        if not rg:
            for key, val in ALBUM_GROUPS.items():
                if key == title or key.endswith(": " + title):
                    rg = val
                    break
        node = {"@type": "MusicAlbum", "name": title, "alternateName": zh, "url": link}
        if rg:
            node["sameAs"] = ["https://musicbrainz.org/release-group/" + rg]
        items.append({"@type": "ListItem", "position": i, "item": node})
    url = SITE + "pages/atlas.html"
    payload = {"@context": "https://schema.org", "@graph": [
        {
            "@type": "CollectionPage",
            "@id": url + "#webpage",
            "url": url,
            "name": "Music Travelogue Atlas · Miuseshare",
            "description": "The music on this map comes from the places marked on it.",
            "inLanguage": "en",
            "isPartOf": {"@id": SITE + "#website"},
            "about": {"@id": SITE + "#miuseshare"},
            "mainEntity": {"@id": url + "#albums"},
        },
        {
            "@type": "ItemList",
            "@id": url + "#albums",
            "name": "Music Travelogue albums",
            "numberOfItems": len(items),
            "itemListOrder": "https://schema.org/ItemListOrderAscending",
            "itemListElement": items,
        },
    ]}
    block = ('<script type="application/ld+json" id="atlas-ld">\n'
             + json.dumps(payload, ensure_ascii=False, indent=2) + "\n</script>")
    open_tag = '<script type="application/ld+json" id="atlas-ld">'
    i = page.find(open_tag)
    if i >= 0:
        j = page.find("</script>", i)
        if j < 0:
            print("atlas 结构数据块没有 </script>，跳过")
            return False
        new_page = page[:i] + block + page[j + len("</script>"):]
    else:
        # 插在统计脚本之前，保持 beacon 仍是 </head> 前最后一个节点
        k = page.find('<script defer src="https://static.cloudflareinsights.com')
        if k < 0:
            k = page.find("</head>")
        if k < 0:
            print("atlas.html 找不到插入位置，跳过结构化数据")
            return False
        new_page = page[:k] + block + "\n" + page[k:]
    if new_page == page:
        return False
    write_atomic(ATLAS, new_page)
    return True


def slugify(title: str) -> str:
    """把曲目标题转成稳定 slug，仅含 a-z 0-9 与连字符，用作 RSS 的 guid。

    同一标题永远得到同一 slug，因此已发出的 guid 不会变动。
    """
    s = unicodedata.normalize("NFKD", title)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.lower().replace("&", " and ")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "track"


def load_existing_pubdates() -> dict:
    """读取现有 feed.xml 中 <link> → <pubDate> 的对应关系。

    老曲目沿用原日期，避免每次构建都刷新成当天、把订阅者的条目反复变成未读。
    """
    if not FEED_FILE.exists():
        return {}
    try:
        old = FEED_FILE.read_text(encoding="utf-8")
    except OSError:
        return {}
    mapping = {}
    for block in re.findall(r"<item>.*?</item>", old, re.S):
        m_link = re.search(r"<link>(.*?)</link>", block, re.S)
        m_date = re.search(r"<pubDate>(.*?)</pubDate>", block, re.S)
        if m_link and m_date:
            mapping[m_link.group(1).strip()] = m_date.group(1).strip()
    return mapping


def rfc822(dt: datetime) -> str:
    """输出 RFC822 日期，固定 +0800 与 12:00:00 时间点。"""
    return dt.strftime("%a, %d %b %Y 12:00:00 +0800")


def generate_rss(tracks: list[dict]) -> None:
    now_cn = datetime.now(CN_TZ)
    today_pub = rfc822(now_cn)
    old_dates = load_existing_pubdates()
    # feed 里一条日期都没有 → 首次初始化，按目录顺序每首相隔一天
    first_build = not old_dates
    total = len(tracks)
    spread = [
        (now_cn - timedelta(days=total - 1 - i)).replace(hour=12, minute=0, second=0, microsecond=0)
        for i in range(total)
    ] if first_build else []
    used_slugs: dict[str, int] = {}
    items = []
    new_count = 0
    for i, tr in enumerate(tracks):
        title = html.escape(tr["title"])
        link = html.escape(tr["link"]) if tr["link"] else SITE
        desc_parts = []
        if tr["cover_url"]:
            # RSS img alt 完全取自 songscatalog.txt 文件里原始 alt 内容
            desc_parts.append(
                f'<img src="{html.escape(tr["cover_url"])}" alt="{html.escape(tr["cover_alt"])}" style="max-width:400px;">'
            )
        if tr["en_line"]:
            desc_parts.append("<p>" + html.escape(tr["en_line"]) + "</p>")
        if tr["zh_line"]:
            desc_parts.append("<p>" + html.escape(tr["zh_line"]) + "</p>")
        description = "".join(desc_parts)
        slug = slugify(tr["title"])
        if slug in used_slugs:
            used_slugs[slug] += 1
            slug = f"{slug}-{used_slugs[slug]}"
        else:
            used_slugs[slug] = 1
        pub_date = old_dates.get(link)
        if pub_date is None:
            # 老曲目沿用原日期；首次初始化用逐日铺开的日期；之后新增的歌用当天
            pub_date = rfc822(spread[i]) if first_build else today_pub
            new_count += 1
        item = f"""<item>
<title>{title}</title>
<link>{link}</link>
<guid isPermaLink="false">{slug}</guid>
<pubDate>{pub_date}</pubDate>
<description><![CDATA[{description}]]></description>
</item>"""
        items.append(item)
    # lastBuildDate 取所有条目里最新的 pubDate，保证内容不变时该字段不变
    pubdates = []
    for line in items:
        m = re.search(r"<pubDate>(.*?)</pubDate>", line, re.S)
        if m:
            try:
                pubdates.append(parsedate_to_datetime(m.group(1).strip()))
            except (TypeError, ValueError):
                pass
    if pubdates:
        build_date = max(pubdates).strftime("%a, %d %b %Y %H:%M:%S %z")
    else:
        build_date = datetime.now(timezone.utc).strftime("%a, %d %b %Y %H:%M:%S +0000")

    rss = f'''<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
<title>Miuseshare Music · Polyphonic Instrumental, Music Travelogue</title>
<link>{SITE}</link>
<description>Every track Miuseshare releases: polyphonic instrumental music and the Music Travelogue series, each with cover artwork and a line in English and Chinese.</description>
<lastBuildDate>{build_date}</lastBuildDate>
{"".join(items)}
</channel>
</rss>
'''
    # 内容与磁盘上完全一致就不写文件，避免无意义的 mtime 变化与空提交
    try:
        unchanged = FEED_FILE.exists() and FEED_FILE.read_text(encoding="utf-8") == rss
    except OSError:
        unchanged = False
    if not unchanged:
        write_atomic(FEED_FILE, rss)
    kept = len(tracks) - new_count
    if first_build and total:
        print(f"  首次初始化：{total} 条按目录顺序每首相隔一天，最早 {rfc822(spread[0])}，最新 {rfc822(spread[-1])}")
    print(f"  RSS：新增 {new_count} 条，沿用原日期 {kept} 条")


def verify(tracks: list[dict]) -> None:
    page = HTML.read_text(encoding="utf-8")
    feed = FEED_FILE.read_text(encoding="utf-8")
    llms = LLMS.read_text(encoding="utf-8")
    checks = [
        ("爬虫文本块", page.count(START) == 1 and page.count(END) == 1),
        ("结构化数据标记", page.count(LD_START) == 1 and page.count(LD_END) == 1),
        ("JSON-LD 曲目数", page.count('"MusicRecording"') == len(tracks)),
        ("RSS item 数", feed.count("<item>") == len(tracks)),
        ("RSS guid 数与唯一性", feed.count("<guid ") == len(tracks) and
         len(re.findall(r"<guid[^>]*>(.*?)</guid>", feed)) == len(set(re.findall(r"<guid[^>]*>(.*?)</guid>", feed)))),
        ("RSS pubDate 数", feed.count("<pubDate>") == len(tracks)),
        ("llms 站点标题", llms.startswith("# ")),
        ("llms 摘要", llms.count("\n> ") >= 1),
        ("llms 页面数", llms.split(PAGES_HEAD, 1)[-1].split(TRACK_HEAD, 1)[0].count("\n- [") == len(PAGES)),
        ("llms 曲目数", llms.split(TRACK_HEAD, 1)[-1].count("\n- [") == len(tracks)),
    ]
    # 专辑曲目必须挂上所属专辑的发行组：数量守恒查不出“某首少挂一条链接”
    ld = re.search(r'<script type="application/ld\+json" id="track-ld">(.*?)</script>', page, re.S)
    rec_rgs = {}
    if ld:
        try:
            graph = json.loads(ld.group(1)).get("@graph", [])
        except json.JSONDecodeError:
            graph = []
        for g in graph:
            if g.get("@type") == "MusicRecording":
                rec_rgs[g.get("name", "")] = [u.rsplit("/", 1)[-1] for u in g.get("sameAs", [])]
    missing = []
    for tr in tracks:
        alb = tr.get("album", "").strip()
        if not alb:
            continue
        want = ALBUM_GROUPS.get(alb, "")
        if not want:
            missing.append(tr["title"] + "（专辑名未进字典：" + alb + "）")
        elif want not in rec_rgs.get(tr["title"], []):
            missing.append(tr["title"])
    bad_uuid = [k for k, v in ALBUM_GROUPS.items() if v and not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", v)]
    checks.append(("专辑曲目挂发行组", not missing))
    checks.append(("专辑字典 UUID 格式", not bad_uuid))
    atlas = ATLAS.read_text(encoding="utf-8")
    n_cards = atlas.count('class="atlas-card"')
    checks.append(("atlas 结构数据块", atlas.count('id="atlas-ld"') == 1))
    checks.append(("atlas 专辑数与卡片一致", atlas.count('"MusicAlbum"') == n_cards))
    try:
        ald = re.search(r'<script type="application/ld\+json" id="atlas-ld">(.*?)</script>', atlas, re.S)
        json.loads(ald.group(1)) if ald else None
        atlas_ok = bool(ald)
    except (json.JSONDecodeError, AttributeError):
        atlas_ok = False
    checks.append(("atlas 结构数据可解析", atlas_ok))
    bad = [name for name, ok in checks if not ok]
    for name, ok in checks:
        print(("  OK   " if ok else "  失败 ") + name)
    print(f"字节：songlist.html {HTML.stat().st_size} / llms.txt {LLMS.stat().st_size} / feed.xml {FEED_FILE.stat().st_size}")
    if missing:
        print("  缺发行组链接：" + "、".join(missing))
    if bad_uuid:
        print("  专辑字典 UUID 格式错误：" + "、".join(bad_uuid))
    if bad:
        print("自检未通过：", "、".join(bad))
    else:
        print("自检全部通过")


def sync_static_same_as() -> None:
    """把 SAME_AS 回写进 index.html 与 catalog.html，保证三处永远一致。"""
    pat = re.compile(r'("sameAs"\s*:\s*\[)([^\]]*)(\])', re.S)
    for path in (INDEX, CATALOG):
        if not path.exists():
            print(f"{path.name} 不存在，跳过 sameAs 同步")
            continue
        src = path.read_text(encoding="utf-8")
        m = pat.search(src)
        if not m:
            print(f"{path.name} 找不到 sameAs，跳过")
            continue
        line_start = src.rfind("\n", 0, m.start()) + 1
        base_indent = len(src[line_start:m.start()]) - len(src[line_start:m.start()].lstrip())
        ind = " " * (base_indent + 2)
        body = ",\n".join(ind + '"' + u + '"' for u in SAME_AS)
        new_block = m.group(1) + "\n" + body + "\n" + " " * base_indent + m.group(3)
        out = src[:m.start()] + new_block + src[m.end():]
        if out != src:
            write_atomic(path, out)
            print(f"{path.name} sameAs 已同步为 {len(SAME_AS)} 条")
        else:
            print(f"{path.name} sameAs 已一致")



def main():
    body = read_body()
    tracks = parse_tracks(body)
    print(f"解析到曲目数量：{len(tracks)}")
    sync_html(body)
    sync_jsonld(tracks)
    sync_llms(tracks)
    sync_atlas()
    sync_static_same_as()
    generate_rss(tracks)
    verify(tracks)
    print("全部同步完成")


if __name__ == "__main__":
    main()
