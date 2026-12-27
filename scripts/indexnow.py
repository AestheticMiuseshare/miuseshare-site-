#!/usr/bin/env python3
# IndexNow 推送：把站点地图里的地址推给 api.indexnow.org（必应 / Yandex 系）
# 用法：
#   python3 scripts/indexnow.py --all               推送 sitemap 里全部地址
#   python3 scripts/indexnow.py --changed           只推本次改动涉及的页面（默认）
#   python3 scripts/indexnow.py --changed --base <sha>
#   python3 scripts/indexnow.py --urls pages/shop.html
#   python3 scripts/indexnow.py --dry-run ...       只打印不发送
# 环境变量：INDEXNOW_KEY / INDEXNOW_SITE / INDEXNOW_ENDPOINT / INDEXNOW_BASE
# 说明：--changed 优先用 --base 或 INDEXNOW_BASE（GitHub 传 push 事件的 before），
#       取不到时退回 HEAD~1..HEAD；再取不到就安全跳过，不会误推全站。

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

KEY = os.environ.get("INDEXNOW_KEY", "b580931b4dce5783fbf9bf25cee0a1a4")
SITE = os.environ.get("INDEXNOW_SITE", "https://aestheticmiuseshare.github.io/miuseshare-site-/")
ENDPOINT = os.environ.get("INDEXNOW_ENDPOINT", "https://api.indexnow.org/indexnow")
BASE_REF = os.environ.get("INDEXNOW_BASE", "").strip()
ROOT = Path(__file__).resolve().parent.parent
SITEMAP = ROOT / "sitemap.xml"


def sitemap_urls():
    """从 sitemap.xml 读出全部地址，按出现顺序去重。"""
    if not SITEMAP.exists():
        sys.exit(f"找不到 {SITEMAP}，先跑 scripts/updatesitemap.py")
    text = SITEMAP.read_text(encoding="utf-8")
    urls = []
    for u in re.findall(r"<loc>(.*?)</loc>", text):
        u = u.strip()
        if u and u not in urls:
            urls.append(u)
    return urls


def url_to_repo_path(url):
    """站点地址 -> 仓库内相对路径；首页返回 index.html。"""
    if not url.startswith(SITE):
        return None
    rest = url[len(SITE):]
    return "index.html" if rest == "" else rest


def git_diff_names(ref):
    out = subprocess.run(
        ["git", "diff", "--name-only", ref],
        cwd=str(ROOT), capture_output=True, text=True,
    )
    if out.returncode != 0:
        return None
    return [p.strip() for p in out.stdout.splitlines() if p.strip()]


def changed_paths():
    """本次改动涉及的仓库内路径。逐级退让，全取不到就返回空列表。"""
    refs = []
    if BASE_REF and BASE_REF != "0" * len(BASE_REF):
        refs.append(f"{BASE_REF}..HEAD")
    refs += ["HEAD~1..HEAD", "HEAD"]
    for ref in refs:
        names = git_diff_names(ref)
        if names:
            return names
        if names == []:
            # 能跑但没有差异：说明确实没改，直接返回空
            return []
    return []


def pick_urls(mode, explicit):
    all_urls = sitemap_urls()
    if mode == "all":
        return all_urls
    if mode == "urls":
        return [u if u.startswith("http") else SITE + u.lstrip("/") for u in explicit]
    changed = changed_paths()
    if not changed:
        print("取不到本次改动（没有 git 记录或本次没有文件变化），跳过推送。")
        return []
    keep = [u for u in all_urls if url_to_repo_path(u) in changed]
    if keep:
        print(f"改动命中 {len(keep)} 个页面，忽略其余 {len(changed) - len(keep)} 个非页面文件。")
    else:
        print("改动的文件都不在 sitemap 覆盖范围内，跳过推送。")
    return keep


def post(urls, tries=3):
    payload = {
        "host": SITE.rstrip("/").split("//", 1)[1].split("/", 1)[0],
        "key": KEY,
        "keyLocation": SITE + KEY + ".txt",
        "urlList": urls,
    }
    body = json.dumps(payload).encode("utf-8")
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(
                ENDPOINT, data=body,
                headers={
                    "Content-Type": "application/json; charset=utf-8",
                    "User-Agent": "Miuseshare-IndexNow/1.0",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.status, r.read().decode("utf-8", "replace")
        except Exception as e:
            last = e
            if i < tries - 1:
                time.sleep(2 * (i + 1))
    raise last


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true", help="推送 sitemap 全部地址")
    ap.add_argument("--changed", action="store_true", help="只推本次改动涉及的页面（默认）")
    ap.add_argument("--urls", nargs="*", default=[], help="指定要推送的地址")
    ap.add_argument("--base", default="", help="比对用的起始提交，如 push 事件的 before")
    ap.add_argument("--dry-run", action="store_true", help="只打印不发送")
    a = ap.parse_args()

    global BASE_REF
    if a.base:
        BASE_REF = a.base

    mode = "all" if a.all else ("urls" if a.urls else "changed")
    urls = pick_urls(mode, a.urls)
    if not urls:
        return 0
    print(f"待推送 {len(urls)} 条：")
    for u in urls:
        print(f"  {u}")
    if a.dry_run:
        print("dry-run，未发送。")
        return 0
    try:
        status, text = post(urls)
    except Exception as e:
        print(f"推送失败：{e!r}")
        return 1
    print(f"接口返回 HTTP {status}（200 / 202 表示已受理，403 多为 key 文件不对，422 多为 host 或地址不属于该站）")
    if text.strip():
        print(text.strip()[:300])
    return 0 if status in (200, 202) else 1


if __name__ == "__main__":
    sys.exit(main())
