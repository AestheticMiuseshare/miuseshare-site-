/* VERSION 2026-12-13-H18 · 常规 MP4 + moov 挪到文件头（ftyp → moov → mdat）· 定格 90 帧 / 3.5 秒· 未显影处是相纸底色 · 完成判据拿原图 160×120 亮度表逐像素比（亮部到顶、暗部到底、最大差）· 录一遍就交 · 显影完按钮变「保存这条短片」· 手机 720p · 无署名无水印 · 祝福语左下角单行 · 中英双语文案 · WebM 分支补写 Duration（OPPO 自带浏览器相册 0:00）
   认这个标记：文件第一行有 VERSION 2026-12-13-H18 就是最新版 */
/* assets/tool/develop.js — 显影视频生成：上传任意照片 → 按照片自身的横竖比例出片 → 显完才停。
   渲染：WebGL 单 pass，逐帧只更新亮度阈值；白底/文字层只画一次。
   录制：MediaRecorder，支持 MP4 的浏览器直接出 MP4，否则退回 WebM。 */
(function(){
  /* 文案跟随页面语言：英文页 lang="en" 出英文，其余一律中文 */
  var IS_EN = (document.documentElement.lang || '').toLowerCase().indexOf('en') === 0;
  var TAG = 'H18';   /* 排障标记：出错提示会带这个字母，用来确认手机跑的是哪一版 */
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
    ready: 'Done. Tap “Save this clip” above to put it in your files or album.',
    make: 'Generate',
    save: 'Save this clip',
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
    ready: '已生成，点上面「保存这条短片」，把片子存到文件或相册。',
    make: '确定生成',
    save: '保存这条短片',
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
  /* DEV：显影时长，每张照片读了自己的明暗参数后重算，落在 8–14 秒。
     它只管显影的节奏，不参与判断「有没有显完」——那个看的是画面和原图对不对得上 */
  var DEV = 10;
  /* 显完之后的定格：完成判据通过之后，再数 90 帧（约 3 秒）并且至少站住 3.5 秒，才停表。
     片上总长 = 垫片 1.5 秒 + 显影 + 这 3.5 秒，末尾不会显得被掐掉 */
  var HOLD_FRAMES = 90;
  var HOLD_MIN = 3.5;
  /* 开录后先空等一段再走显影：手机硬件编码器起头会丢一小段画格，把等待垫在显影前面，
     丢的就只是开头那段空画面，显影本体不会缺 */
  var LEAD = 1500;
  /* 屏幕窄的（手机）按 720p 出片：手机硬件编码器扛不住 1080×1920，会录到一半就断档 */
  var NARROW = (window.matchMedia && window.matchMedia('(max-width: 860px)').matches) || Math.min(window.innerWidth, window.innerHeight) < 600;
  var LONG_CAP = NARROW ? 1280 : 1920;
  var VBR = NARROW ? 2200000 : 3500000;
  /* 相纸底色：显影前是这张米色纸，不是黑场。亮度约 199，比照片最亮处低四十来级，高光浮出来才看得见 */
  var PAPER = '#cfc7b6';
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
    '  float a=1.0-smoothstep(t-s,t+s,l);',   /* a=1 还没显影、a=0 已显影：靠 alpha 叠在相纸底上 */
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
  var pending = null;      /* 录好待保存的片子：等手指点一下再交给系统 */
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

    /* 采样按长边 512：缩得太小会把只有一两个像素的镜面高光抹平，取到的最大亮度偏低、收口就略欠 */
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

    /* 显影时长跟着照片走：明暗拉得开、暗部厚的照片慢一点，平淡的快一点，落在 8–14 秒 */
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
    buildRef(c);          /* 基准就从这张原图（已按出片比例裁好）建，不另外采样 */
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

  /* ===== 完成判据：拿原图做基准 =====
     把原图（裁好那张）缩成 160×120，逐像素算出「过完片内同一套色调之后该有的亮度」，整张表留着。
     运行中把当前画面也缩成 160×120 取亮度，跟这张表一格一格比。
     四条同时过才算显完：
       ① 整张平均差 ≤ 3
       ② 全图逐像素最大差 ≤ 14（平均值会掩盖局部没显的块，这条挡住）
       ③ 亮部：原图最亮那 1% 必须到顶（差 ≤ 8 级，最多容 2 格重采样噪声，等于 100%）
       ④ 暗部：原图最暗那 1% 必须沉到底（差 ≤ 4 级），整张不能还带灰雾 */
  var REF_W = 160, REF_H = 120;
  var refLum = null;       /* 原图那条亮度表，0–255，一个格子一个数 */
  var refBright = null;    /* 原图最亮 1% 的格子序号 */
  var refDark = null;      /* 原图最暗 1% 的格子序号 */
  var cmpCv = document.createElement('canvas');
  cmpCv.width = REF_W; cmpCv.height = REF_H;
  var cmpCx = cmpCv.getContext('2d');
  var curBuf = new Uint8Array(REF_W * REF_H);

  function buildRef(src){
    refLum = null; refBright = null; refDark = null;
    var n = REF_W * REF_H;
    var c = document.createElement('canvas');
    c.width = REF_W; c.height = REF_H;
    var x = c.getContext('2d');
    x.drawImage(src, 0, 0, REF_W, REF_H);
    var d;
    try { d = x.getImageData(0, 0, REF_W, REF_H).data; } catch(e){ return; }   /* 读不到就不设判据，宁可长一点也不误判 */

    var arr = new Uint8Array(n);
    for (var i = 0, k = 0; k < n; i += 4, k++){
      /* 跟片内着色器同一套变换：gamma 0.74、抬底 0.012、通道系数 1.02 / 1.00 / 0.94 */
      var r = d[i] / 255, g = d[i+1] / 255, b = d[i+2] / 255;
      var R = Math.pow(r, 0.74) * 1.02 + 0.012;
      var G = Math.pow(g, 0.74) * 1.00 + 0.012;
      var B = Math.pow(b, 0.74) * 0.94 + 0.012;
      if (R > 1) R = 1; if (G > 1) G = 1; if (B > 1) B = 1;
      arr[k] = Math.round((0.2126 * R + 0.7152 * G + 0.0722 * B) * 255);
    }
    refLum = arr;

    /* 两头各取 1%：最亮管收口，最暗管黑位 */
    var tmp = [];
    for (var t = 0; t < n; t++) tmp.push(arr[t]);
    tmp.sort(function(a, b){ return a - b; });
    var lo = tmp[Math.floor(n * 0.01)];
    var hi = tmp[Math.floor(n * 0.99)];
    var bright = [], dark = [];
    for (var j = 0; j < n; j++){
      if (arr[j] >= hi) bright.push(j);
      if (arr[j] <= lo) dark.push(j);
    }
    refBright = bright;
    refDark = dark;
  }

  /* 当前画面取亮度：比对这一层仍铺黑底——已显影的地方是照片本色，没显影的地方落到黑，
     两者跟原图基准的差就拉得最开。片子看到的是相纸底，这里只是量尺 */
  function curLum(){
    cmpCx.clearRect(0, 0, REF_W, REF_H);
    cmpCx.fillStyle = '#000';
    cmpCx.fillRect(0, 0, REF_W, REF_H);
    cmpCx.drawImage(glc, 0, 0, REF_W, REF_H);
    var d = cmpCx.getImageData(0, 0, REF_W, REF_H).data;
    for (var i = 0, k = 0; k < curBuf.length; i += 4, k++){
      curBuf[k] = Math.round(0.2126 * d[i] + 0.7152 * d[i+1] + 0.0722 * d[i+2]);
    }
    return curBuf;
  }

  function devDone(){
    if (!refLum) return true;
    var cur;
    try { cur = curLum(); } catch(e){ return true; }
    var n = refLum.length;
    var sum = 0, maxD = 0;
    for (var i = 0; i < n; i++){
      var dif = cur[i] - refLum[i];
      if (dif < 0) dif = -dif;
      sum += dif;
      if (dif > maxD) maxD = dif;
    }
    if (sum / n > 3) return false;      /* 整张平均差 */
    if (maxD > 14) return false;        /* 局部最大差：90% 的时候平均值已经很小，这条挡住没显的块 */
    var k;
    if (refBright){                     /* 亮部专项：最亮那 1% 必须到顶（差 ≤ 8 级，最多容 2 格重采样噪声） */
      var failN = 0;
      for (var b = 0; b < refBright.length; b++){
        k = refBright[b];
        if (cur[k] < refLum[k] - 8){ failN++; if (failN > 2) return false; }
      }
    }
    if (refDark){                       /* 暗部专项：最暗那 1% 必须沉到底 */
      for (var q = 0; q < refDark.length; q++){
        k = refDark[q];
        var d2 = cur[k] - refLum[k];
        if (d2 < -4 || d2 > 4) return false;
      }
    }
    return true;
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
    ctx.fillStyle = PAPER;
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

  /* 把文件交给系统：手机上弹出保存/分享面板，让访客自己挑存到哪（文件、相册、发给谁）。
     这一步必须在手指刚点的那一下里调，隔了十几秒再自动调，浏览器会直接拒绝。 */
  function deliverFile(blob, name){
    var f = null;
    try { f = new File([blob], name, { type: blob.type }); } catch(e){ f = null; }
    var canShare = !!(f && navigator.canShare && navigator.canShare({ files: [f] }) && navigator.share);
    if (canShare){
      navigator.share({ files: [f], title: TXT.shareTitle }).then(function(){
        saved();
      }, function(err){
        if (err && err.name === 'AbortError'){
          /* 访客自己按了取消，就不算存过，片子还留在按钮上可以再点一次 */
          note.textContent = TXT.ready;
        } else {
          /* 系统面板没能唤起：退回浏览器下载，别让片子白录 */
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
    saved();
  }

  function saved(){
    pending = null;
    btn.disabled = false;
    btn.style.display = 'none';
    btn.textContent = TXT.make;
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

  /* ===== 分片 MP4 → 常规 MP4 ===== */
  function u32b(b, i){ return ((b[i] << 24) | (b[i+1] << 16) | (b[i+2] << 8) | b[i+3]) >>> 0; }
  function u64b(b, i){ return u32b(b, i) * 4294967296 + u32b(b, i + 4); }
  function bFlags(b, ps){ return (b[ps+1] << 16) | (b[ps+2] << 8) | b[ps+3]; }

  function findType(b, off, end, name){
    for (var i = off; i + 8 <= end; i++){
      if (b[i+4] === name.charCodeAt(0) && b[i+5] === name.charCodeAt(1) && b[i+6] === name.charCodeAt(2) && b[i+7] === name.charCodeAt(3)) return i;
    }
    return -1;
  }

  /* 列出 [off,end) 这一层的所有 box：返回 {t, s, ps, pe}（s 是 box 起点，ps 是内容起点） */
  function listBoxes(b, off, end){
    var out = [];
    while (off + 8 <= end){
      var size = u32b(b, off), t = String.fromCharCode(b[off+4], b[off+5], b[off+6], b[off+7]);
      var hdr = 8;
      if (size === 1){ size = u64b(b, off + 8); hdr = 16; }
      else if (size === 0){ size = end - off; }
      if (size < hdr || off + size > end) break;
      out.push({ t: t, s: off, ps: off + hdr, pe: off + size });
      off += size;
    }
    return out;
  }

  function pick(list, t){ for (var i = 0; i < list.length; i++){ if (list[i].t === t) return list[i]; } return null; }

  /* 拼一个 box：手工写 32-bit size（手机片远不到 4GB） */
  function boxOf(t, parts){
    var len = 8, i;
    for (i = 0; i < parts.length; i++) len += parts[i].length;
    var out = new Uint8Array(len);
    out[0] = (len >>> 24) & 255; out[1] = (len >>> 16) & 255; out[2] = (len >>> 8) & 255; out[3] = len & 255;
    out[4] = t.charCodeAt(0); out[5] = t.charCodeAt(1); out[6] = t.charCodeAt(2); out[7] = t.charCodeAt(3);
    var p = 8;
    for (i = 0; i < parts.length; i++){ out.set(parts[i], p); p += parts[i].length; }
    return out;
  }
  function full(t, v, parts){ return boxOf(t, [new Uint8Array([v, 0, 0, 0])].concat(parts)); }
  function num32(n){ return new Uint8Array([(n>>>24)&255, (n>>>16)&255, (n>>>8)&255, n&255]); }
  function num64(n){ var hi = Math.floor(n / 4294967296), lo = n % 4294967296; return new Uint8Array([(hi>>>24)&255,(hi>>>16)&255,(hi>>>8)&255,hi&255,(lo>>>24)&255,(lo>>>16)&255,(lo>>>8)&255,lo&255]); }
  function sub(b, s, e){ return b.subarray(s, e); }

  /* 把浏览器录的分片 MP4（moof/mdat/mfra）改写成常规 MP4（ftyp + mdat + moov）。
     安卓相册只认后者：分片 MP4 哪怕头部时长写对了，媒体库照样记成 0 毫秒、缩略图 00:00。 */
  function defragMp4(buf){
    var b = new Uint8Array(buf);
    var top = listBoxes(b, 0, b.length);
    var moov = pick(top, 'moov');
    if (!moov || !pick(top, 'moof')) return null;
    var mc = listBoxes(b, moov.ps, moov.pe);
    var mvhd = pick(mc, 'mvhd'), trak = pick(mc, 'trak'), mvex = pick(mc, 'mvex');
    if (!mvhd || !trak) return null;

    /* trex 里的默认值：分片里没写 duration / size 时拿它兜 */
    var dDur = 0, dSize = 0, dFlags = 0;
    if (mvex){
      var trex = pick(listBoxes(b, mvex.ps, mvex.pe), 'trex');
      if (trex){ var tp = trex.ps; dDur = u32b(b, tp + 8); dSize = u32b(b, tp + 12); dFlags = u32b(b, tp + 16); }
    }

    /* 把所有分片里的样本读出来：每片自己的数据起点、时长、大小、关键帧标记 */
    var frags = [], moofs = [];
    for (var i = 0; i < top.length; i++) if (top[i].t === 'moof') moofs.push(top[i]);
    for (var m = 0; m < moofs.length; m++){
      var mo = moofs[m], kids = listBoxes(b, mo.ps, mo.pe);
      for (var k = 0; k < kids.length; k++){
        if (kids[k].t !== 'traf') continue;
        var tk = listBoxes(b, kids[k].ps, kids[k].pe);
        var tfhd = pick(tk, 'tfhd'), trun = pick(tk, 'trun');
        if (!trun) continue;
        var dur = dDur, size = dSize, flg = dFlags, base = null, p, v, f;
        if (tfhd){
          p = tfhd.ps; v = b[p]; f = bFlags(b, p); p += 4;
          p += 4;                                     /* track_ID */
          if (f & 0x01){ base = u64b(b, p); p += 8; }
          if (f & 0x02){ p += 4; }
          if (f & 0x08){ dur = u32b(b, p); p += 4; }
          if (f & 0x10){ size = u32b(b, p); p += 4; }
          if (f & 0x20){ flg = u32b(b, p); p += 4; }
        }
        p = trun.ps; v = b[p]; f = bFlags(b, p); p += 4;
        var cnt = u32b(b, p); p += 4;
        var off = 0, first = flg;
        if (f & 0x01){ off = (u32b(b, p) | 0); if (off & 0x80000000) off -= 4294967296; p += 4; }
        if (f & 0x04){ first = u32b(b, p); p += 4; }
        var start = (base === null ? mo.s : base) + off;
        var samples = [], run = start;
        for (var n = 0; n < cnt; n++){
          var d = dur, s = size, fl = flg;
          if (n === 0 && (f & 0x04)) fl = first;
          if (f & 0x100){ d = u32b(b, p); p += 4; }
          if (f & 0x200){ s = u32b(b, p); p += 4; }
          if (f & 0x400){ fl = u32b(b, p); p += 4; }
          if (f & 0x800){ p += 4; }                    /* 合成时间偏移，改写后不需要 */
          if (!s) continue;
          samples.push({ d: d, s: s, fl: fl, o: run });
          run += s;
        }
        if (samples.length) frags.push({ samples: samples });
      }
    }
    if (!frags.length) return null;

    /* mdia 里取媒体时间刻度与要保留的盒子 */
    var mdia = pick(listBoxes(b, trak.ps, trak.pe), 'mdia');
    if (!mdia) return null;
    var dc = listBoxes(b, mdia.ps, mdia.pe);
    var mdhd = pick(dc, 'mdhd'), hdlr = pick(dc, 'hdlr'), minf = pick(dc, 'minf');
    if (!mdhd || !minf) return null;
    var mts = b[mdhd.ps] === 0 ? u32b(b, mdhd.ps + 12) : u32b(b, mdhd.ps + 20);
    if (!mts) return null;
    var mfc = listBoxes(b, minf.ps, minf.pe);
    var vmhd = pick(mfc, 'vmhd'), dinf = pick(mfc, 'dinf'), stbl = pick(mfc, 'stbl');
    if (!stbl) return null;
    var stsd = pick(listBoxes(b, stbl.ps, stbl.pe), 'stsd');
    if (!stsd) return null;

    /* 新的 mdat：把所有样本按顺序拼起来 */
    var total = 0, j, q;
    for (j = 0; j < frags.length; j++) for (q = 0; q < frags[j].samples.length; q++) total += frags[j].samples[q].s;
    var payload = new Uint8Array(total), at = 0, chunkAt = [];
    for (j = 0; j < frags.length; j++){
      chunkAt.push(at);
      for (q = 0; q < frags[j].samples.length; q++){
        var sm = frags[j].samples[q];
        payload.set(b.subarray(sm.o, sm.o + sm.s), at);
        at += sm.s;
      }
    }

    /* stts：时长做游程压缩 */
    var stts = [], mediaDur = 0, curCnt = 0, curDur = 0;
    for (j = 0; j < frags.length; j++) for (q = 0; q < frags[j].samples.length; q++){
      var sd = frags[j].samples[q].d;
      mediaDur += sd;
      if (curCnt && sd === curDur) curCnt++;
      else { if (curCnt) stts.push([curCnt, curDur]); curCnt = 1; curDur = sd; }
    }
    if (curCnt) stts.push([curCnt, curDur]);
    var sttsParts = [num32(stts.length)];
    for (j = 0; j < stts.length; j++){ sttsParts.push(num32(stts[j][0])); sttsParts.push(num32(stts[j][1])); }

    /* stsz + stco + stsc：一片当一个 chunk，样本数逐片记 */
    var sizes = [], sab = [], syncs = [], allSync = true, idx = 0;
    for (j = 0; j < frags.length; j++){
      for (q = 0; q < frags[j].samples.length; q++){
        var s2 = frags[j].samples[q];
        sizes.push(s2.s); sab.push(num32(s2.s));
        idx++;
        if (s2.fl & 0x00010000){ allSync = false; } else { syncs.push(idx); }
      }
    }
    var stscParts = [num32(frags.length)];
    for (j = 0; j < frags.length; j++){ stscParts.push(num32(j + 1)); stscParts.push(num32(frags[j].samples.length)); stscParts.push(num32(1)); }
    var stcoParts = [num32(frags.length)];
    for (j = 0; j < frags.length; j++) stcoParts.push(num32(0));   /* 回填 */

    var stblNew = boxOf('stbl', [
      sub(b, stsd.s, stsd.pe),
      full('stts', 0, sttsParts),
      full('stsz', 0, [num32(0), num32(sizes.length)].concat(sab)),
      full('stsc', 0, stscParts),
      full('stco', 0, stcoParts)
    ].concat(allSync ? [] : [full('stss', 0, [num32(syncs.length)].concat(syncs.map(num32)))]));

    var minfNew = boxOf('minf', [
      vmhd ? sub(b, vmhd.s, vmhd.pe) : new Uint8Array(0),
      dinf ? sub(b, dinf.s, dinf.pe) : new Uint8Array(0),
      stblNew
    ]);

    /* mdhd：换媒体时长 */
    var mdhdArr = new Uint8Array(sub(b, mdhd.s, mdhd.pe));
    if (b[mdhd.ps] === 0) mdhdArr.set(num32(mediaDur), 8 + 4 + 4 + 4 + 4);
    else mdhdArr.set(num64(mediaDur), 8 + 4 + 8 + 8 + 4);

    var mdiaNew = boxOf('mdia', [mdhdArr, hdlr ? sub(b, hdlr.s, hdlr.pe) : new Uint8Array(0), minfNew]);

    /* tkhd / mvhd 的时长按电影刻度换算 */
    var mvts = b[mvhd.ps] === 0 ? u32b(b, mvhd.ps + 12) : u32b(b, mvhd.ps + 20);
    if (!mvts) mvts = 1000;
    var movieDur = Math.round(mediaDur * mvts / mts);
    var tkhd = pick(listBoxes(b, trak.ps, trak.pe), 'tkhd');
    var tkhdArr = null;
    if (tkhd){
      tkhdArr = new Uint8Array(sub(b, tkhd.s, tkhd.pe));
      if (b[tkhd.ps] === 0) tkhdArr.set(num32(movieDur), 8 + 4 + 4 + 4 + 4 + 4);
      else tkhdArr.set(num64(movieDur), 8 + 4 + 8 + 8 + 4 + 4);
    }
    var trakNew = boxOf('trak', [tkhdArr || new Uint8Array(0), mdiaNew]);

    var mvhdArr = new Uint8Array(sub(b, mvhd.s, mvhd.pe));
    if (b[mvhd.ps] === 0) mvhdArr.set(num32(movieDur), 8 + 4 + 4 + 4 + 4);
    else mvhdArr.set(num64(movieDur), 8 + 4 + 8 + 8 + 4);

    var moovNew = boxOf('moov', [mvhdArr, trakNew]);
    /* ftyp 固定写常见的兼容组合：安卓相册与播放器先认这四个字母，认得快才肯往下读 moov */
    var ftypBytes = new Uint8Array([
      0, 0, 0, 28, 0x66, 0x74, 0x79, 0x70,        /* 28 字节 'ftyp' */
      0x69, 0x73, 0x6f, 0x6d,                    /* isom */
      0, 0, 2, 0,                                /* minor version */
      0x69, 0x73, 0x6f, 0x6d,                    /* isom */
      0x69, 0x73, 0x6f, 0x32,                    /* iso2 */
      0x6d, 0x70, 0x34, 0x31                     /* mp41 */
    ]);

    var mdatBox = boxOf('mdat', [payload]);
    /* 布局改成 ftyp → moov → mdat：moov 挪到文件头，媒体库一打开文件就能读到时长和样本表，
       缩略图上的 00:00、以及「点播放要点好几次才动」（得先把整个文件读到尾部才找得到 moov）都跟着好 */
    var outLen = ftypBytes.length + moovNew.length + mdatBox.length;
    var out = new Uint8Array(outLen);
    var w = 0;
    out.set(ftypBytes, w); w += ftypBytes.length;
    var moovAt = w;
    out.set(moovNew, w); w += moovNew.length;
    out.set(mdatBox, w);

    /* 回填 stco：mdat 内容起点 = ftyp + moov + mdat 头 8 字节 */
    var mdatPayloadStart = ftypBytes.length + moovNew.length + 8;
    var stcoPos = findType(out, moovAt, outLen, 'stco');
    if (stcoPos < 0) return null;
    var entries = u32b(out, stcoPos + 12);
    for (j = 0; j < entries && j < frags.length; j++){
      var val = mdatPayloadStart + chunkAt[j];
      out[stcoPos + 16 + j * 4] = (val >>> 24) & 255;
      out[stcoPos + 17 + j * 4] = (val >>> 16) & 255;
      out[stcoPos + 18 + j * 4] = (val >>> 8) & 255;
      out[stcoPos + 19 + j * 4] = val & 255;
    }
    return { bytes: out, sec: mediaDur / mts };
  }

  /* 读 MP4 里 mvhd 的时长，只用来回填真实秒数，不拿来当「要不要重录」的判据 */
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

  /* 手机编码器写的分片 MP4 里，mvhd / tkhd / mdhd 的 duration 常常是 0，相册就显示 00:00。
     录完整段都在手里，把真实秒数写回这四处时长字段（各按自己的时间刻度换算）。 */
  function fixDuration(blob, sec){
    if (!blob || !blob.size) return Promise.resolve(blob);
    if (blob.type.indexOf('mp4') < 0) return Promise.resolve(blob);
    if (!blob.arrayBuffer || !sec || sec <= 0) return Promise.resolve(blob);
    return blob.arrayBuffer().then(function(buf){
      var u = new Uint8Array(buf);
      var n = u.length - 8, i;
      /* 电影时间刻度从 mvhd 取，tkhd / mehd 都按它换算 */
      var movieTs = 0;
      for (i = 0; i < n; i++){
        if (u[i+4] === 0x6d && u[i+5] === 0x76 && u[i+6] === 0x68 && u[i+7] === 0x64){
          movieTs = u[i+8] === 0 ? be32(u, i+8+12) : be32(u, i+8+20);
          break;
        }
      }
      if (!movieTs) return blob;
      var done = false;
      function set32(pos, ts){
        if (!ts) return false;
        put32(u, pos, Math.round(sec * ts));
        return true;
      }
      function set64(pos, ts){
        if (!ts) return false;
        var t = Math.round(sec * ts);
        put32(u, pos, Math.floor(t / 4294967296));
        put32(u, pos + 4, t % 4294967296);
        return true;
      }
      for (i = 0; i < n; i++){
        var t1 = u[i+4], t2 = u[i+5], t3 = u[i+6], t4 = u[i+7];
        var q = i + 8;
        var v = u[q];
        if (t1 === 0x6d && t2 === 0x76 && t3 === 0x68 && t4 === 0x64){        /* mvhd */
          done = (v === 0 ? set32(q + 16, movieTs) : set64(q + 24, movieTs)) || done;
        } else if (t1 === 0x74 && t2 === 0x6b && t3 === 0x68 && t4 === 0x64){  /* tkhd */
          done = (v === 0 ? set32(q + 20, movieTs) : set64(q + 28, movieTs)) || done;
        } else if (t1 === 0x6d && t2 === 0x64 && t3 === 0x68 && t4 === 0x64){  /* mdhd：自己的媒体时间刻度 */
          var ts = v === 0 ? be32(u, q + 12) : be32(u, q + 20);
          done = (v === 0 ? set32(q + 16, ts) : set64(q + 24, ts)) || done;
        } else if (t1 === 0x6d && t2 === 0x65 && t3 === 0x68 && t4 === 0x64){  /* mehd */
          done = (v === 0 ? set32(q + 4, movieTs) : set64(q + 4, movieTs)) || done;
        }
      }
      if (!done) return blob;
      try { return new Blob([u], { type: blob.type }); } catch(e){ return blob; }
    });
  }

  /* 一律返回 Promise：早先这里对 webm 直接返回数字，后面接 .then 就炸，手机端因此整条失败 */
  function blobSeconds(blob){
    if (!blob || !blob.size) return Promise.resolve(0);
    if (blob.type.indexOf('mp4') < 0) return Promise.resolve(0);
    if (!blob.arrayBuffer) return Promise.resolve(0);
    return blob.arrayBuffer().then(function(b){
      try { return mp4Seconds(b); } catch(e){ return 0; }
    });
  }

  /* 录完先整理封装：浏览器给的是分片 MP4（moof 一片一片），安卓相册只认常规 MP4
     （ftyp + mdat + moov 一次写全），分片的它记不住时长，缩略图就 00:00。
     认得出来就改写成常规 MP4；认不出来（没有 moof）才退回只补时长的做法。 */
  /* ===== WebM 分支：补写 Duration =====
     用 MediaRecorder 录出来的 WebM，Segment Info 里的 Duration 常常是空的，
     安卓相册读到就算 0:00。OPPO 自带浏览器尤其明显：它没有 H.264 编码器，
     走不了上面 WebCodecs 直出 MP4 那条路，只能落到 MediaRecorder 出 WebM。
     这里把录制时算出来的真实秒数补进容器，不转码、不重封，文件还是 WebM。
     库没拉下来、或补写失败，就原样交出去，绝不让保存卡住。 */
  var fixLibLoaded = null;
  function loadFixLib(){
    if (fixLibLoaded) return fixLibLoaded;
    fixLibLoaded = new Promise(function(res){
      if (typeof window.ysFixWebmDuration === 'function'){ res(true); return; }
      try {
        var s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/fix-webm-duration/fix-webm-duration.js';
        s.async = true;
        s.onload = function(){ res(typeof window.ysFixWebmDuration === 'function'); };
        s.onerror = function(){ res(false); };
        document.head.appendChild(s);
        setTimeout(function(){ res(typeof window.ysFixWebmDuration === 'function'); }, 4000);
      } catch(e){ res(false); }
    });
    return fixLibLoaded;
  }

  function fixWebm(blob, sec){
    if (!blob || !blob.size) return Promise.resolve({ blob: blob, sec: 0 });
    if (!(sec > 0)) return Promise.resolve({ blob: blob, sec: 0 });
    return loadFixLib().then(function(ok){
      if (!ok) return { blob: blob, sec: 0 };
      return Promise.resolve(window.ysFixWebmDuration(blob, Math.round(sec * 1000)))
        .then(function(b){ return { blob: (b && b.size) ? b : blob, sec: 0, fixed: !!(b && b.size) }; })
        .catch(function(){ return { blob: blob, sec: 0 }; });
    });
  }

  function normalizeMp4(blob, sec){
    if (!blob || !blob.size) return Promise.resolve({ blob: blob, sec: 0 });
    if (blob.type.indexOf('webm') >= 0) return fixWebm(blob, sec);
    if (blob.type.indexOf('mp4') < 0) return Promise.resolve({ blob: blob, sec: 0 });
    if (!blob.arrayBuffer) return Promise.resolve({ blob: blob, sec: 0 });
    return blob.arrayBuffer().then(function(buf){
      var u;
      try { u = new Uint8Array(buf); } catch(e){ return { blob: blob, sec: 0 }; }
      var hasMoof = false;
      for (var i = 0; i + 8 <= u.length; i++){
        if (u[i+4] === 0x6d && u[i+5] === 0x6f && u[i+6] === 0x6f && u[i+7] === 0x66){ hasMoof = true; break; }
      }
      if (hasMoof){
        var r = null;
        try { r = defragMp4(u); } catch(e){ r = null; }
        if (r && r.bytes && r.bytes.length){
          try { return { blob: new Blob([r.bytes], { type: 'video/mp4' }), sec: r.sec }; } catch(e){}
        }
      }
      return fixDuration(blob, sec).then(function(f){ return { blob: f, sec: 0 }; });
    });
  }

  /* ===== WebCodecs 直出 H.264 + MP4 =====
     手机 Chrome 与安卓 WebView 的 MediaRecorder 不支持录 mp4，只能吐 WebM/VP9；
     而安卓相册对 WebM 一律记 0 时长、缩略图 00:00，起播还得软解，点好几下才动。
     所以这里绕开 MediaRecorder：用 WebCodecs 的 VideoEncoder 编 H.264，再自己封 MP4，
     布局照旧 ftyp → moov → mdat，moov 在文件头，手机一打开文件就能读到时长。 */

  function b16(n){ return new Uint8Array([(n >>> 8) & 255, n & 255]); }
  function tag4(s){ return new Uint8Array([s.charCodeAt(0), s.charCodeAt(1), s.charCodeAt(2), s.charCodeAt(3)]); }
  function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

  /* 单位矩阵，tkhd / mvhd 都要 */
  var MATRIX = new Uint8Array([
    0, 1, 0, 0,  0, 0, 0, 0,  0, 0, 0, 0,
    0, 0, 0, 0,  0, 1, 0, 0,  0, 0, 0, 0,
    0, 0, 0, 0,  0, 0, 0, 0,  0x40, 0, 0, 0
  ]);

  /* 组一个常规 MP4：ftyp → moov → mdat。时间刻度直接用帧率，每帧 1 个单位 */
  function buildH264Mp4(samples, w, h, avcC){
    var n = samples.length, i;
    var mts = FPS;
    var avc1 = boxOf('avc1', [
      new Uint8Array(6), b16(1),                        /* reserved + data_reference_index */
      new Uint8Array(16),                               /* pre_defined / reserved */
      b16(w), b16(h),
      num32(0x00480000), num32(0x00480000), num32(0),   /* 72dpi + reserved */
      b16(1),                                           /* frame_count */
      new Uint8Array(32),                               /* compressorname：首字节 0 表示空 */
      b16(0x0018),                                      /* depth */
      b16(0xFFFF),                                      /* pre_defined = -1 */
      boxOf('avcC', [new Uint8Array(avcC)])
    ]);

    var stsd = full('stsd', 0, [num32(1), avc1]);
    var stts = full('stts', 0, [num32(1), num32(n), num32(1)]);
    var szParts = [num32(0), num32(n)];
    for (i = 0; i < n; i++) szParts.push(num32(samples[i].data.length));
    var stsz = full('stsz', 0, szParts);
    /* ctts：有 B 帧时每帧的显示时间与解码顺序不一致，缺这张表播放器会把画面顺序排乱。
       没有 B 帧就整张表全是 0，干脆不写。 */
    var ctoRun = [], ctoCnt = 0, ctoVal = 0, needCtts = false;
    for (i = 0; i < n; i++){
      var pts = (samples[i].pts === undefined ? i : samples[i].pts);
      var cto = pts - i;
      if (cto !== 0) needCtts = true;
      if (ctoCnt && cto === ctoVal) ctoCnt++;
      else { if (ctoCnt) ctoRun.push([ctoCnt, ctoVal]); ctoCnt = 1; ctoVal = cto; }
    }
    if (ctoCnt) ctoRun.push([ctoCnt, ctoVal]);
    var cttsParts = [num32(ctoRun.length)];
    if (needCtts){
      for (i = 0; i < ctoRun.length; i++){ cttsParts.push(num32(ctoRun[i][0])); cttsParts.push(num32(ctoRun[i][1])); }
    }
    var ctts = needCtts ? full('ctts', 1, cttsParts) : null;
    var stsc = full('stsc', 0, [num32(1), num32(1), num32(n), num32(1)]);
    var stco = full('stco', 0, [num32(1), num32(0)]);   /* 偏移待回填 */
    var keys = [];
    for (i = 0; i < n; i++) if (samples[i].key) keys.push(i + 1);
    var stss = keys.length ? full('stss', 0, [num32(keys.length)].concat(keys.map(num32))) : null;

    var stbl = boxOf('stbl', [stsd, stts].concat(ctts ? [ctts] : []).concat([stsz, stsc, stco]).concat(stss ? [stss] : []));
    var vmhd = full('vmhd', 1, [new Uint8Array(8)]);
    var dref = full('dref', 0, [num32(1), full('url ', 1, [])]);
    var dinf = boxOf('dinf', [dref]);
    var minf = boxOf('minf', [vmhd, dinf, stbl]);
    var mdhd = full('mdhd', 0, [num32(0), num32(0), num32(mts), num32(n), b16(0x55C4), b16(0)]);
    var hdlr = full('hdlr', 0, [num32(0), tag4('vide'), new Uint8Array(12),
      new Uint8Array([0x56, 0x69, 0x64, 0x65, 0x48, 0x61, 0x6e, 0x64, 0x6c, 0x65, 0x72, 0])]);
    var mdia = boxOf('mdia', [mdhd, hdlr, minf]);
    var tkhd = full('tkhd', 7, [
      num32(0), num32(0), num32(1), num32(0), num32(n),
      new Uint8Array(8), b16(0), b16(0), b16(0), b16(0),
      MATRIX, num32(w << 16), num32(h << 16)
    ]);
    var trak = boxOf('trak', [tkhd, mdia]);
    var mvhd = full('mvhd', 0, [
      num32(0), num32(0), num32(mts), num32(n), num32(0x00010000),
      b16(0x0100), new Uint8Array(10), MATRIX, new Uint8Array(24), num32(2)
    ]);
    var moov = boxOf('moov', [mvhd, trak]);
    var ftypBytes = new Uint8Array([
      0, 0, 0, 28, 0x66, 0x74, 0x79, 0x70,
      0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0,
      0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32, 0x6d, 0x70, 0x34, 0x31
    ]);

    var total = 0;
    for (i = 0; i < n; i++) total += samples[i].data.length;
    var out = new Uint8Array(ftypBytes.length + moov.length + 8 + total);
    out.set(ftypBytes, 0);
    var moovAt = ftypBytes.length;
    out.set(moov, moovAt);
    var mdatAt = moovAt + moov.length;
    out[mdatAt] = ((8 + total) >>> 24) & 255;
    out[mdatAt + 1] = ((8 + total) >>> 16) & 255;
    out[mdatAt + 2] = ((8 + total) >>> 8) & 255;
    out[mdatAt + 3] = (8 + total) & 255;
    out[mdatAt + 4] = 0x6d; out[mdatAt + 5] = 0x64; out[mdatAt + 6] = 0x61; out[mdatAt + 7] = 0x74;   /* 'mdat' */
    var at = mdatAt + 8;
    for (i = 0; i < n; i++){ out.set(samples[i].data, at); at += samples[i].data.length; }

    /* 回填 stco：指向 mdat 内容起点 */
    var stcoPos = findType(out, moovAt, mdatAt, 'stco');
    if (stcoPos < 0) return null;
    var p32 = mdatAt + 8;
    out[stcoPos + 16] = (p32 >>> 24) & 255; out[stcoPos + 17] = (p32 >>> 16) & 255;
    out[stcoPos + 18] = (p32 >>> 8) & 255; out[stcoPos + 19] = p32 & 255;

    return { bytes: out, sec: n / mts };
  }

  /* 挑一个手机硬件编得动的 AVC 档：720p 档也要 Level 4.0，Level 3.1 的帧尺寸上限不够 */
  var AVC_CODECS = ['avc1.4D4028', 'avc1.640028', 'avc1.420028', 'avc1.4D401F'];

  function avcConfig(){
    if (!window.VideoEncoder || !window.VideoFrame) return Promise.resolve(null);
    var i = 0;
    function next(){
      if (i >= AVC_CODECS.length) return Promise.resolve(null);
      var cfg = { codec: AVC_CODECS[i++], width: W, height: H, bitrate: VBR, framerate: FPS, avc: { format: 'avc' }, latencyMode: 'realtime' };
      return VideoEncoder.isConfigSupported(cfg).then(function(r){
        if (r && r.supported) return cfg;
        return next();
      }, function(){ return next(); });
    }
    return next();
  }

  /* 逐帧把画面喂给编码器：不为实时，按帧号推进显影，编完就是一整段，不用再等十几秒 */
  function encodeH264(cfg){
    return new Promise(function(resolve){
      var chunks = [], desc = null, err = '';
      var enc;
      try {
        enc = new VideoEncoder({
          output: function(chunk, meta){
            if (!desc && meta && meta.decoderConfig && meta.decoderConfig.description){
              desc = meta.decoderConfig.description;
            }
            var buf = new Uint8Array(chunk.byteLength);
            chunk.copyTo(buf);
            chunks.push({ data: buf, key: chunk.type === 'key', pts: Math.round(chunk.timestamp * FPS / 1000000) });
          },
          error: function(e){ err = (e && e.message) || 'encoder'; }
        });
        enc.configure(cfg);
      } catch(e){ resolve({ err: (e && e.message) || 'config' }); return; }

      (async function(){
        var cap = Math.round(((LEAD / 1000) + DEV + 8) * FPS);
        var okAt = -1, i, p, frame;
        for (i = 0; i < cap; i++){
          if (err) break;
          var el = i / FPS;
          var dev = el - LEAD / 1000;
          p = dev <= 0 ? 0 : (dev >= DEV ? 1 : progress(dev));
          draw(p);
          frame = new VideoFrame(canvas, {
            timestamp: Math.round(i * 1000000 / FPS),
            duration: Math.round(1000000 / FPS)
          });
          enc.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
          frame.close();
          if (p >= 1){
            if (okAt < 0 && devDone()) okAt = i;
            if (okAt >= 0 && i - okAt >= HOLD_FRAMES) break;
          }
          if (enc.encodeQueueSize > 16) await sleep(4);
        }
        await enc.flush();
        try { enc.close(); } catch(e){}
        if (!chunks.length || !desc){ resolve({ err: err || 'nodata' }); return; }
        var r = null;
        try { r = buildH264Mp4(chunks, W, H, desc); } catch(e){ r = null; }
        if (!r || !r.bytes){ resolve({ err: 'mux' }); return; }
        var blob = null;
        try { blob = new Blob([r.bytes], { type: 'video/mp4' }); } catch(e){ blob = null; }
        if (!blob){ resolve({ err: 'blob' }); return; }
        resolve({ blob: blob, sec: r.sec, mime: 'video/mp4' });
      })();
    });
  }

  function tracksStop(stream){
    try {
      var tracks = stream.getVideoTracks ? stream.getVideoTracks() : [];
      for (var k = 0; k < tracks.length; k++){ try { tracks[k].stop(); } catch(e){} }
    } catch(e){}
  }

  /* 录一条片子：走完 DEV 之后每隔 250ms 拿画面跟原图基准对一次，认了「整张显完」才开始数帧，
     数满 90 帧并且站住 3.5 秒才掐停；编码器中途出问题也照样把已录的段落交出来 */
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
      var got = 0;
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
      var okSeen = false;      /* 完成判据是否已经真的过 */
      var holdFrames = 0;      /* 过了之后又画了多少帧 */
      var holdT0 = 0;          /* 过了那一刻的时刻 */
      function paint(){
        var el = t0 ? (performance.now() - t0) / 1000 : 0;
        var p = el >= DEV ? 1 : progress(el);
        draw(p);
        if (p >= 1 && okSeen){
          holdFrames++;
          if (!holdT0) holdT0 = performance.now();
        }
        return p;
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
        /* 判据通过之后的那 90 帧已经画完；这里再多留 500ms，让它真的被编码器吃进去 */
        setTimeout(function(){ try { rec.stop(); } catch(e){} }, 500);
      }
      /* 编码器在手机上要一两秒才真的开始出画格；原先一按就起表，那段显影没被录进去。
         这里等 onstart（或 1 秒兜底）再开始走表。 */
      function begin(){
        if (begun || ended) return;
        begun = true;
        if (guard){ clearTimeout(guard); guard = null; }
        rec._t0 = performance.now();
        t0 = rec._t0 + lead;      /* 显影从 lead 之后才起步，前面这段画格只有一张原样画面 */
        draw(0);
        function loop(){
          paint();
          if (!ended) requestAnimationFrame(loop);
        }
        requestAnimationFrame(loop);
        /* 心跳：既补帧（rAF 被压到几帧一秒时保证每秒都有画格进文件），也在这里比对原图基准。
           比对挪到 250ms 一次，手机不用每帧都读像素 */
        beat = setInterval(function(){
          if (ended) return;
          var p = paint();
          if (p >= 1 && !okSeen){
            if (devDone()){ okSeen = true; holdT0 = performance.now(); holdFrames = 0; }
          }
          if (okSeen && holdT0){
            var holdMs = performance.now() - holdT0;
            /* 数满 90 帧 + 至少 3.5 秒；万一帧被压得极稀，4.5 秒兜底 */
            if (holdMs >= HOLD_MIN * 1000 && (holdFrames >= HOLD_FRAMES || holdMs >= 4500)) finish();
          }
        }, 250);
        tail = setTimeout(finish, lead + (DEV + 7) * 1000 + 800);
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

  /* 录一遍就交：mp4 只要出了字节就收下（封装能整理就整理），
     完全没字节才退回 webm 再录一次。不再拿秒数当门槛重录——重录会让画面从头再显一遍。 */
  function record(){
    var mp4 = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1.4D401F', 'video/mp4'];
    var webm = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    var msg = '', trail = [];

    function once(list){
      var tag = list[0].indexOf('mp4') >= 0 ? 'mp4' : 'webm';
      return recordOnce(list, LEAD).then(function(r){
        if (r.msg) msg = r.msg;
        if (!r.blob || !r.blob.size){
          trail.push(tag + ':e' + (r.why || 'nodata'));
          return null;
        }
        return normalizeMp4(r.blob, r.real || 0).then(function(nb){
          r.blob = nb.blob;
          r.fixed = !!nb.fixed;      /* WebM 的时长补进去了没有 */
          return blobSeconds(r.blob).then(function(s){ return s || nb.sec || 0; });
        }).then(function(sec){
          r.sec = sec;
          trail.push(tag + (r.fixed ? '+dur' : '') + ':' + (Math.round((sec || 0) * 10) / 10) + 's');
          return r;
        });
      }, function(e){
        trail.push(tag + ':reject');
        msg = msg || (e && e.message);
        return null;
      });
    }

    return once(mp4).then(function(a){
      if (a && a.blob && a.blob.size) return a;
      return once(webm).then(function(b){
        if (b && b.blob && b.blob.size) return b;
        return { blob: null, mime: '', real: 0, why: 'nodata', msg: msg, trail: trail.join('+') };
      });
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
    /* 换了一张照片：旧的待保存片子作废，按钮回到「确定生成」 */
    pending = null;
    btn.textContent = TXT.make;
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

  /* 同一个按钮两个身份：还没录时是「确定生成」，录好之后变成「保存这条短片」。
     点保存这一步必须落在手指刚按下去的那一下，系统面板才肯出来。 */
  btn.addEventListener('click', function(){
    if (pending){
      btn.disabled = true;
      var p = pending;
      deliverFile(p.blob, p.name);
      return;
    }
    if (btn.disabled) return;
    btn.disabled = true;
    note.textContent = TXT.recording;
    avcConfig().then(function(cfg){
      /* 没有 WebCodecs、或编不动 H.264，就退回老的录制路径，至少还能出一条 webm */
      if (!cfg) return record();
      return encodeH264(cfg).then(function(en){
        return (en && en.blob && en.blob.size) ? en : record();
      });
    }).then(function(r){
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
      pending = { blob: r.blob, name: 'miuseshare-develop-' + stamp + '.' + ext };
      btn.disabled = false;
      btn.textContent = TXT.save;      /* 换身份：下一步等手指点保存 */
      btn.style.display = 'block';
      if (pickLabel) pickLabel.textContent = TXT.changePhoto;
      /* 临时诊断（H18）：把走的哪条路、WebM 时长补上没有带出来，实测确认后删掉 */
      note.textContent = TXT.ready + '·' + TAG + '·' + (r.trail || ext);
      draw(1);
    }, function(err){
      btn.disabled = false;
      note.textContent = TXT.failed + ' [' + TAG + '·reject' + (err && err.message ? '·' + err.message : '') + ']';
    });
  });
})();
