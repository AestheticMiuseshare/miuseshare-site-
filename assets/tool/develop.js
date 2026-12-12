/* VERSION 2026-12-12-E · 成片 10 秒 · 每秒落盘 + 码率降到 3.5M（治手机录到一半就断） · 无署名无水印 · 祝福语左下角单行 · 中英双语文案
   认这个标记：文件第一行有 VERSION 2026-12-12-E 就是最新版 */
/* assets/tool/develop.js — 显影视频生成：上传任意照片 → 按照片自身的横竖比例出片 → 录成 10 秒短片。
   渲染：WebGL 单 pass，逐帧只更新亮度阈值；白底/文字层只画一次。
   录制：MediaRecorder，支持 MP4 的浏览器直接出 MP4，否则退回 WebM。 */
(function(){
  /* 文案跟随页面语言：英文页 lang="en" 出英文，其余一律中文 */
  var IS_EN = (document.documentElement.lang || '').toLowerCase().indexOf('en') === 0;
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
    recording: 'Recording 10 seconds. Keep this page in front and do not switch away.',
    changePhoto: 'Change photo',
    pickPhoto: 'Choose a photo',
    failed: 'Generation failed. Try another image or another browser.'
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
    recording: '正在录制 10 秒，请让页面留在前台、不要切走。',
    changePhoto: '换一张照片',
    pickPhoto: '选择照片',
    failed: '生成失败，换一张图或换浏览器再试。'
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

  var FPS = 30, TOTAL = 10;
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

  /* 横图给横版、竖图给竖版：短边 1080、长边不超过 1920；极端比例按中心裁到 16:9 / 9:16 */
  function frameSize(sw, sh){
    var ar = sw / sh;
    if (ar > 1.7778) ar = 1.7778;
    if (ar < 0.5625) ar = 0.5625;
    var w, h;
    if (ar >= 1){ w = Math.min(1920, Math.round(1080 * ar)); h = Math.round(w / ar); }
    else { h = Math.min(1920, Math.round(1080 / ar)); w = Math.round(h * ar); }
    if (w > 1920){ w = 1920; h = Math.round(w / ar); }
    if (h > 1920){ h = 1920; w = Math.round(h * ar); }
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

    var small = document.createElement('canvas');
    small.width = 180; small.height = 135;
    var sx = small.getContext('2d');
    sx.drawImage(c, 0, 0, 180, 135);
    var d = sx.getImageData(0, 0, 180, 135).data;
    var arr = [];
    for (var i = 0; i < d.length; i += 4){
      arr.push((0.2126 * d[i] + 0.7152 * d[i+1] + 0.0722 * d[i+2]) / 255);
    }
    arr.sort(function(a, b){ return a - b; });
    quant = arr;

    buildBackground();
    buildMessage();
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

  function thresholdFor(p){
    if (p <= 0.90) return quantile(quant, 0.97 * (p / 0.90));
    var a = quantile(quant, 0.97);
    /* 收口要越过最亮那一点，还要让 smoothstep 的 s=0.05 整个让过去，否则高光始终留一层灰 */
    var b = Math.min(1.2, quant[quant.length - 1] + 0.10);
    return a + (b - a) * ((p - 0.90) / 0.10);
  }

  /* 10 秒时间表：0–0.5 原样停留，0.5–8.5 显影到 90%，8.5–9.0 收口，最后 1 秒定格 */
  function progress(el){
    if (el < 0.5) return 0;
    if (el < 8.5) return 0.90 * (el - 0.5) / 8.0;
    if (el < 9.0) return 0.90 + 0.10 * (el - 8.5) / 0.5;
    return 1;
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
      draw(el >= TOTAL ? 1 : progress(el));
      if (el < TOTAL) requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  function record(){
    return new Promise(function(res){
      var types = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      var mime = '';
      for (var i = 0; i < types.length; i++){
        if (window.MediaRecorder && MediaRecorder.isTypeSupported(types[i])){ mime = types[i]; break; }
      }
      var stream = canvas.captureStream(FPS);
      var rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 3500000 } : {});
      var chunks = [];
      rec.ondataavailable = function(e){ if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function(){
        var real = rec._t0 ? Math.round((performance.now() - rec._t0) / 100) / 10 : 0;
        try { console.log('[develop] recorded ' + real + 's, chunks ' + chunks.length + ', bytes ' + chunks.reduce(function(a, c){ return a + c.size; }, 0)); } catch(e){}
        res({ blob: new Blob(chunks, { type: mime || 'video/webm' }), mime: mime, real: real });
      };
      rec.start(1000);
      var t0 = performance.now();
      rec._t0 = t0;
      var ended = false, beat = null, tail = null;
      function paint(){
        var el = (performance.now() - t0) / 1000;
        draw(el >= TOTAL ? 1 : progress(el));
      }
      /* 收尾只看真实时钟：手机把逐帧刷新降频时，片子也不会被截短 */
      function finish(){
        if (ended) return;
        ended = true;
        if (beat){ clearInterval(beat); beat = null; }
        if (tail){ clearTimeout(tail); tail = null; }
        draw(1);
        setTimeout(function(){ rec.stop(); }, 120);
      }
      function loop(){
        paint();
        if (!ended) requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);
      /* 心跳补帧：即使 rAF 被压到几帧一秒，也按 250ms 重画，保证每一秒都有画格进文件 */
      beat = setInterval(function(){
        if (ended) return;
        paint();
        if ((performance.now() - t0) / 1000 >= TOTAL) finish();
      }, 250);
      tail = setTimeout(finish, TOTAL * 1000 + 200);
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
        note.textContent = TXT.loaded(W, H);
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
      var ext = r.mime.indexOf('mp4') >= 0 ? 'mp4' : 'webm';
      var d = new Date();
      var pad = function(n){ return n < 10 ? '0' + n : '' + n; };
      var stamp = '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
      made++;
      btn.disabled = false;
      btn.style.display = 'none';
      if (pickLabel) pickLabel.textContent = TXT.changePhoto;
      deliverFile(r.blob, 'miuseshare-develop-' + stamp + '.' + ext);
    }, function(){
      btn.disabled = false;
      note.textContent = TXT.failed;
    });
  });
})();
