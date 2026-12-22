// 回放：錄影器（網頁打完一局可以下載）和重播（回放頁、一致性測試用）。src/replay.py 的網頁版，檔案格式相同。
(function () {
  "use strict";
  const FORMAT = "桌上曲棍球回放";
  const FIELDS = ["px", "py", "ux", "uy", "mx", "my", "mvx", "mvy", "score", "tick", "stall_k", "stall_n", "human"];

  function snap(g) {
    const o = {};
    for (const f of FIELDS) { const v = g[f]; o[f] = Array.isArray(v) ? v.map((x) => (typeof x === "boolean" ? x : x)) : v; }
    return o;
  }

  // players：[下方名稱, 上方名稱]
  function makeRecorder(g, players) {
    const rec = { format: FORMAT, version: 1, params: Object.assign({}, g.data.params || AH.DEFAULTS),
                  goal_target: g.goalTarget, players, init: snap(g), steps: [] };
    return {
      add(vx, vy, noise) {
        rec.steps.push([vx[0], vy[0], vx[1], vy[1], noise[0], noise[1], g.human[0] ? 1 : 0, g.human[1] ? 1 : 0]);
      },
      finish() {
        rec.final = { score: g.score.slice(), tick: g.tick, hash: AH.fnvUpdate(AH.FNV_OFFSET, g.hashWords()) };
        return rec;
      },
      data: rec,
    };
  }

  function newGame(rep) {
    const data = AH.build ? AH.build(rep.params) : AH.cur;
    const g = new AH.Game(rep.goal_target, data);
    for (const f of FIELDS) { const v = rep.init[f]; g[f] = Array.isArray(v) ? v.map((x) => (f === "human" ? !!x : x)) : v; }
    return g;
  }

  // 照回放重播；onStep(g, info, i) 每一步之後呼叫
  function run(rep, onStep) {
    const g = newGame(rep);
    rep.steps.forEach((s, i) => {
      g.human[0] = !!s[6]; g.human[1] = !!s[7];
      const info = g.step([s[0], s[2]], [s[1], s[3]], [s[4], s[5]]);
      if (onStep) onStep(g, info, i);
    });
    return g;
  }

  function download(rep, name) {
    const blob = new Blob([JSON.stringify(rep)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  window.AH = window.AH || {};
  window.AH.replay = { FORMAT, makeRecorder, run, newGame, download };
})();
