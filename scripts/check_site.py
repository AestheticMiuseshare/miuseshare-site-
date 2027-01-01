#!/usr/bin/env python3
"""站点开工自检（只读，不写任何文件）。

跑一次把容易出的硬伤全查出来：坏链、相对路径错层、canonical/og:url 与实际路径不一致、
JSON-LD 坏掉、FAQPage 重复、icon 重复、标题过长过短、sitemap 与实际页面不一致、
llms.txt 里写了不存在的页面、页面里漏出 raw.githubusercontent 之类。

用法：
    python scripts/check_site.py            # 全部检查
    python scripts/check_site.py --quiet    # 只打印问题

退出码：0 = 无硬伤；1 = 有硬伤（CI 会变红）。
"""
from __future__ import annotations

import json
import re
import sys
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://aestheticmiuseshare.github.io/miuseshare-site-/"
SKIP_DIRS = {".git", ".github", "node_modules"}

hard: list[str] = []
soft: list[str] = []


def rel(p: Path) -> str:
    return p.relative_to(ROOT).as_posix()


def html_files() -> list[Path]:
    out = []
    for p in sorted(ROOT.rglob("*.html")):
        if any(d in p.parts for d in SKIP_DIRS):
            continue
        out.append(p)
    return out


def read(p: Path) -> str:
    return p.read_text(encoding="utf-8", errors="ignore")


# ---------- 1. 相对引用（坏链 / 错层） ----------
LINK_RE = re.compile(r'(?:href|src)="([^"]+)"')


def check_links(files: list[Path]) -> None:
    for f in files:
        s = read(f)
        for raw in LINK_RE.findall(s):
            u = raw.strip()
            if not u or u.startswith(("#", "http", "//", "mailto", "javascript", "data:", "tel:")):
                continue
            if "' +" in u or '" +' in u or "${" in u:      # JS 模板拼接，跳过
                continue
            path = urllib.parse.unquote(u.split("?")[0].split("#")[0])
            if not path:
                continue
            target = (f.parent / path).resolve()
            if not target.exists():
                hard.append(f"坏链 {rel(f)} → {u}")


