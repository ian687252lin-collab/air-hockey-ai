// AI 的網路在網頁上出手：src/policy.py 的 ref_forward 逐行照翻（64 位元、固定加總順序、隱藏層 ReLU），
// 一致性測試鎖住兩邊每一位都相同。模型在 web/js/models.js（window.AH_MODELS）。
(function () {
  "use strict";

  // obs：長度 obs_dim（32、36 或 47）的陣列；回傳 [a0, a1]
  function forward(weights, obs) {
    let x = obs;
    const L = weights.layers;
    for (let li = 0; li < L.length; li++) {
      const W = L[li][0], b = L[li][1];
      const y = new Array(b.length);
      for (let o = 0; o < b.length; o++) {
        let s = b[o];
        const row = W[o];
        for (let i = 0; i < row.length; i++) s = s + x[i] * row[i];
        y[o] = (li + 1 < L.length) ? (s > 0.0 ? s : 0.0) : s;
      }
      x = y;
    }
    return x;
  }

  // 把模型包成陪練：f(g, k) -> 想要的速度。delay：反應延遲（幾次決定；不給用模型設定，再沒有用 0.2 秒）
  function makeAIBot(name, delay) {
    const m = (window.AH_MODELS || {})[name];
    if (!m) throw new Error("沒有這個 AI 模型：" + name);
    const d = delay !== undefined ? delay : (m.delay !== undefined ? m.delay : AH.agent.DELAY);
    if (m.weights.q) return AH.qtable.makeBot(m.weights, d);      // Q 表對照組（web/js/qtable.js）
    // 權重的輸入數量決定眼睛（src/policy.py 的 eye_mode）：32 原本、36 重新走到現在、47 完整新版
    const od = m.weights.obs_dim === undefined ? AH.agent.OBS_DIM : m.weights.obs_dim;
    const modes = {};
    modes[AH.agent.OBS_DIM] = "base"; modes[AH.agent.OBS_DIM_REPLAY] = "replay"; modes[AH.agent.OBS_DIM_FULL] = "full";
    const replay = modes[od];
    if (!replay) throw new Error("不認得的輸入數量：" + od);
    const eyes = {};
    return function (g, k) {
      if (!eyes[k]) eyes[k] = AH.agent.makeEyes(k, d, replay);
      const e = eyes[k];
      const a = forward(m.weights, e.see(g));
      const v = AH.agent.contToVel(a[0], a[1], k, g);
      e.act(v[0], v[1]);
      return v;
    };
  }

  // 把模型加進網頁的對手選單（有 #bottom、#opponent 的頁面才做）
  function addOptions() {
    const models = window.AH_MODELS || {};
    for (const id of ["bottom", "opponent"]) {
      const sel = document.getElementById(id);
      if (!sel) continue;
      let group = null;                       // 闖關的 AI（web/js/levels.js）收在同一組
      for (const [name, m] of Object.entries(models)) {
        if (name.startsWith("__")) continue;
        const opt = document.createElement("option");
        opt.value = "ai:" + name;
        opt.textContent = m.title || ("AI：" + name);
        if (!m.level) { sel.appendChild(opt); continue; }
        if (!group) { group = document.createElement("optgroup"); group.label = "闖關的 AI（練到不同時間）"; }
        group.appendChild(opt);
      }
      if (group) sel.appendChild(group);
    }
  }
  addOptions();   // 這支程式放在選單後面、app.js 前面：選單已經在了，app.js 讀網址參數時 AI 選項也已經在了

  window.AH = window.AH || {};
  window.AH.nn = { forward, makeAIBot };
})();
