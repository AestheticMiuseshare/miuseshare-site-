/* VERSION 2026-12-12-H9 · 显完才停：完成帧确认 + 再数 30 帧定格 · 采样提到 512 长边（最亮像素取得更准） · 录完把 mvhd 时长写实 · 提示不报秒数 · 手机 720p · 去掉 start(1000) 分秒落盘（手机浏览器会因此录出空文件）· 等编码器真的开录才起表 · 成片自检 · 无署名无水印 · 祝福语左下角单行 · 中英双语文案
   认这个标记：文件第一行有 VERSION 2026-12-12-H9 就是最新版 */
/* assets/tool/develop.js — 显影视频生成：上传任意照片 → 按照片自身的横竖比例出片 → 显完才停表。
   渲染：WebGL 单 pass，逐帧只更新亮度阈值；白底/文字层只画一次。
   录制：MediaRecorder，支持 MP4 的浏览器直接出 MP4，否则退回 WebM。 */
(function(){
  /* 文案跟随页面语言：英文页 lang="en" 出英文，其余一律中文 */
  var IS_EN = (document.documentElement.lang || '').toLowerCase().indexOf('en') === 0;
  var TAG = 'H9';   /* 排障标记：出错提示会带这个字母，用来确认手机跑的是哪一版 */
  var TXT = IS_EN ? {
    noWebgl: 'This browser does not support WebGL, so the clip cannot be generated on this device.',
    shaderFail: 'The development filter failed to start. Try another browser.',
    shareTitle: 'Miuseshare developing short',
    after: 'Want another one? Tap “Change photo” above.',
    jokeA: 'Listen to one of my songs first, then make a second one.',
    jokeB: '…Just kidding.',
    notImage: 'Please choose an image file.',
    reading: 'Reading your photo…',
    loaded: function(w, h){ return 'Loaded. Here is a preview of the development (' + w + '×' + h + ').'; },
    unreadable: 'That image could not be read. Try another one.',
    recording: 'Recording. It stops by itself once the frame is fully developed. Keep this page in front.',
    changePhoto: 'Change photo',
    pickPhoto: 'Choose a photo',
    failed: 'Generation failed. Try another image or another browser.',
    whyNoMime: 'This browser cannot record video. Try Chrome.',
    whyStart: 'The browser refused to start recording. Try Chrome.',
    whyNoData: 'Recording produced no data. Try Chrome.'
  } : {
    noWebgl: '这个浏览器不支持 WebGL，暂时没法在这台设备上生成视频。',
    shaderFail: '显影滤镜初始化失败，换一个浏览器再试。',
    shareTitle: 'Miuseshare 显影短片',
    after: '想再做一张，点上面「换一张照片」。',
    jokeA: '先听我一首歌，再做第二张。',
    jokeB: '…这只是个玩笑。',
    notImage: '请选择一张图片。',
    reading: '正在读取照片…',
    loaded: function(w, h){ return '已载入，先给你看一遍显影效果（' + w + '×' + h + '）。'; },
    unreadable: '这张图读不出来，换一张试试。',
    recording: '正在录制，整张显完它会自己停；请让页面留在前台、不要切走。',
    changePhoto: '换一张照片',
    pickPhoto: '选择照片',
    failed: '生成失败，换一张图或换浏览器再试。',
    whyNoMime: '这个浏览器不能录视频，换 Chrome 再试。',
    whyStart: '浏览器不让开始录制，换 Chrome 再试。',
    whyNoData: '录制没有产出数据，换 Chrome 再试。'
  };

  var input = document.getElementById('devUpload');
  var canvas = document.getElementById('devCanvas');
  var btn = document.getElementById('devMake');
  var note = document.getElementById('devNote');
  var pickLabel = document.getElementById('devPick');
  var jokeMask = document.getElementById('jokeMask');
  var jokeA = document.getElementById('jokeA');
  var jokeB = document.getElementById('jokeB');
  if (!input || !canvas || !btn || !note) return;

  var FPS = 30;
  /* DEV：显影时长，每张照片读了自己的明暗参数后重算，落在 8–14 秒，显完就停 */
  var DEV = 10;
  /* 显完之后的定格：先把「整张显完」这一帧确认到位，再数 30 帧（约 1 秒）并且至少站住 1.5 秒，才停表。
     这两个数是帧数和时间，不是猜出来的——都从完成帧那一刻起算 */
  var HOLD_FRAMES = 30;
  var HOLD_MIN = 1.5;
  /* 屏幕窄的（手机）按 720p 出片：手机硬件编码器扛不住 1080×1920，会录到一半就断档 */
  var NARROW = (window.matchMedia && window.matchMedia('(max-width: 860px)').matches) || Math.min(window.innerWidth, window.innerHeight) < 600;
  var LONG_CAP = NARROW ? 1280 : 1920;
  var VBR = NARROW ? 2200000 : 3500000;
  var W = 1080, H = 1920;          /* 出片尺寸：按照片比例算，见 frameSize() */
  var ctx = canvas.getContext('2d');

  var glc = document.createElement('canvas');
  var gl = glc.getContext('webgl', { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl){
    note.textContent = TXT.noWebgl;
    return;
  }

  var vsrc = 'attribute vec2 a; varying vec2 v; void main(){ v=vec2((a.x+1.0)/2.0,(1.0-a.y)/2.0); gl_Position=vec4(a,0.0,1.0); }';
  var fsrc = [
    'precision mediump float;',
    'uniform sampler2D u; uniform float t; uniform float s; uniform float o;',
    'varying vec2 v;',
    'void main(){',
    '  vec4 c=texture2D(u,v);',
    '  float l=0.2126*c.r+0.7152*c.g+0.0722*c.b;',
    '  float a=1.0-smoothstep(t-s,t+s,l);',
    '  vec3 col=pow(c.rgb,vec3(0.74))*vec3(1.02,1.00,0.94)+vec3(o);',
    '  gl_FragColor=vec4(min(col,vec3(1.0)),a);',
    '}'
  ].join('\n');

  var vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vsrc); gl.compileShader(vs);
  var fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fsrc); gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)){
    note.textContent = TXT.shaderFail;
    return;
  }
  var prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  gl.useProgram(prog);

  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  var U = {
    u: gl.getUniformLocation(prog, 'u'),
    t: gl.getUniformLocation(prog, 't'),
    s: gl.getUniformLocation(prog, 's'),
    o: gl.getUniformLocation(prog, 'o')
  };
  gl.uniform1f(U.s, 0.05);

  var tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

  var made = 0;            /* 已经出过几条片子，用来决定第二张要不要开个小玩笑 */
  var jokeTimer = null;
  var jokedOnce = false;   /* 玩笑开过一次就放过，不再拦第二次点按 */
  var quant = null;
  var bg = null;
  var msgLayer = null;     /* 祝福语层：可选输入，显影收口时淡入 */
  var msgInput = document.getElementById('devMsg');

  function quantile(arr, q){
    var k = Math.floor(q * (arr.length - 1));
    if (k < 0) k = 0;
    if (k > arr.length - 1) k = arr.length - 1;
    return arr[k];
  }

  /* 横图给横版、竖图给竖版：短边 1080、长边不超过 LONG_CAP（手机 1280、桌面 1920）；极端比例按中心裁到 16:9 / 9:16 */
  function frameSize(sw, sh){
    var ar = sw / sh;
    if (ar > 1.7778) ar = 1.7778;
    if (ar < 0.5625) ar = 0.5625;
    var w, h;
    /* 短边跟着长边一起降，比例不变：长边超上限就整体缩小 */
    if (ar >= 1){ w = Math.min(LONG_CAP, Math.round(1080 * ar)); h = Math.round(w / ar); }
    else { h = Math.min(LONG_CAP, Math.round(1080 / ar)); w = Math.round(h * ar); }
    if (w > LONG_CAP){ w = LONG_CAP; h = Math.round(w / ar); }
    if (h > LONG_CAP){ h = LONG_CAP; w = Math.round(h * ar); }
    if (w % 2) w++;
    if (h % 2) h++;
    return { w: w, h: h };
  }

  function loadImage(dataUrl){
    return new Promise(function(res, rej){
      var img = new Image();
      img.onload = function(){ res(img); };
      img.onerror = rej;
      img.src = dataUrl;
    });
  }

  function buildBackground(){
    var s = W / 1080;
    bg = document.createElement('canvas');
    bg.width = W; bg.height = H;
    var c = bg.getContext('2d');
    /* 底部压一层黑到透明的渐隐，白字在任何照片上都读得清 */
    var g = c.createLinearGradient(0, H - Math.round(360 * s), 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.62)');
    c.fillStyle = g;
    c.fillRect(0, H - Math.round(360 * s), W, Math.round(360 * s));
    /* 片子里不加署名和网址：祝福语或签名就落在左下角这一处 */
  }

  function prepare(img){
    var sw = img.naturalWidth, sh = img.naturalHeight;
    var size = frameSize(sw, sh);
    W = size.w; H = size.h;
    canvas.width = W; canvas.height = H;
    glc.width = W; glc.height = H;

    /* 按出片比例中心裁切，贴进纹理 */
    var ar = W / H;
    var cw = sw, ch = Math.round(sw / ar);
    if (ch > sh){ ch = sh; cw = Math.round(sh * ar); }
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    c.getContext('2d').drawImage(img, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, W, H);

    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);

    /* 采样提到长边 512：180×135 会把只有一两个像素的镜面高光抹平，
       取到的最大亮度偏低，收口就略欠。这里按成片比例缩到 512 长边，再隔一个像素取一个，约 5 万个样本 */
    var sw2 = W >= H ? 512 : Math.round(512 * W / H);
    var sh2 = W >= H ? Math.round(512 * H / W) : 512;
    var small = document.createElement('canvas');
    small.width = sw2; small.height = sh2;
    var sx = small.getContext('2d');
    sx.drawImage(c, 0, 0, sw2, sh2);
    var d = sx.getImageData(0, 0, sw2, sh2).data;
    var arr = [];
    for (var i = 0; i < d.length; i += 8){
      arr.push((0.2126 * d[i] + 0.7152 * d[i+1] + 0.0722 * d[i+2]) / 255);
    }
    arr.sort(function(a, b){ return a - b; });
    quant = arr;

    /* 显影时长跟着照片走：明暗拉得开、暗部厚的照片慢一点，平淡的快一点，落在 8–14 秒。
       它只决定显影的节奏；什么时候停表，看的是完成帧有没有真的画到位 */
    var q10 = quantile(quant, 0.10), q90 = quantile(quant, 0.90);
    var spread = q90 - q10;
    if (spread < 0) spread = 0;
    if (spread > 1) spread = 1;
    var mid = 0, cnt = 0;
    for (var k = 0; k < quant.length; k += 8){ mid += quant[k]; cnt++; }
    mid = cnt ? mid / cnt : 0.5;
    DEV = 8.5 + 3.0 * spread + 2.5 * (1 - mid);
    if (DEV < 8) DEV = 8;
    if (DEV > 14) DEV = 14;
    DEV = Math.round(DEV * 10) / 10;

    buildBackground();
    buildMessage();
    makeRefThumb();
  }

  /* 祝福语或签名：固定在左下角、只排一行，字号从 48 起随长度自动收到 28 */
  function buildMessage(){
    msgLayer = null;
    if (!msgInput) return;
    var raw = (msgInput.value || '').replace(/\s+/g, ' ').replace(/^ | $/g, '');
    if (!raw) return;

    var s = W / 1080;
    var padX = Math.round(56 * s);
    var maxW = W - padX * 2;
    var size = Math.round(48 * s);
    var minSize = Math.round(28 * s);
    var c = document.createElement('canvas');
    var x = c.getContext('2d');
    for (; size >= minSize; size -= Math.round(2 * s)){
      x.font = '500 ' + size + 'px system-ui, sans-serif';
      if (x.measureText(raw).width <= maxW) break;
    }
    x.font = '500 ' + size + 'px system-ui, sans-serif';

    /* 一行放不下就一直收到最小号，还不够就截断加省略号 */
    var line = raw;
    if (x.measureText(line).width > maxW){
      while (line.length > 1 && x.measureText(line + '…').width > maxW) line = line.slice(0, -1);
      line = line + '…';
    }

    c.width = W;
    c.height = Math.round(size * 1.6);
    x = c.getContext('2d');
    x.font = '500 ' + size + 'px system-ui, sans-serif';
    x.textAlign = 'left';
    x.textBaseline = 'alphabetic';
    x.fillStyle = 'rgba(255,255,255,0.95)';
    x.shadowColor = 'rgba(0,0,0,0.55)';
    x.shadowBlur = Math.round(16 * s);
    x.shadowOffsetY = Math.round(2 * s);
    x.fillText(line, padX, Math.round(size * 1.15));
    msgLayer = c;
    msgLayer.bottom = H - Math.round(40 * s);
  }

  /* 完成态参照：把照片按 p=1 渲一次，缩成 64×48 记下亮度，作为「整张显完」的画面底稿。
     运行中拿当前画面对这个底稿，差得够小才算真的到位 */
  var refThumb = null;
  var thumbCv = document.createElement('canvas');
  thumbCv.width = 64; thumbCv.height = 48;
  var thumbCx = thumbCv.getContext('2d');

  function thumbLum(){
    thumbCx.drawImage(glc, 0, 0, 64, 48);
    var td = thumbCx.getImageData(0, 0, 64, 48).data;
    var out = [];
    for (var i = 0; i < td.length; i += 4){
      out.push(0.2126 * td[i] + 0.7152 * td[i+1] + 0.0722 * td[i+2]);
    }
    return out;
  }

  function makeRefThumb(){
    refThumb = null;
    renderGL(1);
    try { refThumb = thumbLum(); } catch(e){ refThumb = null; }
  }

  /* 当前画面离完成态还差多少：0 表示一模一样 */
  function devDone(){
    if (!refThumb) return true;
    var cur;
    try { cur = thumbLum(); } catch(e){ return true; }
    var sum = 0;
    for (var i = 0; i < cur.length; i++) sum += Math.abs(cur[i] - refThumb[i]);
    return (sum / cur.length) <= 4;
  }

  function thresholdFor(p){
    if (p <= 0.90) return quantile(quant, 0.97 * (p / 0.90));
    var a = quantile(quant, 0.97);
    /* 收口要越过最亮那一点，还要让 smoothstep 的 s=0.05 整个让过去，否则高光始终留一层灰 */
    var b = Math.min(1.2, quant[quant.length - 1] + 0.10);
    return a + (b - a) * ((p - 0.90) / 0.10);
  }

  /* 时间表分两段：0→DEV 是这张照片的显影（停留 5%、显影到 0.90、再收口），
     DEV 之后是定格——画面已经整张显完，站住一段时间，然后才停表 */
  function progress(el){
    var u = el / DEV;
    if (u >= 1) return 1;
    if (u < 0.05) return 0;
    if (u < 0.90) return 0.90 * (u - 0.05) / 0.85;
    return 0.90 + 0.10 * (u - 0.90) / 0.10;
  }

  function renderGL(p){
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(U.t, thresholdFor(p));
    gl.uniform1f(U.o, 0.30 * (1 - p) + 0.012);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function draw(p){
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    renderGL(p);
    ctx.drawImage(glc, 0, 0);
    ctx.drawImage(bg, 0, 0);
    if (msgLayer){
      var k = (p - 0.90) / 0.08;
      if (k > 0){
        ctx.globalAlpha = k > 1 ? 1 : k;
        ctx.drawImage(msgLayer, 0, msgLayer.bottom - msgLayer.height);
        ctx.globalAlpha = 1;
      }
    }
  }

  /* 第二张开始之前先逗一句：点「换一张照片」时弹框，两秒后自己拆台，收起后再请他点一下去选图 */
  function jokeThenPick(inputEl){
    if (!jokeMask){ inputEl.click(); return; }
    if (jokeTimer){ clearTimeout(jokeTimer); jokeTimer = null; }
    if (jokeA) jokeA.textContent = TXT.jokeA;
    if (jokeB) jokeB.textContent = '';
    jokeMask.hidden = false;
    jokeMask.setAttribute('data-show', '1');
    jokeTimer = setTimeout(function(){
      if (jokeB) jokeB.textContent = TXT.jokeB;
      jokeTimer = setTimeout(function(){
        jokeMask.setAttribute('data-show', '0');
        jokeMask.hidden = true;
        jokeTimer = null;
        jokedOnce = true;
        if (pickLabel) pickLabel.textContent = TXT.changePhoto;
      }, 1400);
    }, 2000);
  }

  /* 生成完把文件交给系统：手机上会弹出保存/分享面板，让访客自己挑存到哪（文件、相册、发给谁）。
     这个面板是浏览器唯一能给到「选位置」的入口；桌面或不支持时退回普通下载。 */
  function deliverFile(blob, name){
    var f = null;
    try { f = new File([blob], name, { type: blob.type }); } catch(e){ f = null; }
    var canShare = !!(f && navigator.canShare && navigator.canShare({ files: [f] }) && navigator.share);
    if (canShare){
      note.textContent = TXT.after;
      navigator.share({ files: [f], title: TXT.shareTitle }).then(function(){
        note.textContent = TXT.after;
      }, function(err){
        if (err && err.name === 'AbortError'){
          /* 访客自己按了取消，就什么都不存 */
          note.textContent = TXT.after;
        } else {
          /* 系统面板不让唤起（比如激活已过）：退回浏览器下载，别让片子白录 */
          downloadFile(blob, name);
        }
      });
      return;
    }
    downloadFile(blob, name);
  }

  function downloadFile(blob, name){
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 4000);
    note.textContent = TXT.after;
  }

  function playPreview(){
    var t0 = performance.now();
    function loop(now){
      var el = (now - t0) / 1000;
      draw(el >= DEV ? 1 : progress(el));
      if (el < DEV + 2) requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  /* 读 MP4 里 mvhd 的时长：手机编码器偶尔写出时长为 0 的空壳文件（相册显示 00:00、播到一半就停），
     录完先自检一遍，不合格就换下一个编码重录，免得把坏文件交出去。 */
  function mp4Seconds(buf){
    var u = new Uint8Array(buf);
    var i, n = u.length - 8;
    for (i = 0; i < n; i++){
      if (u[i+4] === 0x6d && u[i+5] === 0x76 && u[i+6] === 0x68 && u[i+7] === 0x64){   /* 'mvhd' */
        var p = i + 8;
        var ver = u[p];
        if (ver === 0){
          var ts0 = (u[p+12] << 24 | u[p+13] << 16 | u[p+14] << 8 | u[p+15]) >>> 0;
          var d0 = (u[p+16] << 24 | u[p+17] << 16 | u[p+18] << 8 | u[p+19]) >>> 0;
          return ts0 ? d0 / ts0 : 0;
        }
        var ts1 = (u[p+20] << 24 | u[p+21] << 16 | u[p+22] << 8 | u[p+23]) >>> 0;
        var hi = (u[p+24] << 24 | u[p+25] << 16 | u[p+26] << 8 | u[p+27]) >>> 0;
        var lo = (u[p+28] << 24 | u[p+29] << 16 | u[p+30] << 8 | u[p+31]) >>> 0;
        return ts1 ? (hi * 4294967296 + lo) / ts1 : 0;
      }
    }
    return 0;
  }

  function be32(u, i){
    return ((u[i] << 24) | (u[i+1] << 16) | (u[i+2] << 8) | u[i+3]) >>> 0;
  }
  function put32(u, i, v){
    u[i] = (v >>> 24) & 255; u[i+1] = (v >>> 16) & 255; u[i+2] = (v >>> 8) & 255; u[i+3] = v & 255;
  }

  /* 手机编码器写的分片 MP4 里，mvhd 的 duration 常常是 0（相册就显示 00:00、也拖不到结尾）。
     录完整段都在手里，直接把真实秒数写回 mvhd 和 mehd，文件头和内容是一致的，只是补全时长字段。 */
  function fixDuration(blob, sec){
    if (!blob || !blob.size) return Promise.resolve(blob);
    if (blob.type.indexOf('mp4') < 0) return Promise.resolve(blob);
    if (!blob.arrayBuffer || !sec || sec <= 0) return Promise.resolve(blob);
    return blob.arrayBuffer().then(function(buf){
      var u = new Uint8Array(buf);
      var ts = 0, i, n = u.length - 8, done = false;
      for (i = 0; i < n; i++){
        if (u[i+4] === 0x6d && u[i+5] === 0x76 && u[i+6] === 0x68 && u[i+7] === 0x64){   /* mvhd */
          var p = i + 8;
          if (u[p] === 0){
            ts = be32(u, p + 12);
            if (ts){ put32(u, p + 16, Math.round(sec * ts)); done = true; }
          } else {
            ts = be32(u, p + 20);
            if (ts){
              var ticks = Math.round(sec * ts);
              put32(u, p + 24, Math.floor(ticks / 4294967296));
              put32(u, p + 28, ticks % 4294967296);
              done = true;
            }
          }
          break;
        }
      }
      if (ts){
        for (i = 0; i < n; i++){
          if (u[i+4] === 0x6d && u[i+5] === 0x65 && u[i+6] === 0x68 && u[i+7] === 0x64){   /* mehd */
            var q = i + 8;
            if (u[q] === 0) put32(u, q + 4, Math.round(sec * ts));
            else {
              var t2 = Math.round(sec * ts);
              put32(u, q + 4, Math.floor(t2 / 4294967296));
              put32(u, q + 8, t2 % 4294967296);
            }
            done = true;
            break;
          }
        }
      }
      if (!done) return blob;
      try { return new Blob([u], { type: blob.type }); } catch(e){ return blob; }
    });
  }

  /* 一律返回 Promise：早先这里对 webm 直接返回数字，后面接 .then 就炸，手机端因此整条失败 */
  function blobSeconds(blob){
    if (!blob || !blob.size) return Promise.resolve(0);
    if (blob.type.indexOf('mp4') < 0) return Promise.resolve(DEV);   /* webm 不查，直接收 */
    if (!blob.arrayBuffer) return Promise.resolve(DEV);
    return blob.arrayBuffer().then(function(b){
      try { return mp4Seconds(b); } catch(e){ return 0; }
    });
  }

  function tracksStop(stream){
    try {
      var tracks = stream.getVideoTracks ? stream.getVideoTracks() : [];
      for (var k = 0; k < tracks.length; k++){ try { tracks[k].stop(); } catch(e){} }
    } catch(e){}
  }

  /* 录一条片子：走完 DEV 之后先认「完成帧」，再数 30 帧并且站住 1.5 秒，然后才掐停；
     编码器中途出问题也照样把已录的段落交出来 */
  /* lead：开录后先空等多少毫秒再走显影。手机硬件编码器刚开始会丢一段画面，
     把这段等待垫在显影前面，动画就整段都能进文件 */
  function recordOnce(types, lead){
    if (!lead) lead = 0;
    return new Promise(function(res){
      var mime = '';
      for (var i = 0; i < types.length; i++){
        if (window.MediaRecorder && MediaRecorder.isTypeSupported(types[i])){ mime = types[i]; break; }
      }
      if (!mime){ res({ blob: null, mime: '', real: 0, why: 'nomime' }); return; }
      var stream;
      try { stream = canvas.captureStream(FPS); }
      catch(e){ res({ blob: null, mime: mime, real: 0, why: 'stream', msg: e && e.message }); return; }
      var rec;
      try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: VBR }); }
      catch(e){ try { tracksStop(stream); } catch(e2){} res({ blob: null, mime: mime, real: 0, why: 'ctor', msg: e && e.message }); return; }
      var chunks = [];
      rec.ondataavailable = function(e){ if (e.data && e.data.size){ chunks.push(e.data); got += e.data.size; } };
      rec.onerror = function(){ if (!rec._ended){ try { rec.stop(); } catch(e){} } };
      rec.onstop = function(){
        var real = rec._t0 ? Math.round((performance.now() - rec._t0) / 100) / 10 : 0;
        var blob = new Blob(chunks, { type: mime || 'video/webm' });
        try { console.log('[develop] ' + mime + ' recorded ' + real + 's, chunks ' + chunks.length + ', bytes ' + blob.size); } catch(e){}
        tracksStop(stream);
        res({ blob: blob, mime: mime, real: real, why: chunks.length ? '' : 'nodata' });
      };
      var ended = false, begun = false, beat = null, tail = null, guard = null, t0 = 0;
      var got = 0;
      var okSeen = false;      /* 完成帧是否已经真的画到位 */
      var holdFrames = 0;      /* 到位之后又画了多少帧 */
      var holdT0 = 0;          /* 到位那一刻的时刻 */
      function paint(){
        var el = t0 ? (performance.now() - t0) / 1000 : 0;
        var p = el >= DEV ? 1 : progress(el);
        draw(p);
        if (p >= 1){
          if (!okSeen && devDone()) okSeen = true;
          if (okSeen){
            holdFrames++;
            if (!holdT0) holdT0 = performance.now();
          }
        }
      }
      /* 收尾只看真实时钟：手机把逐帧刷新降频时，片子也不会被截短 */
      function finish(){
        if (ended) return;
        ended = true;
        rec._ended = true;
        if (beat){ clearInterval(beat); beat = null; }
        if (tail){ clearTimeout(tail); tail = null; }
        if (guard){ clearTimeout(guard); guard = null; }
        draw(1);
        /* 完成帧确认之后的那 30 帧已经画完；这里再多留 300ms，让它真的被编码器吃进去 */
        setTimeout(function(){ try { rec.stop(); } catch(e){} }, 300);
      }
      /* 编码器在手机上要一两秒才真的开始出画格；原先一按就起表，那段显影没被录进去，
         文件自然比 10 秒短、后面也没显完。这里等 onstart（或 1 秒兜底）再开始走表。 */
      function begin(){
        if (begun || ended) return;
        begun = true;
        if (guard){ clearTimeout(guard); guard = null; }
        rec._t0 = performance.now();
        t0 = rec._t0 + lead;      /* 显影从 lead 之后才起步，前面这段画格只有第一帧原样画面 */
        draw(0);
        function loop(){
          paint();
          if (!ended) requestAnimationFrame(loop);
        }
        requestAnimationFrame(loop);
        /* 心跳补帧：即使 rAF 被压到几帧一秒，也按 250ms 重画，保证每一秒都有画格进文件 */
        beat = setInterval(function(){
          if (ended) return;
          paint();
          /* 停表条件：完成帧已确认 + 又画满 30 帧（或站住 2.5 秒兜底）+ 至少 1.5 秒 */
          if (okSeen && holdT0){
            var holdMs = performance.now() - holdT0;
            if (holdMs >= HOLD_MIN * 1000 && (holdFrames >= HOLD_FRAMES || holdMs >= 2500)) finish();
          }
        }, 250);
        tail = setTimeout(finish, lead + (DEV + 4) * 1000 + 800);
      }
      rec.onstart = begin;
      /* 不用 start(1000)：安卓的 MP4 封装在分秒落盘时常常吐空数据（相册 00:00、或者干脆生成失败），
         老老实实一次录完，停的时候一次性交出整段。 */
      var started = false;
      try { rec.start(); started = true; } catch(e){ started = false; }
      if (!started){
        try { rec.start(500); started = true; } catch(e2){ started = false; }
      }
      if (!started){ try { tracksStop(stream); } catch(e3){} res({ blob: null, mime: mime, real: 0, why: 'start' }); return; }
      guard = setTimeout(begin, 1000);
    });
  }

  /* 先试 MP4；成片时长为 0 或只有半截，就退回 WebM（安卓上 WebM 编码稳得多）。
     同一种编码下最多录三遍：手机编码器开录时会丢掉开头一段，丢多少就看成品比预期短多少，
     把这个差值垫到 lead 里再录一遍，显影就能整段进文件。 */
  function record(){
    var codecs = [
      ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1.4D401F', 'video/mp4'],
      ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    ];
    var ci = 0, best = null, msg = '', why = '', trail = [];
    var NEED = DEV + 1.2;

    function pick(r){
      if (!best || (r.sec || 0) > (best.sec || 0)) best = r;
    }
    function tryCodec(){
      if (ci >= codecs.length){
        var out = best || { blob: null, mime: '', real: 0, why: why || 'nodata', msg: msg };
        out.trail = trail.join('+');
        return Promise.resolve(out);
      }
      var list = codecs[ci++];
      var tag = list[0].indexOf('mp4') >= 0 ? 'mp4' : 'webm';
      var lead = 0, attempt = 0;

      function attemptOnce(){
        attempt++;
        return recordOnce(list, lead).then(function(r){
          if (r.msg) msg = r.msg;
          if (!r.blob || !r.blob.size){
            why = r.why || 'nodata';
            trail.push(tag + ':e' + (r.why || 'nodata'));
            return tryCodec();
          }
          return fixDuration(r.blob, r.real || 0).then(function(fixed){
            r.blob = fixed;
            return blobSeconds(r.blob);
          }).then(function(sec){
            r.sec = sec;
            trail.push(tag + ':' + (Math.round(sec * 10) / 10) + 's@' + (Math.round(lead / 100) / 10));
            if (sec >= NEED) return r;
            pick(r);
            if (attempt <= 2){
              /* 差多少就往后垫多少，再多留 300ms 余量 */
              lead = lead + Math.max(500, Math.round((DEV + 2.2 - sec) * 1000) + 300);
              return attemptOnce();
            }
            return tryCodec();
          });
        });
      }
      return attemptOnce();
    }

    return tryCodec().catch(function(e){
      return { blob: null, mime: '', real: 0, why: 'code', msg: (e && e.message) || String(e), trail: trail.join('+') };
    });
  }

  /* 第二张的入口：点「换一张照片」先弹玩笑框，逗完再请他点一下去选图 */
  if (pickLabel){
    pickLabel.addEventListener('click', function(e){
      if (made < 1 || jokedOnce) return;
      e.preventDefault();
      jokeThenPick(input);
    });
  }

  if (msgInput){
    msgInput.addEventListener('input', function(){
      if (!quant) return;
      buildMessage();
      draw(1);
    });
  }

  input.addEventListener('change', function(){
    var f = input.files && input.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type)){ note.textContent = TXT.notImage; return; }
    /* 换了一张照片：重新走一遍显影 */
    if (pickLabel) pickLabel.textContent = TXT.pickPhoto;
    note.textContent = TXT.reading;
    var fr = new FileReader();
    fr.onload = function(){
      loadImage(fr.result).then(function(img){
        prepare(img);
        canvas.style.display = 'block';
        btn.style.display = 'block';
        btn.disabled = false;
        note.textContent = TXT.loaded(W, H);   /* 不报秒数：刚已经当着人显过一遍了 */
        playPreview();
      }, function(){
        note.textContent = TXT.unreadable;
      });
    };
    fr.readAsDataURL(f);
  });

  btn.addEventListener('click', function(){
    if (btn.disabled) return;
    btn.disabled = true;
    note.textContent = TXT.recording;
    record().then(function(r){
      if (!r.blob || !r.blob.size){
        btn.disabled = false;
        var why = r.why === 'nomime' ? TXT.whyNoMime : (r.why === 'start' ? TXT.whyStart : TXT.whyNoData);
        note.textContent = why + ' [' + TAG + '·' + (r.trail || r.why || '?') + (r.msg ? '·' + r.msg : '') + ']';
        return;
      }
      var ext = r.mime.indexOf('mp4') >= 0 ? 'mp4' : 'webm';
      var d = new Date();
      var pad = function(n){ return n < 10 ? '0' + n : '' + n; };
      var stamp = '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
      made++;
      btn.disabled = false;
      btn.style.display = 'none';
      if (pickLabel) pickLabel.textContent = TXT.changePhoto;
      deliverFile(r.blob, 'miuseshare-develop-' + stamp + '.' + ext);
    }, function(err){
      btn.disabled = false;
      note.textContent = TXT.failed + ' [' + TAG + '·reject' + (err && err.message ? '·' + err.message : '') + ']';
    });
  });
})();