# ---------- 2. 单页元数据 ----------
CANON_RE = re.compile(r'<link[^>]+rel="canonical"[^>]+href="([^"]+)"', re.I)
OGURL_RE = re.compile(r'<meta[^>]+property="og:url"[^>]+content="([^"]+)"', re.I)
TITLE_RE = re.compile(r"<title>(.*?)</title>", re.S)
LDJSON_RE = re.compile(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', re.S)
DATE_RE = re.compile(r"<!--\s*(?:电脑星空版\s*·\s*)?(\d{4}-\d{2}-\d{2})")


def is_noindex(s: str) -> bool:
    head = s[:4000]
    return 'name="robots"' in head and "noindex" in head


NON_SITE = ("assets/tool/", "pages/vault.html")


def is_site_page(r: str) -> bool:
    if r.startswith("assets/"):
        return False
    if r == "index.html" or r.startswith("pages/"):
        return r not in NON_SITE
    return False


def check_page(f: Path) -> bool:
    """返回该页是否 noindex。"""
    s = read(f)
    r = rel(f)
    if not is_site_page(r):
        return False
    noidx = is_noindex(s)

    icons = len(re.findall(r'rel="icon"', s))
    if icons > 1:
        hard.append(f"icon 重复 {r}（{icons} 个）")

    m = TITLE_RE.search(s)
    if not m:
        hard.append(f"缺 <title> {r}")
    else:
        n = len(m.group(1).strip())
        if n < 20 or n > 65:
            soft.append(f"标题长度 {n} 字（建议 20–65）{r}")

    expect = SITE + ("" if r == "index.html" else r)
    can = CANON_RE.search(s)
    if noidx:
        m2 = re.search(r'http-equiv="refresh"[^>]*url=([^\"]+)', s)
        if m2:
            tgt = (f.parent / urllib.parse.unquote(m2.group(1).strip())).resolve()
            if not tgt.exists():
                hard.append(f"跳转壳目标不存在 {r} → {m2.group(1)}")
        c2 = CANON_RE.search(s)
        if c2:
            cp = urllib.parse.unquote(c2.group(1)[len(SITE):]) if c2.group(1).startswith(SITE) else ""
            if cp and not (ROOT / cp).exists():
                hard.append(f"跳转壳 canonical 指向不存在的文件 {r} → {cp}")
    elif not can:
        soft.append(f"无 canonical {r}")
    elif can.group(1).strip().rstrip("/") != expect.rstrip("/"):
        hard.append(f"canonical 与实际路径不符 {r}\n    写的是 {can.group(1)}\n    应为   {expect}")

    og = OGURL_RE.search(s)
    if og and og.group(1).strip().rstrip("/") != expect.rstrip("/"):
        hard.append(f"og:url 与实际路径不符 {r} → {og.group(1)}")

    blocks = LDJSON_RE.findall(s)
    for i, b in enumerate(blocks, 1):
        try:
            json.loads(b)
        except Exception as e:                            # noqa: BLE001
            hard.append(f"JSON-LD 第 {i} 块解析失败 {r}：{e}")
    if s.count('"FAQPage"') > 1:
        hard.append(f"FAQPage 出现 {s.count(chr(34) + 'FAQPage' + chr(34))} 次（只允许 1）{r}")

    if "raw.githubusercontent" in s or "/blob/" in s:
        hard.append(f"页面漏出源码仓库地址 {r}")

    return noidx


# ---------- 3. sitemap 一致性 ----------
LOC_RE = re.compile(r"<loc>([^<]+)</loc>")


def check_sitemap(noindex_rels: set[str], files: list[Path]) -> None:
    sm = ROOT / "sitemap.xml"
    if not sm.exists():
        hard.append("缺 sitemap.xml")
        return
    locs = [u.strip() for u in LOC_RE.findall(read(sm))]
    in_map: set[str] = set()
    for u in locs:
        if not u.startswith(SITE) and u.rstrip("/") + "/" != SITE:
            soft.append(f"sitemap 域名异常 {u}")
            continue
        p = u[len(SITE):] if u.startswith(SITE) else "index.html"
        p = urllib.parse.unquote(p.split("?")[0]) or "index.html"
        in_map.add(p)
        if not (ROOT / p).exists():
            hard.append(f"sitemap 里的文件不存在 {p}")
        if p in noindex_rels:
            hard.append(f"noindex 页被写进 sitemap {p}")

    for f in files:
        r = rel(f)
        if r.startswith(("pages/", "index.html")) and r not in in_map:
            if f.name.startswith("google") or f.name == "vault.html" or r in noindex_rels:
                continue
            hard.append(f"页面未进 sitemap {r}（跑一次 scripts/updatesitemap.py）")


# ---------- 4. llms.txt 路径 ----------
def check_llms(noindex_rels: set[str]) -> None:
    p = ROOT / "llms.txt"
    if not p.exists():
        soft.append("无 llms.txt")
        return
    s = read(p)
    seen: set[str] = set()
    for u in re.findall(r"https://aestheticmiuseshare\.github\.io/miuseshare-site-/[^\s)｜，、]*", s):
        path = urllib.parse.unquote(u[len(SITE):].rstrip("）。，、"))
        if not path or path in seen:
            continue
        seen.add(path)
        if not (ROOT / path).exists():
            hard.append(f"llms.txt 指向不存在的文件 {path}")
        elif path in noindex_rels:
            hard.append(f"llms.txt 指向 noindex 页（跳转壳）{path}")


def main() -> int:
    files = html_files()
    noidx: set[str] = set()
    for f in files:
        try:
            if check_page(f):
                noidx.add(rel(f))
        except Exception as e:                            # noqa: BLE001
            hard.append(f"检查 {rel(f)} 时出错：{e}")
    check_links(files)
    check_sitemap(noidx, files)
    check_llms(noidx)

    quiet = "--quiet" in sys.argv
    if not quiet:
        print(f"扫描 html {len(files)} 个，noindex {len(noidx)} 个")
    for e in hard:
        print("✘ " + e)
    for w in soft:
        print("△ " + w)
    if hard:
        print(f"\n硬伤 {len(hard)} 条，需修。提示 {len(soft)} 条。")
        return 1
    print(f"\n自检通过：0 条硬伤，{len(soft)} 条提示。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
