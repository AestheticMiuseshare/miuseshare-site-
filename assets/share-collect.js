/* 分享 + 点赞（点赞数记录在 Cloudflare Worker + KV，页面不显示）
 * 用法：在页面 </body> 前加一行
 *   根目录页：<script src="assets/share-collect.js" defer></script>
 *   pages/：  <script src="../assets/share-collect.js" defer></script>
 *   pages/doc/：<script src="../../assets/share-collect.js" defer></script>
 * 电脑端（宽 > 900px）不加载。
 */
(function () {
  'use strict';
  if (window.__msShareCollect) { return; }
  window.__msShareCollect = true;

  var API = 'https://miuseshare.miuseshare.workers.dev';
  var LIKED_KEY = 'miuseshare:like:' + location.pathname;

  var ICON_SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
  var ICON_HEART = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.6-7-9.4A3.9 3.9 0 0 1 12 7.6 3.9 3.9 0 0 1 19 10.6C19 15.4 12 20 12 20z"/></svg>';
  var ICON_HEART_ON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.6-7-9.4A3.9 3.9 0 0 1 12 7.6 3.9 3.9 0 0 1 19 10.6C19 15.4 12 20 12 20z"/></svg>';

  /* 同一条页面在 GitHub Pages 与 workers.dev 上算出同一个计数键
     /miuseshare-site-/ 、/miuseshare-site-/index.html 、/ 都归到 index */
  function likeKey() {
    var p = location.pathname.replace(/^\/miuseshare-site-/, '');
    p = p.replace(/index\.html$/, '');
    p = p.replace(/^\/+/, '').replace(/\/+$/, '');
    return p || 'index';
  }

  function readLiked() {
    try { return localStorage.getItem(LIKED_KEY) === '1'; } catch (e) { return false; }
  }
  function writeLiked() {
    try { localStorage.setItem(LIKED_KEY, '1'); } catch (e) {}
  }

  var css = ''
    + '.ms-actions{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(18px + env(safe-area-inset-bottom,0px));z-index:57;display:flex;flex-direction:row;gap:24px;align-items:center}'
    + '.ms-act{position:relative;width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.94);'
    + 'border:1px solid #e5e7eb;box-shadow:0 4px 14px rgba(0,0,0,.08);display:flex;align-items:center;'
    + 'justify-content:center;color:#4a4a4a;cursor:pointer;padding:0;'
    + '-webkit-tap-highlight-color:transparent;transition:transform .16s ease,color .16s ease,border-color .16s ease,opacity .2s ease}'
    + '.ms-act:active{transform:scale(.92)}'
    + '.ms-act:focus-visible{outline:2px solid #9ca3af;outline-offset:2px}'
    + '.ms-act.is-on{color:#d9484b;border-color:#f0c9ca;background:#fff8f8}'
    + '.ms-act svg{width:22px;height:22px;display:block}'
    + '.ms-toast{position:fixed;left:50%;width:max-content;box-sizing:border-box;bottom:calc(84px + env(safe-area-inset-bottom,0px));transform:translateX(-50%) translateY(8px);'
    + 'background:rgba(28,28,30,.9);color:#fff;font-size:.82rem;line-height:1.4;padding:.5rem .9rem;'
    + 'border-radius:10px;opacity:0;pointer-events:none;transition:opacity .2s ease,transform .2s ease;'
    + 'z-index:70;max-width:88vw;text-align:center;white-space:pre-line}'
    + '.ms-toast.show{opacity:1;transform:translateX(-50%) translateY(0)}'
    + '.ms-actions.is-inline{position:static;left:auto;transform:none;justify-content:center;gap:24px;margin:62px 0 28px}'
    + '@media (min-width:901px){.ms-actions{display:none}}';

  var toastEl = null;
  var toastTimer = 0;
  function toast(cn, en) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'ms-toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = en ? (cn + '\n' + en) : cn;
    toastEl.classList.add('show');
    // 提示条固定浮在按钮正上方，避免遮住按钮（短页按钮跟随内容时尤其明显）
    var wrap = document.querySelector('.ms-actions');
    if (wrap) {
      var r = wrap.getBoundingClientRect();
      toastEl.style.top = 'auto';
      toastEl.style.bottom = Math.max(8, window.innerHeight - r.top + 10) + 'px';
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1900);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast('链接已复制', 'Link copied');
      }).catch(function () {
        legacyCopy(text);
      });
      return;
    }
    legacyCopy(text);
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      toast(ok ? '链接已复制' : '请长按地址栏复制', ok ? 'Link copied' : 'Long-press the address bar to copy');
    } catch (e) {
      toast('请长按地址栏复制', 'Long-press the address bar to copy');
    }
  }

  function sharePage() {
    var url = location.href.split('#')[0];
    var data = { title: document.title, url: url };
    if (navigator.share) {
      navigator.share(data).catch(function () { /* 用户取消，不打扰 */ });
      return;
    }
    copyText(url);
  }

  /* ---------- 点赞计数（数字只在云端 KV 里，不在页面上显示） ---------- */

  var btnFav = null;
  var busy = false;

  function hitLike() {
    fetch(API + '/like/hit?k=' + encodeURIComponent(likeKey()), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function () {
        busy = false;
        writeLiked();
        paint();
        toast('谢谢鼓励', 'Thank you for your encouragement');
      })
      .catch(function () {
        busy = false;
        toast('网络不稳，稍后再试', 'Network hiccup, try again later');
      });
  }

  function paint() {
    var on = readLiked();
    btnFav.innerHTML = on ? ICON_HEART_ON : ICON_HEART;
    btnFav.classList.toggle('is-on', on);
    btnFav.setAttribute('aria-pressed', on ? 'true' : 'false');
    btnFav.setAttribute('aria-label', on ? '已点赞 / Liked' : '点赞本页 / Like this page');
    btnFav.setAttribute('title', on ? '已点赞 / Liked' : '点赞 / Like');
  }

  function build() {
    var wrap = document.createElement('div');
    wrap.className = 'ms-actions';

    var btnShare = document.createElement('button');
    btnShare.type = 'button';
    btnShare.className = 'ms-act';
    btnShare.setAttribute('aria-label', '分享本页 / Share this page');
    btnShare.setAttribute('title', '分享 / Share');
    btnShare.innerHTML = ICON_SHARE;
    btnShare.addEventListener('click', sharePage);

    btnFav = document.createElement('button');
    btnFav.type = 'button';
    btnFav.className = 'ms-act';

    btnFav.addEventListener('click', function () {
      if (busy) { return; }
      if (readLiked()) { toast('已经点过啦', 'Already liked'); return; }
      busy = true;
      hitLike();
    });

    paint();
    wrap.appendChild(btnShare);
    wrap.appendChild(btnFav);
    document.body.appendChild(wrap);
  }

  var origPB = null;
  function decide() {
    var wrap = document.querySelector('.ms-actions');
    if (!wrap) { return; }
    if (origPB === null) {
      origPB = parseFloat(window.getComputedStyle(document.body).paddingBottom) || 0;
    }
    // 动态渲染的页面（如曲目目录）此时内容才齐，按真实高度重新判断
    var canScroll = (document.documentElement.scrollHeight - window.innerHeight) > 24;
    wrap.classList.toggle('is-inline', !canScroll);
    if (canScroll) {
      document.body.style.paddingBottom = (origPB + 64) + 'px';
    } else {
      document.body.style.paddingBottom = origPB ? origPB + 'px' : '';
    }
  }

  function start() {
    if (!document.body) { return; }
    if (window.innerWidth > 900) { return; }
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    build();
    decide();
    setTimeout(decide, 250);
    setTimeout(decide, 900);
    setTimeout(decide, 1800);
    window.addEventListener('load', function () { setTimeout(decide, 150); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
