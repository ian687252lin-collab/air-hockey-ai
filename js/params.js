// 從「基本數字」算出遊戲和規則對手要用的全部數字（網頁「調整手感」拉桿用）。
// 公式是 src/table.py 的 make_config、make_1v1 和 src/bots.py 的 bot_params 逐行翻譯；
// 自動測試檢查：用預設基本數字算出來的結果，和 Python 匯出的 AH_DATA 每一位都相同。
(function () {
  "use strict";
  const ZONE_PASSES = 2, WALL_PASSES = 2;   // 和 src/table.py 相同

  function makeConfig(p) {
    const hz = p.decision_hz * p.substeps;
    return {
      dt: 1.0 / hz, sub_hz: hz, substeps: p.substeps, damp: 1.0 - p.damp_per_sec / hz,
      puck_r: p.puck_r, puck_r2: p.puck_r * p.puck_r, mallet_r: p.mallet_r,
      rsum: p.puck_r + p.mallet_r, rsum2: (p.puck_r + p.mallet_r) * (p.puck_r + p.mallet_r),
      mallet_vmax: p.mallet_vmax, mallet_vmax2: p.mallet_vmax * p.mallet_vmax,
      acc: p.mallet_accel / hz, acc2: (p.mallet_accel / hz) * (p.mallet_accel / hz),
      human_vmax: p.human_vmax, human_vmax2: p.human_vmax * p.human_vmax,
      human_acc: p.human_accel / hz, human_acc2: (p.human_accel / hz) * (p.human_accel / hz),
      puck_vmax: p.puck_vmax, puck_vmax2: p.puck_vmax * p.puck_vmax,
      c_mallet: (1.0 + p.e_mallet) * p.mallet_mass / (p.mallet_mass + 1.0), c_wall: 1.0 + p.e_wall, goal_target: p.goal_target,
      time_limit: p.time_limit_sec * p.decision_hz, stall_limit: p.stall_sec * p.decision_hz,
      zone_passes: ZONE_PASSES, wall_passes: WALL_PASSES, decision_hz: p.decision_hz,
      damp_rate: p.damp_per_sec / hz, ramp_k: 1.0 / (p.ramp_sec * p.decision_hz), hit_gain: p.hit_max - 1.0, fric_gain: p.fric_end - 1.0,
    };
  }

  function seg(ax, ay, bx, by, inward) {
    const dx = bx - ax, dy = by - ay;
    return [ax, ay, dx, dy, 1.0 / (dx * dx + dy * dy), inward[0], inward[1]];
  }
  const BIG = 1e9;
  function wall(ax, ay, bx, by, inward, t0, t1) { return seg(ax, ay, bx, by, inward).concat([t0, t1]); }

  function make1v1(goalHalfW, malletR, cornerR) {
    const w = 0.5, l = 1.0, g = goalHalfW, r = malletR, cr = cornerR;
    const arcs = [];
    for (const sy of [-1.0, 1.0]) for (const sx of [-1.0, 1.0]) arcs.push([sx * (w - cr), sy * (l - cr), sx, sy]);
    const zoneArcs = [-1.0, 1.0].map((side) => arcs.filter((a) => a[3] === side && cr > r).map((a) => a.concat([cr - r])));
    return {
      name: "1v1", n_players: 2,
      walls: [
        wall(-w, -l, -w, l, [1.0, 0.0], -BIG, BIG), wall(w, -l, w, l, [-1.0, 0.0], -BIG, BIG),
        wall(-w, -l, -g, -l, [0.0, 1.0], -BIG, 1.0), wall(g, -l, w, -l, [0.0, 1.0], 0.0, BIG),
        wall(-w, l, -g, l, [0.0, -1.0], -BIG, 1.0), wall(g, l, w, l, [0.0, -1.0], 0.0, BIG),
      ],
      posts: [[-g, -l], [g, -l], [-g, l], [g, l]],
      goals: [seg(-g, -l, g, -l, [0.0, 1.0]).concat([0, 1]), seg(-g, l, g, l, [0.0, -1.0]).concat([1, 0])],
      zones: [
        [[-1.0, 0.0, w - r], [1.0, 0.0, w - r], [0.0, -1.0, l - r], [0.0, 1.0, -r]],
        [[-1.0, 0.0, w - r], [1.0, 0.0, w - r], [0.0, 1.0, l - r], [0.0, -1.0, -r]],
      ],
      arcs, zone_arcs: zoneArcs,
      regions: [[[0.0, 1.0, 0.0]], [[0.0, -1.0, 0.0]]],
      home: [[0.0, -0.85 * l], [0.0, 0.85 * l]],
      serve: [[0.0, -0.35], [0.0, 0.35]],
      serve_range: [[0.3, 0.1], [0.3, 0.1]],
      foul_server: [1, 0],
      default_normal: [[0.0, 1.0], [0.0, -1.0]],
      own_goal: [[0.0, -l], [0.0, l]],
      opp_goal: [[0.0, l], [0.0, -l]],
      forward: [[0.0, 1.0], [0.0, -1.0]],
      half_w: w, half_l: l, goal_half_w: g, corner_r: cr,
    };
  }

  function botParams(cfg, table) {
    const W = table.half_w - cfg.puck_r;
    const gx = table.goal_half_w - cfg.puck_r - 0.01;
    return {
      gain: cfg.decision_hz, vmax: cfg.mallet_vmax, brake: 2.0 * 0.8 * cfg.acc * cfg.sub_hz,
      eps: 1e-9, L: table.half_l,
      s_ydef: -0.80, s_coming: -0.05, s_fast: -0.22 * cfg.puck_vmax, s_lead: 0.05, s_back: cfg.rsum + 0.01,
      s_align: 0.03, s_side: cfg.rsum + 0.03, s_retreat: 0.12, s_xlim: table.goal_half_w + 0.1,
      s_shadow: 0.4, s_targets: [-gx, gx, -2.0 * W, 2.0 * W], s_far: 10.0,
      fold_w: W, fold_p: 4.0 * W, fold_2w: 2.0 * W,
      ylim: table.half_l - cfg.puck_r,
      lv: Object.fromEntries(Object.keys(LEVELS).map((k) => [k, level(cfg, LEVELS[k])])),
    };
  }
  // 等級的基本數字（src/bots.py 的 LEVELS、_level）
  const LEVELS = {
    weak: { react: 0.3, pred: 0.0, aim: 0.3, dfn: 0.1, spd: 0.7, hold: 0.5, vlo: 0.0, vhi: 0.0, human: 0.0 },
    medium: { react: 0.2, pred: 1.0, aim: 0.15, dfn: 0.05, spd: 1.0, hold: 0.5, vlo: 0.0, vhi: 0.0, human: 0.0 },
    human: { react: 0.2, pred: 1.0, aim: 0.15, dfn: 0.05, spd: 1.0, hold: 0.5, vlo: 1.0, vhi: 4.5, human: 1.0 },
    // 風格陪練（鐵桶、猛攻、反彈），說明看 src/bots.py
    turtle: { react: 0.2, pred: 1.0, aim: 0.15, dfn: 0.05, spd: 1.0, hold: 0.5, vlo: 0.0, vhi: 0.0, human: 0.0,
      ydef: -0.90, fast: 0.10, calm: 1.2, tsel: [0, 1], shadow: 0.25 },
    rush: { react: 0.2, pred: 1.0, aim: 0.15, dfn: 0.05, spd: 1.0, hold: 0.5, vlo: 0.0, vhi: 0.0, human: 0.0,
      ydef: -0.55, fast: 100.0, shadow: 0.6 },
    bank: { react: 0.2, pred: 1.0, aim: 0.15, dfn: 0.05, spd: 1.0, hold: 0.5, vlo: 0.0, vhi: 0.0, human: 0.0,
      tsel: [2, 3] },
  };
  const STYLE_DEFAULT = { ydef: -0.80, fast: 0.22, calm: 0.0, tsel: [0, 1, 2, 3], shadow: 0.4 };
  function level(cfg, v0) {
    const v = Object.assign({}, STYLE_DEFAULT, v0);
    const hz = cfg.decision_hz;
    const delay = Math.floor(v.react * hz + 0.5);
    return {
      ydef: v.ydef, fast: -v.fast * cfg.puck_vmax, calm2: v.calm > 0 ? v.calm * v.calm : 1e18,
      tsel: v.tsel.slice(), shadow: v.shadow,
      delay, pt: delay / hz * v.pred, aim: v.aim, dfn: v.dfn, spd: v.spd, q: 1.0 / (v.hold * hz),
      vlo: v.vhi > 0 ? v.vlo : cfg.mallet_vmax, vhi: v.vhi > 0 ? v.vhi : cfg.mallet_vmax,
      brake: v.human > 0 ? 1e9 : 2.0 * 0.8 * cfg.acc * cfg.sub_hz,
    };
  }

  // 基本數字 → { table（含 cfg）, bot }
  function build(p) {
    const cfg = makeConfig(p);
    const table = make1v1(p.goal_half_w, p.mallet_r, p.corner_r);
    table.cfg = cfg;
    return { params: Object.assign({}, p), table, bot: botParams(cfg, table) };
  }

  // 兩份資料逐項比對（數字要每一位都相同，連 0 和 -0 都要一樣）；回傳不同的地方
  function diff(a, b, path, out) {
    path = path || ""; out = out || [];
    if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} ≠ ${b}`); }
    else if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) out.push(`${path}: 長度 ${a.length} ≠ ${b.length}`);
      else a.forEach((x, i) => diff(x, b[i], `${path}[${i}]`, out));
    } else if (a && b && typeof a === "object" && typeof b === "object") {
      const keys = new Set(Object.keys(a).concat(Object.keys(b)));
      keys.forEach((k) => (k in a && k in b) ? diff(a[k], b[k], `${path}.${k}`, out) : out.push(`${path}.${k}: 只有一邊有`));
    } else if (a !== b) out.push(`${path}: ${a} ≠ ${b}`);
    return out;
  }

  window.AH = window.AH || {};
  window.AH.DEFAULTS = Object.assign({}, window.AH_DATA.params);
  window.AH.build = build;
  window.AH.diffData = diff;
  window.AH.cur = { params: window.AH.DEFAULTS, table: window.AH_DATA.table, bot: window.AH_DATA.bot };
})();
