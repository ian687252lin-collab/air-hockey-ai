// 回放頁：載入回放檔，先用同一份物理把每一步重算一次存起來，再自由前後播放。
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const cv = $("cv"), ctx = cv.getContext("2d");
  const V = { rep: null, frames: [], goals: [], i: 0, playing: false, acc: 0, last: 0, T: null, C: null };

  function load(rep) {
    if (!rep || rep.format !== AH.replay.FORMAT) { $("info").textContent = "這不是桌上曲棍球的回放檔。"; return; }
    V.rep = rep; V.frames = []; V.goals = [];
    const g0 = AH.replay.newGame(rep);
    V.T = g0.T; V.C = g0.C;
    V.frames.push(frame(g0, null));
    const g = AH.replay.run(rep, (g, info, i) => {
      V.frames.push(frame(g, info));
      if (info.conceded >= 0) V.goals.push({ i: i + 1, scorer: info.scorer, score: g.score.slice() });
    });
    const ok = rep.final && g.score[0] === rep.final.score[0] && g.score[1] === rep.final.score[1] &&
      AH.fnvUpdate(AH.FNV_OFFSET, g.hashWords()) === rep.final.hash;
    const p = rep.players || ["下方", "上方"];
    $("info").innerHTML = `<b>${p[0]}</b>（藍，下方）對 <b>${p[1]}</b>（紅，上方）<br>` +
      `最後比分 ${g.score[0]} : ${g.score[1]}，共 ${rep.steps.length} 步（${(rep.steps.length / 30).toFixed(0)} 秒）<br>` +
      (ok ? "核對通過：重算結果和記錄完全相同" : "<span style='color:#c33'>注意：重算結果和記錄不同（可能是中途調過手感）</span>");
    $("goals").innerHTML = V.goals.map((gl, k) =>
      `<li data-i="${gl.i}">${(gl.i / 30).toFixed(1)} 秒　${gl.scorer === 0 ? p[0] : p[1]}進球　${gl.score[0]} : ${gl.score[1]}</li>`).join("");
    for (const li of $("goals").children) li.addEventListener("click", () => seek(Math.max(0, +li.dataset.i - 45)));
    $("seek").max = V.frames.length - 1;
    seek(0);
  }

  function frame(g, info) {
    return { px: g.px, py: g.py, mx: g.mx.slice(), my: g.my.slice(), score: g.score.slice(), tick: g.tick,
             hit: info ? info.hit.slice() : [false, false], goal: info ? info.conceded >= 0 : false };
  }

  function seek(i) { V.i = Math.max(0, Math.min(V.frames.length - 1, i)); $("seek").value = V.i; draw(); }

  function draw() {
    const W = cv.width, H = cv.height, T = V.T;
    ctx.clearRect(0, 0, W, H);
    if (!T) return;
    const hw = T.half_w, hl = T.half_l, S = Math.min((W - 20) / (2 * hw), (H - 40) / (2 * hl));
    const X = (x) => W / 2 + x * S, Y = (y) => H / 2 - y * S;
    // 桌子（圓角）
    const r = T.corner_r * S;
    ctx.fillStyle = "#eef3f8"; ctx.strokeStyle = "#33475b"; ctx.lineWidth = 3;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(X(-hw), Y(hl), 2 * hw * S, 2 * hl * S, r); else ctx.rect(X(-hw), Y(hl), 2 * hw * S, 2 * hl * S);
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "#9aa8b6"; ctx.lineWidth = 1; ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.moveTo(X(-hw), Y(0)); ctx.lineTo(X(hw), Y(0)); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = "#d1495b"; ctx.lineWidth = 6;
    for (const y of [-hl, hl]) { ctx.beginPath(); ctx.moveTo(X(-T.goal_half_w), Y(y)); ctx.lineTo(X(T.goal_half_w), Y(y)); ctx.stroke(); }
    const f = V.frames[V.i];
    if (!f) return;
    if ($("trail").checked) {
      ctx.strokeStyle = "#0004"; ctx.lineWidth = 2; ctx.beginPath();
      for (let k = Math.max(0, V.i - 30); k <= V.i; k++) {
        const q = V.frames[k];
        if (k > 0 && V.frames[k].goal) break;
        if (k === Math.max(0, V.i - 30)) ctx.moveTo(X(q.px), Y(q.py)); else ctx.lineTo(X(q.px), Y(q.py));
      }
      ctx.stroke();
    }
    const colors = ["#2e86ab", "#d1495b"];
    for (let k = 0; k < 2; k++) {
      ctx.fillStyle = colors[k]; ctx.beginPath(); ctx.arc(X(f.mx[k]), Y(f.my[k]), V.C.mallet_r * S, 0, 7); ctx.fill();
      if (f.hit[k]) { ctx.strokeStyle = "#f5b700"; ctx.lineWidth = 4; ctx.stroke(); }
    }
    ctx.fillStyle = "#222"; ctx.beginPath(); ctx.arc(X(f.px), Y(f.py), V.C.puck_r * S, 0, 7); ctx.fill();
    ctx.fillStyle = "#1f2d3d"; ctx.font = "16px sans-serif";
    ctx.fillText(`${f.score[0]} : ${f.score[1]}　${(f.tick / 30).toFixed(1)} 秒`, 10, 18);
    if (f.goal) { ctx.fillStyle = "#d1495b"; ctx.font = "bold 28px sans-serif"; ctx.fillText("進球！", W / 2 - 40, H / 2); }
  }

  function loop(t) {
    const dt = V.last ? (t - V.last) / 1000 : 0;
    V.last = t;
    if (V.playing && V.rep) {
      V.acc += dt * 30 * parseFloat($("speed").value);
      while (V.acc >= 1) { V.acc -= 1; if (V.i < V.frames.length - 1) seek(V.i + 1); else { setPlay(false); break; } }
    }
    requestAnimationFrame(loop);
  }
  function setPlay(p) { V.playing = p; $("b_play").textContent = p ? "⏸ 暫停" : "▶ 播放"; }
  const goalNext = (d) => {
    const list = V.goals.map((g) => g.i);
    const tgt = d > 0 ? list.find((i) => i > V.i) : [...list].reverse().find((i) => i < V.i - 1);
    if (tgt !== undefined) seek(d > 0 ? tgt : tgt);
  };

  $("open").onclick = () => $("file").click();
  $("file").onchange = (e) => e.target.files[0] && readFile(e.target.files[0]);
  function readFile(file) { const r = new FileReader(); r.onload = () => { try { load(JSON.parse(r.result)); } catch (err) { $("info").textContent = "讀不懂這個檔案：" + err.message; } }; r.readAsText(file); }
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]); });
  $("b_play").onclick = () => setPlay(!V.playing);
  $("b_prev").onclick = () => { setPlay(false); seek(V.i - 1); };
  $("b_next").onclick = () => { setPlay(false); seek(V.i + 1); };
  $("b_start").onclick = () => seek(0);
  $("b_end").onclick = () => seek(V.frames.length - 1);
  $("b_pgoal").onclick = () => goalNext(-1);
  $("b_ngoal").onclick = () => goalNext(1);
  $("seek").oninput = (e) => seek(+e.target.value);
  $("trail").onchange = draw;
  document.addEventListener("keydown", (e) => {
    if (e.key === " ") { e.preventDefault(); setPlay(!V.playing); }
    else if (e.key === "ArrowLeft") seek(V.i - 1);
    else if (e.key === "ArrowRight") seek(V.i + 1);
    else if (e.key === "[") goalNext(-1);
    else if (e.key === "]") goalNext(1);
    else if (e.key === "Home") seek(0);
    else if (e.key === "End") seek(V.frames.length - 1);
  });
  window.replayView = { load, seek, V };
  requestAnimationFrame(loop);
})();
