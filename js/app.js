// 網頁主程式：畫面、滑鼠和手指控制、比分、暫停、重新開始。
// 遊戲規則全部在 game.js（和訓練用的 Python 版完全一致），這裡只負責「讀真人輸入」和「畫出來」。
(function () {
  "use strict";
  const AH = window.AH, T = window.AH_DATA.table, C = T.cfg;
  const STEP = 1 / C.decision_hz;          // 一次決定的時間（秒）
  const GOAL_PAUSE = 0.9;                  // 進球後停一下（秒），只影響畫面，不影響遊戲規則
  const params = new URLSearchParams(location.search);
  const $ = (id) => document.getElementById(id);

  const canvas = $("table"), ctx = canvas.getContext("2d");
  const ui = {
    scoreYou: $("scoreYou"), scoreOpp: $("scoreOpp"), clock: $("clock"), pace: $("pace"), oppName: $("oppName"),
    overlay: $("overlay"), overlayText: $("overlayText"), toast: $("toast"),
    opponent: $("opponent"), bottom: $("bottom"), youName: $("youName"), mode: $("mode"), btnStart: $("btnStart"), btnRestart: $("btnRestart"),
  };
  if (params.get("opponent")) ui.opponent.value = params.get("opponent");
  if (params.get("bottom")) ui.bottom.value = params.get("bottom");
  const NAMES = { human: "你", weak: "弱陪練", medium: "中陪練", strong: "強陪練", turtle: "鐵桶陪練", rush: "猛攻陪練", bank: "反彈陪練" };
  // AI 模型的名字：用模型的標題（web/js/models.js），沒有就用選項名稱
  function nameOf(v) {
    if (NAMES[v]) return NAMES[v];
    const m = v.startsWith("ai:") ? (window.AH_MODELS || {})[v.slice(3)] : null;
    return m ? (m.title || v.slice(3)) : v;
  }
  const humanPlays = () => ui.bottom.value === "human";
  if (params.get("mode")) ui.mode.value = params.get("mode");

  const app = {
    g: null, phase: "ready", speed: parseFloat(params.get("speed") || "1"),
    target: { x: T.home[0][0], y: T.home[0][1] }, prev: null, acc: 0, pauseLeft: 0,
    trail: [], stats: { fps: 0, frames: 0, decisions: 0 },
    baseSpeed: parseFloat(params.get("speed") || "1"), timeScale: 1,
    player: "",                            // 玩家名字（跟整局紀錄一起存）
    challenge: null,                       // 闖關中：web/js/challenge.js 放的物件 {level, readyText(), endText(勝方), afterEnd()}
  };
  window.app = app;

  // ---------- 畫面大小和座標換算 ----------
  let S = 100, M = 24, W = 0, H = 0;      // S：桌寬 1 對應幾個像素；M：邊緣留白
  function resize() {
    const narrow = window.innerWidth <= 760;
    // 手機：球桌盡量撐滿（上面留記分列的高度），通常是螢幕寬度先用完；說明和設定在球桌下面往下捲
    const availH = narrow ? window.innerHeight - 70 : window.innerHeight - 90;
    const availW = narrow ? window.innerWidth - 16 : window.innerWidth - 360;
    S = Math.max(60, Math.min((availH - 2 * M) / (2 * T.half_l), (availW - 2 * M) / (2 * T.half_w)));
    W = Math.round(2 * T.half_w * S + 2 * M);
    H = Math.round(2 * T.half_l * S + 2 * M);
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = W + "px"; canvas.style.height = H + "px";
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    document.querySelector(".scorebar").style.width = W + "px";
  }
  const sx = (x) => W / 2 + x * S;          // 桌面座標 → 畫面座標（玩家 0 在下方）
  const sy = (y) => H / 2 - y * S;
  function toTable(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    return { x: (clientX - r.left - W / 2) / S, y: -(clientY - r.top - H / 2) / S };
  }

  // ---------- 遊戲流程 ----------
  function newGame() {
    if (typeof closeGameLog === "function") closeGameLog(false);   // 沒打完就重來：已經記到的部分也存下來（標成沒打完）
    app.g = new AH.Game(parseInt(ui.mode.value, 10));
    app.g.reset(Math.random() < 0.5 ? 0 : 1, [Math.random(), Math.random()]);
    app.bots = {};                          // 陪練有記憶（反應時間）和自己的亂數，每局重新建立
    app.rec = AH.replay.makeRecorder(app.g, [nameOf(ui.bottom.value), nameOf(ui.opponent.value)]);   // 回放
    app.prev = snapshot(); app.trail = []; app.acc = 0;
    app.target = { x: T.home[0][0], y: T.home[0][1] };
    setPhase("ready");
    updateHud();
  }
  function setPhase(p) {
    app.phase = p;
    if (p === "ready" && app.challenge) showOverlay(app.challenge.readyText());
    else if (p === "ready") showOverlay(humanPlays() ? "點一下桌面或按「開始」<br><small>移動滑鼠／手指控制藍色擊球器</small>"
      : "按「開始」看陪練對打<br><small>右邊可以調整速度（調整手感 → 整體速度）</small>");
    else if (p === "paused") showOverlay("暫停中<br><small>按 P 或「開始」繼續</small>");
    else if (p === "playing" || p === "goal") hideOverlay();
    ui.btnStart.textContent = p === "playing" ? "暫停" : "開始";
  }
  function start() {
    if (app.challenge && app.challenge.blocked && app.challenge.blocked()) return;     // 組員測試：還沒填名字不能開始
    if (app.phase === "over") newGame();
    if (app.phase === "ready" || app.phase === "paused") setPhase("playing");
    else if (app.phase === "playing") setPhase("paused");
  }
  function snapshot() {
    const g = app.g;
    return { px: g.px, py: g.py, mx: g.mx.slice(), my: g.my.slice() };
  }

  function botFor(seat, name) {
    const key = seat + ":" + name;
    if (!app.bots[key]) app.bots[key] = AH.makeBot(name, AH.botSeed(Math.floor(Math.random() * 4294967296), seat));
    return app.bots[key];
  }
  function decide() {
    const g = app.g;
    app.prev = snapshot();
    // 下方：真人 → 擊球器往滑鼠的位置走，一次決定（1/30 秒）就到（真人沒有加速度限制，只有很高的速度上限）；
    //       陪練 → 和上方一樣用規則算
    let h;
    if (humanPlays()) {
      g.human[0] = true;
      h = [(app.target.x - g.mx[0]) * g.C.decision_hz, (app.target.y - g.my[0]) * g.C.decision_hz];
    } else {
      g.human[0] = false;
      h = botFor(0, ui.bottom.value)(g, 0);
    }
    const o = botFor(1, ui.opponent.value)(g, 1);
    const noise = [Math.random(), Math.random()];
    if (app.rec) app.rec.add([h[0], o[0]], [h[1], o[1]], noise);
    const info = g.step([h[0], o[0]], [h[1], o[1]], noise);
    app.stats.decisions++;
    recordStep(info);
    if (humanPlays() && info.hit[0] && info.conceded < 0) {
      recordHit(Math.hypot(g.mvx[0], g.mvy[0]), Math.hypot(g.ux, g.uy));
    }
    if (info.conceded >= 0) {
      toast(humanPlays() ? (info.scorer === 0 ? "進球！" : "失球") : (info.scorer === 0 ? "藍方進球" : "紅方進球"));
      app.prev = snapshot(); app.trail = [];
      if (!info.done) { app.phase = "goal"; app.pauseLeft = GOAL_PAUSE; }
    } else if (info.foul >= 0) {
      toast(info.foul === 0 ? (humanPlays() ? "超過 7 秒，換對手發球" : "藍方超過 7 秒") : (humanPlays() ? "對手超過 7 秒，換你發球" : "紅方超過 7 秒"));
      app.prev = snapshot(); app.trail = [];
    }
    if (info.done) { finish(info.winner); uploadHits(); }
    updateHud();
  }

  function finish(winner) {
    const s = app.g.score;
    const head = humanPlays() ? (winner === 0 ? "你贏了！" : winner === 1 ? "對手贏了" : "平手")
      : (winner === 0 ? `藍方（${nameOf(ui.bottom.value)}）贏了` : winner === 1 ? `紅方（${nameOf(ui.opponent.value)}）贏了` : "平手");
    app.lastReplay = app.rec ? app.rec.finish() : null;
    showOverlay((app.challenge ? app.challenge.endText(winner, s) : `${head}<br>${s[0]} : ${s[1]}<br><small>按「開始」再玩一局</small>`) +
      (app.lastReplay ? `<br><button type="button" class="btn" id="btnReplay">下載這局的回放</button>` : ""));
    const b = document.getElementById("btnReplay");
    if (b) {
      b.addEventListener("pointerdown", (e) => e.stopPropagation());
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const d = new Date(), pad = (x) => String(x).padStart(2, "0");
        AH.replay.download(app.lastReplay, `回放_${d.getMonth() + 1}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.json`);
      });
    }
    app.phase = "over";
    ui.btnStart.textContent = "開始";
    if (app.challenge) app.challenge.afterEnd();
  }

  // ---------- 主迴圈 ----------
  let last = performance.now(), fpsT = last, fpsN = 0;
  function frame(now) {
    const dtReal = Math.min((now - last) / 1000, 0.25);
    last = now;
    fpsN++;
    if (now - fpsT >= 1000) { app.stats.fps = fpsN * 1000 / (now - fpsT); fpsN = 0; fpsT = now; }
    app.stats.frames++;
    if (app.phase === "goal") {
      app.pauseLeft -= dtReal * app.speed;
      if (app.pauseLeft <= 0) app.phase = "playing";
    } else if (app.phase === "playing") {
      app.acc += dtReal * app.speed;
      let n = 0;
      while (app.acc >= STEP && app.phase === "playing" && n < 200) { decide(); app.acc -= STEP; n++; }
    }
    draw(app.phase === "playing" ? Math.min(app.acc / STEP, 1) : 1);
    requestAnimationFrame(frame);
  }

  // ---------- 畫圖 ----------
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function draw(alpha) {
    const g = app.g, p = app.prev, lerp = (a, b) => a + (b - a) * alpha;
    const T = g.T, C = g.C;          // 用這一局現在的數字（「調整手感」會改）
    ctx.clearRect(0, 0, W, H);
    // 桌面
    roundRect(M, M, W - 2 * M, H - 2 * M, Math.max(14, T.corner_r * S));
    const grad = ctx.createLinearGradient(0, M, 0, H - M);
    grad.addColorStop(0, "#1c2a45"); grad.addColorStop(0.5, "#22345a"); grad.addColorStop(1, "#1c2a45");
    ctx.fillStyle = grad; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,255,255,.18)";
    ctx.beginPath(); ctx.moveTo(sx(-T.half_w), sy(0)); ctx.lineTo(sx(T.half_w), sy(0)); ctx.stroke();
    ctx.beginPath(); ctx.arc(sx(0), sy(0), 0.15 * S, 0, Math.PI * 2); ctx.stroke();
    for (const s of [-1, 1]) {        // 球門前的半圓
      ctx.beginPath(); ctx.arc(sx(0), sy(s * T.half_l), (T.goal_half_w + 0.05) * S, s > 0 ? 0 : Math.PI, s > 0 ? Math.PI : 0);
      ctx.stroke();
    }
    // 牆
    ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.strokeStyle = "#cfd8ea";
    const cr = T.corner_r;
    const cut = (x, y, dx, dy) => (Math.abs(Math.abs(x) - T.half_w) < 1e-9 && Math.abs(Math.abs(y) - T.half_l) < 1e-9)
      ? [x + dx * cr, y + dy * cr] : [x, y];                     // 牆的端點在桌角時，往牆裡縮一個圓角半徑
    for (const w of T.walls) {
      const L = Math.hypot(w[2], w[3]), ex = w[2] / L, ey = w[3] / L;
      const a = cut(w[0], w[1], ex, ey), b = cut(w[0] + w[2], w[1] + w[3], -ex, -ey);
      ctx.beginPath(); ctx.moveTo(sx(a[0]), sy(a[1])); ctx.lineTo(sx(b[0]), sy(b[1])); ctx.stroke();
    }
    if (cr > 0) for (const A of T.arcs) {                         // 圓角（畫面的 y 是反過來的）
      const a0 = A[2] > 0 ? 0 : Math.PI, a1 = A[3] > 0 ? -Math.PI / 2 : Math.PI / 2;
      let d = a1 - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d <= -Math.PI) d += 2 * Math.PI;
      ctx.beginPath(); ctx.arc(sx(A[0]), sy(A[1]), cr * S, a0, a1, d < 0); ctx.stroke();
    }
    // 球門
    ctx.lineWidth = 8;
    T.goals.forEach((gl) => {
      ctx.strokeStyle = gl[7] === 0 ? "#3b9cff" : "#ff5a6e";
      ctx.beginPath(); ctx.moveTo(sx(gl[0]), sy(gl[1])); ctx.lineTo(sx(gl[0] + gl[2]), sy(gl[1] + gl[3])); ctx.stroke();
    });
    // 球的殘影
    const bx = lerp(p.px, g.px), by = lerp(p.py, g.py);
    if (app.phase === "playing") { app.trail.push([bx, by]); if (app.trail.length > 8) app.trail.shift(); }
    app.trail.forEach((t, i) => {
      ctx.fillStyle = `rgba(244,246,251,${0.05 + i * 0.025})`;
      ctx.beginPath(); ctx.arc(sx(t[0]), sy(t[1]), C.puck_r * S * (0.5 + i * 0.06), 0, Math.PI * 2); ctx.fill();
    });
    // 擊球器
    const colors = ["#3b9cff", "#ff5a6e"];
    for (let k = 0; k < T.n_players; k++) {
      const x = sx(lerp(p.mx[k], g.mx[k])), y = sy(lerp(p.my[k], g.my[k])), r = C.mallet_r * S;
      ctx.fillStyle = colors[k]; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = colors[k]; ctx.beginPath(); ctx.arc(x, y, r * 0.35, 0, Math.PI * 2); ctx.fill();
    }
    // 球
    ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 8;
    ctx.fillStyle = "#f4f6fb"; ctx.beginPath(); ctx.arc(sx(bx), sy(by), C.puck_r * S, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    // 滑鼠／手指的位置
    if (humanPlays() && (app.phase === "playing" || app.phase === "goal")) {
      ctx.strokeStyle = "rgba(59,156,255,.6)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx(app.target.x), sy(app.target.y), 6, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // ---------- 文字 ----------
  function updateHud() {
    const g = app.g, C = g.C;
    ui.scoreYou.textContent = g.score[0];
    ui.scoreOpp.textContent = g.score[1];
    const left = Math.max(0, Math.ceil((C.time_limit - g.tick) / C.decision_hz));
    ui.clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    const ramp = C.hit_gain !== 0 || C.fric_gain !== 0;     // 越打越快：時間下面小字顯示現在的擊球力道是開局的幾倍
    ui.pace.textContent = ramp ? `球速 ×${(1 + C.hit_gain * Math.min(g.tick * C.ramp_k, 1)).toFixed(2)}` : "";
    ui.oppName.textContent = app.challenge && app.challenge.level ? `第 ${app.challenge.level} 關的 AI` : app.challenge ? "正式 AI" : nameOf(ui.opponent.value);
    ui.youName.textContent = (humanPlays() && app.player) || nameOf(ui.bottom.value);
    canvas.style.cursor = humanPlays() ? "none" : "default";
  }
  function showOverlay(html) { ui.overlayText.innerHTML = html; ui.overlay.classList.remove("hidden"); }
  function hideOverlay() { ui.overlay.classList.add("hidden"); }
  let toastTimer = null;
  function toast(text) {
    ui.toast.textContent = text; ui.toast.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => ui.toast.classList.remove("show"), 900 / app.speed);
  }

  // ---------- 輸入 ----------
  // 手指：擊球器放在手指「上方」一段距離（拉桿可調），手指才不會蓋住擊球器；滑鼠照舊對準游標
  function onPointer(e) {
    app.inputType = e.pointerType || "mouse";
    const off = app.inputType === "touch" ? tune.web.touch_offset : 0;
    app.target = toTable(e.clientX, e.clientY - off);
  }
  canvas.addEventListener("pointermove", onPointer);
  canvas.addEventListener("pointerdown", (e) => {
    onPointer(e);
    if (app.phase === "ready" || app.phase === "paused" || app.phase === "over") start();
  });
  ui.overlay.addEventListener("pointerdown", (e) => { onPointer(e); if (app.phase !== "playing") start(); });
  ui.overlay.addEventListener("pointermove", onPointer);
  ui.btnStart.addEventListener("click", start);
  ui.btnRestart.addEventListener("click", newGame);
  ui.mode.addEventListener("change", newGame);
  ui.opponent.addEventListener("change", updateHud);
  ui.bottom.addEventListener("change", () => { updateHud(); if (app.phase === "ready") setPhase("ready"); });
  window.addEventListener("keydown", (e) => {
    if (e.target && e.target.id === "player") return;      // 正在打名字：P、R、空白鍵不是快捷鍵
    if (e.key === "p" || e.key === "P" || e.key === " ") { start(); e.preventDefault(); }
    if (e.key === "r" || e.key === "R") newGame();
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden && app.phase === "playing") setPhase("paused"); });
  window.addEventListener("resize", () => { resize(); draw(1); });

  // ---------- 調整手感（實驗用）：拉桿改基本數字 → params.js 重算 → 馬上套用到這一局 ----------
  const TUNE = [
    { key: "time_scale", label: "整體速度（像慢動作，全部一起變慢）", min: 0.5, max: 1, step: 0.05, web: true },
    { key: "touch_offset", label: "手機：擊球器在手指上方多遠（像素；0 = 在手指正下方）", min: 0, max: 120, step: 5, web: true },
    { key: "puck_vmax", label: "球速安全上限", min: 2, max: 12, step: 0.5 },
    { key: "e_mallet", label: "擊球反彈", min: 0, max: 1, step: 0.05 },
    { key: "mallet_mass", label: "擊球器重量（球的幾倍；越重打得越遠）", min: 1, max: 20, step: 0.5 },
    { key: "damp_per_sec", label: "摩擦（越大球越快停）", min: 0, max: 1.5, step: 0.01 },
    { key: "e_wall", label: "撞牆反彈", min: 0.2, max: 1, step: 0.05 },
    { key: "mallet_vmax", label: "電腦擊球器最高速度", min: 0.4, max: 4, step: 0.1 },
    { key: "mallet_accel", label: "電腦擊球器加速度（越大越靈活）", min: 0.4, max: 30, step: 0.2 },
    { key: "human_vmax", label: "你的擊球器速度上限（太低會跟不上滑鼠）", min: 2, max: 15, step: 0.5 },
    { key: "hit_max", label: "越打越快：最後擊球力道是開局的幾倍（1 = 不加速）", min: 1, max: 2, step: 0.05 },
    { key: "fric_end", label: "越打越快：最後摩擦是開局的幾倍（1 = 不變）", min: 0, max: 1, step: 0.05 },
    { key: "ramp_sec", label: "越打越快：開局後幾秒加到最快", min: 60, max: 300, step: 10 },
    { key: "corner_r", label: "圓角半徑（0 = 直角；太小時球容易卡在角落）", min: 0, max: 0.25, step: 0.01 },
    { key: "goal_half_w", label: "球門寬", min: 0.1, max: 0.35, step: 0.01, show: (v) => (v * 2).toFixed(2) },
    { key: "puck_r", label: "球半徑", min: 0.02, max: 0.08, step: 0.005 },
    { key: "mallet_r", label: "擊球器半徑", min: 0.04, max: 0.15, step: 0.005 },
  ];
  const WEB_DEFAULTS = { time_scale: 1, touch_offset: 0 };   // 只影響網頁、不影響遊戲規則的設定
  const tune = { over: {}, web: Object.assign({}, WEB_DEFAULTS) };     // over：和預設不同的基本數字
  app.tune = tune;                              // 自動測試用
  const fmt = (t, v) => (t.show ? t.show(v) : String(+v.toFixed(3)));
  const tuneDefault = (t) => (t.web ? WEB_DEFAULTS[t.key] : AH.DEFAULTS[t.key]);
  function tuneValue(t) { return t.web ? tune.web[t.key] : (t.key in tune.over ? tune.over[t.key] : AH.DEFAULTS[t.key]); }
  function applyTune(save) {
    const p = Object.assign({}, AH.DEFAULTS, app.challenge ? {} : tune.over);   // 闖關一律用原本的數字，大家才公平
    AH.cur = AH.build(p);
    app.g.setData(AH.cur);
    app.timeScale = app.challenge ? 1 : tune.web.time_scale;
    app.speed = app.baseSpeed * app.timeScale;
    noteParams();
    const changed = TUNE.filter((t) => t.web ? tune.web[t.key] !== WEB_DEFAULTS[t.key] : t.key in tune.over)
      .map((t) => `${t.label.split("（")[0]} ${fmt(t, tuneValue(t))}`);
    $("tuneCode").textContent = changed.length ? "目前和原本不同的：" + changed.join("、") : "目前都是原本的數字。";
    if (tune.cleared) $("tuneCode").textContent += "（遊戲規格更新了，這台裝置之前調過的設定已自動清掉，改用新的數字。）";
    if (save) {
      try { localStorage.setItem("ah_tune", JSON.stringify({ over: tune.over, web: tune.web, spec: specKey() })); }
      catch (e) { /* 不能存也沒關係 */ }
    }
    draw(1);
  }
  function buildTuneUI() {
    const box = $("sliders");
    box.innerHTML = "";
    for (const t of TUNE) {
      const row = document.createElement("label");
      row.className = "tune-row";
      const def = tuneDefault(t);
      row.innerHTML = `<span>${t.label}：<b data-v="${t.key}"></b> <small>（原本 ${fmt(t, def)}）</small></span>`;
      const input = document.createElement("input");
      Object.assign(input, { type: "range", min: t.min, max: t.max, step: t.step, value: tuneValue(t) });
      input.dataset.key = t.key;
      input.addEventListener("input", () => {
        const v = parseFloat(input.value);
        if (t.web) tune.web[t.key] = v;
        else if (Math.abs(v - def) < 1e-12) delete tune.over[t.key];
        else tune.over[t.key] = v;
        row.querySelector("b").textContent = fmt(t, v);
        applyTune(true);
      });
      row.appendChild(input);
      row.querySelector("b").textContent = fmt(t, tuneValue(t));
      box.appendChild(row);
    }
  }
  $("btnTuneReset").addEventListener("click", () => {
    tune.over = {}; tune.web = Object.assign({}, WEB_DEFAULTS); tune.cleared = false; buildTuneUI(); applyTune(true);
  });
  // 「規格指紋」：所有可調數字的預設值；規格一改，指紋就不同
  function specKey() { return TUNE.filter((t) => !t.web).map((t) => `${t.key}=${AH.DEFAULTS[t.key]}`).join(","); }
  function loadTune() {
    if (params.get("tune") === "reset") return;
    try {
      const s = JSON.parse(localStorage.getItem("ah_tune") || "null");
      // 存的時候的預設數字和現在不同（規格改過）：舊設定是照舊規格調的，直接清掉，每台裝置（電腦、手機）都一樣
      if (s && typeof s === "object" && s.spec !== specKey()) {
        tune.cleared = true;
        localStorage.removeItem("ah_tune");
        return;
      }
      if (s && typeof s === "object") {
        for (const t of TUNE) if (!t.web && s.over && typeof s.over[t.key] === "number") tune.over[t.key] = s.over[t.key];
        for (const k in WEB_DEFAULTS) if (s.web && typeof s.web[k] === "number") tune.web[k] = s.web[k];
        if (typeof s.timeScale === "number") tune.web.time_scale = s.timeScale;   // 舊格式
      }
    } catch (e) { /* 讀不到就用原本的 */ }
  }
  // ---------- 擊球紀錄：每次你打到球，記下手速和球被打出去的速度 ----------
  const hitlog = {
    session: new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14) + "_" + Math.floor(Math.random() * 1e6),
    params: [], hits: [], uploaded: 0, error: "",
  };
  app.hitlog = hitlog;
  function noteParams() { hitlog.params.push({ t: Date.now(), params: Object.assign({}, AH.cur.params) }); }
  function recordHit(hand, puck) {
    hitlog.hits.push({ t: Date.now(), hand: +hand.toFixed(3), puck: +puck.toFixed(3), p: hitlog.params.length - 1,
                       opp: ui.opponent.value, input: app.inputType || "mouse" });
    showHitlog();
    if (hitlog.hits.length - hitlog.uploaded >= 10) uploadHits();
  }
  function showHitlog() {
    const h = hitlog.hits, n = h.length;
    if (!n) { $("hitlogText").textContent = "還沒有紀錄。"; return; }
    const ps = h.map((x) => x.puck).sort((a, b) => a - b), cap = app.g.C.puck_vmax;
    const pct = (f) => Math.round(100 * h.filter(f).length / n);
    $("hitlogText").textContent =
      `${n} 次｜球被打出去的速度：中間值 ${ps[Math.floor(n / 2)].toFixed(2)}、最快 ${ps[n - 1].toFixed(2)}｜` +
      `輕（1.5 以下）${pct((x) => x.puck < 1.5)}%、中 ${pct((x) => x.puck >= 1.5 && x.puck <= 3)}%、重（3 以上）${pct((x) => x.puck > 3)}%｜` +
      `碰到安全上限 ${pct((x) => x.puck >= cap * 0.97)}%` + (hitlog.error ? `｜${hitlog.error}` : "");
  }
  // keepalive：關掉網頁也會送完，但瀏覽器限制 64KB，超過會直接失敗（12/22 發現：超過約 80 秒的局都存不進去）→ 大的不用它
  function post(path, body) {
    return fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 50000 });
  }
  function uploadHits() {
    if (PUBLIC || !location.protocol.startsWith("http") || !hitlog.hits.length) return;   // 直接雙擊 html 時只在畫面上顯示
    const body = JSON.stringify({ session: hitlog.session, ua: navigator.userAgent, params: hitlog.params, hits: hitlog.hits });
    hitlog.uploaded = hitlog.hits.length;
    post("hitlog", body)
      .then((r) => { hitlog.error = r.ok ? "" : `存檔失敗（${r.status}）`; showHitlog(); })
      .catch(() => { hitlog.error = "存檔失敗（連不到電腦）"; showHitlog(); });
  }
  window.addEventListener("pagehide", uploadHits);
  app.uploadHits = uploadHits;

  // ---------- 整局紀錄：真人每一局、每一步（1/30 秒）的位置，校正「模擬真人」用 ----------
  // 位置都乘 1000 存成整數（毫米），一局 5 分鐘大約 300KB。只記真人在下方玩的局。
  const gamelog = { cur: null, n: 0, done: [], error: "" };
  app.gamelog = gamelog;
  const mm = (v) => Math.round(v * 1000);
  function recordStep(info) {
    const g = app.g;
    if (!humanPlays()) { closeGameLog(false); return; }
    if (!gamelog.cur) {
      gamelog.n++;
      gamelog.cur = {
        session: hitlog.session, idx: gamelog.n, t0: Date.now(), opp: ui.opponent.value, opp_changed: false,
        player: app.player, level: app.challenge ? app.challenge.level : null,   // 誰打的、第幾關（不是闖關 = null）
        test: !!(app.challenge && app.challenge.test),        // 組員測試（驗收 2）的局：只有這些算數
        mode: parseInt(ui.mode.value, 10), hz: g.C.decision_hz, time_scale: app.timeScale,
        params: Object.assign({}, AH.cur.params), ua: navigator.userAgent, input: {},
        steps: { mx: [], my: [], tx: [], ty: [], px: [], py: [] }, hits: [], goals: [], fouls: [],
      };
    }
    const c = gamelog.cur, s = c.steps, k = s.mx.length;
    if (ui.opponent.value !== c.opp) c.opp_changed = true;
    const inp = app.inputType || "mouse";
    c.input[inp] = (c.input[inp] || 0) + 1;
    s.mx.push(mm(g.mx[0])); s.my.push(mm(g.my[0]));
    s.tx.push(mm(app.target.x)); s.ty.push(mm(app.target.y));
    s.px.push(mm(g.px)); s.py.push(mm(g.py));
    if (info.hit[0] && info.conceded < 0) c.hits.push(k);
    if (info.conceded >= 0) c.goals.push([k, info.scorer]);
    else if (info.foul >= 0) c.fouls.push([k, info.foul]);
    if (info.done) closeGameLog(true, info.winner);
  }
  function closeGameLog(finished, winner) {
    const c = gamelog.cur;
    if (!c) return;
    gamelog.cur = null;
    if (c.steps.mx.length < 30) return;                       // 不到 1 秒：不算一局
    c.finished = finished; c.winner = finished ? winner : null;
    c.score = app.g.score.slice(); c.t1 = Date.now();
    gamelog.done.push({ idx: c.idx, finished, winner: c.winner, score: c.score, opp: c.opp });
    showGamelog();
    uploadGame(c);
  }
  function showGamelog() {
    const d = gamelog.done.filter((x) => x.finished);
    const w = d.filter((x) => x.winner === 0).length, l = d.filter((x) => x.winner === 1).length;
    $("gamelogText").textContent = d.length
      ? `打完 ${d.length} 局：你贏 ${w}、輸 ${l}${d.length - w - l ? `、平手 ${d.length - w - l}` : ""}｜` +
        "每局比數 " + d.map((x) => `${x.score[0]}:${x.score[1]}`).join("、") + (gamelog.error ? `｜${gamelog.error}` : "")
      : "還沒有打完的局。" + (gamelog.error ? `｜${gamelog.error}` : "");
  }
  // 公開網站（tools/build_site.py 產生的版本會設 AH_PUBLIC）沒有電腦可以收紀錄：什麼都不傳出去。
  // 只有組員測試的局留在這台裝置，由本人按「傳送測試結果」。
  const PUBLIC = !!window.AH_PUBLIC, kept = new Map();
  function keepGame(c) {
    if (!c.test) return;
    const key = PENDING + c.session + "_" + c.idx, body = JSON.stringify(c);
    kept.set(key, body);
    try { localStorage.setItem(key, body); } catch (e) {        // 裝置空間不夠：至少留下比數
      const none = { mx: [], my: [], tx: [], ty: [], px: [], py: [] };
      try { localStorage.setItem(key, JSON.stringify(Object.assign({}, c, { steps: none, hits: [] }))); } catch (e2) { /* 還有 kept */ }
    }
    if (gamelog.onSaved) gamelog.onSaved(c);
    if (gamelog.onChange) gamelog.onChange();
  }
  gamelog.keptGames = () => {                                    // 這台裝置上留著的局（完整的優先）
    const all = new Map();
    for (const k of pendingKeys()) all.set(k, localStorage.getItem(k));
    for (const [k, v] of kept) all.set(k, v);
    return [...all.keys()].sort().map((k) => JSON.parse(all.get(k)));
  };
  function uploadGame(c) {
    if (PUBLIC) { keepGame(c); return; }
    if (!location.protocol.startsWith("http")) return;        // 直接雙擊 html 時只在畫面上顯示
    // 先留一份在這台裝置，電腦說收到了才刪：網路斷掉、網頁被關掉時，下次連上再補傳（檔名一樣，重複傳不會多一局）
    const key = PENDING + c.session + "_" + c.idx, body = JSON.stringify(c);
    try { localStorage.setItem(key, body); } catch (e) { /* 存不下就只靠這次傳 */ }
    sendGame(key, body);
  }
  const PENDING = "ah_game:";
  function pendingKeys() {
    try { return Object.keys(localStorage).filter((k) => k.startsWith(PENDING)); } catch (e) { return []; }
  }
  function sendGame(key, body) {
    return post("gamelog", body).then((r) => {
      if (!r.ok) throw new Error(`整局紀錄存檔失敗（${r.status}）`);
      try { localStorage.removeItem(key); } catch (e) { /* 沒關係，重複傳會蓋掉同一個檔 */ }
      gamelog.error = "";
      if (gamelog.onSaved) gamelog.onSaved(JSON.parse(body));
    }).catch((e) => {
      gamelog.error = String(e.message).startsWith("整局") ? e.message : "整局紀錄存檔失敗（連不到電腦）";
    }).then(() => { showGamelog(); if (gamelog.onChange) gamelog.onChange(); });
  }
  function resend() {
    if (PUBLIC || !location.protocol.startsWith("http")) return;
    for (const k of pendingKeys()) { const body = localStorage.getItem(k); if (body) sendGame(k, body); }
  }
  gamelog.pending = () => (PUBLIC ? 0 : pendingKeys().length);
  gamelog.resend = resend;
  window.addEventListener("load", resend);
  setInterval(resend, 10000);
  window.addEventListener("pagehide", () => closeGameLog(false));

  app.tune = tune;
  app.applyTune = applyTune;

  app.start = start;
  app.toScreen = (x, y) => {   // 桌面座標 → 視窗座標（自動測試用）
    const r = canvas.getBoundingClientRect();
    return [r.left + sx(x), r.top + sy(y)];
  };
  app.restart = newGame;
  app.ui = ui;
  app.updateHud = updateHud;
  resize();
  loadTune();
  AH.cur = AH.build(Object.assign({}, AH.DEFAULTS, tune.over));
  newGame();
  buildTuneUI();
  applyTune(false);
  requestAnimationFrame(frame);
})();
