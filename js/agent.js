// AI 的眼睛和手：src/agent.py 逐行照翻（說明看那裡）。一致性測試（web/tests/parity.js）鎖住兩邊每一位都相同。
(function () {
  "use strict";
  const A = window.AH_DATA.agent;

  // 動作編號 → 想要的速度（世界座標）
  function actionToVel(a, k, g) {
    if (a <= 0) return [0.0, 0.0];
    const i = a - 1, d = i % A.dirs.length, s = Math.floor(i / A.dirs.length);
    const sgn = g.T.forward[k][1];
    const v = A.speeds[s] * g.C.mallet_vmax;
    return [A.dirs[d][0] * v * sgn, A.dirs[d][1] * v * sgn];
  }

  // 連續動作 → 想要的速度（世界座標）；長度超過 1 就照比例縮回
  function contToVel(a0, a1, k, g) {
    const n2 = a0 * a0 + a1 * a1;
    const s = n2 > 1.0 ? 1.0 / Math.sqrt(n2) : 1.0;
    const v = g.C.mallet_vmax * g.T.forward[k][1];
    return [a0 * s * v, a1 * s * v];
  }

  function fold(x, W) {
    const p = 4.0 * W;
    let z = x + W;
    z = z - p * Math.floor(z / p);
    if (z > 2.0 * W) z = p - z;
    return z - W;
  }

  function snap(g, k) {
    const o = 1 - k;
    return [g.px, g.py, g.ux, g.uy, g.mx[o], g.my[o], g.mvx[o], g.mvy[o]];
  }

  function features(g, k, seen) {
    const C = g.C, T = g.T;
    const s = T.forward[k][1];
    const W = T.half_w - C.puck_r, L = T.half_l, vm = C.mallet_vmax;
    const px = seen[0] * s, py = seen[1] * s, ux = seen[2] * s, uy = seen[3] * s;
    const ox = seen[4] * s, oy = seen[5] * s, ovx = seen[6] * s, ovy = seen[7] * s;
    const mx = g.mx[k] * s, my = g.my[k] * s, mvx = g.mvx[k] * s, mvy = g.mvy[k] * s;
    const f = [px * 2.0, py, ux * 0.25, uy * 0.25,
      mx * 2.0, my, mvx / vm, mvy / vm,
      ox * 2.0, oy, ovx / vm, ovy / vm,
      (px - mx) * 2.0, py - my, (px - ox) * 2.0, py - oy,
      Math.sqrt(ux * ux + uy * uy) * 0.25];
    const eps = 1e-6, gw = T.goal_half_w, TC = A.t_cap, RC = A.reach_cap;
    const come = uy < -eps;
    let t1 = come ? (py + L) / (-uy) : TC;
    t1 = Math.min(Math.max(t1, 0.0), TC);
    const x1 = come ? fold(px + ux * t1, W) : 0.0;
    f.push(come ? 1.0 : 0.0, t1 / TC, x1 * 2.0, (come && Math.abs(x1) < gw) ? 1.0 : 0.0);
    const go = uy > eps;
    let t2 = go ? (L - py) / uy : TC;
    t2 = Math.min(Math.max(t2, 0.0), TC);
    const x2 = go ? fold(px + ux * t2, W) : 0.0;
    f.push(go ? 1.0 : 0.0, t2 / TC, x2 * 2.0, (go && Math.abs(x2) < gw) ? 1.0 : 0.0);
    const dx = px - mx, dy = py - my;
    const tme = Math.min(Math.sqrt(dx * dx + dy * dy) / vm, RC);
    const ex = px - ox, ey = py - oy;
    const top = Math.min(Math.sqrt(ex * ex + ey * ey) / vm, RC);
    f.push(tme / RC, (top - tme) / RC);
    const st = g.stall_n / C.stall_limit;
    f.push(g.tick / C.time_limit, Math.min(g.tick * C.ramp_k, 1.0),
      g.score[k] / g.goalTarget, g.score[1 - k] / g.goalTarget,
      g.stall_k === k ? st : -st);
    return f;
  }

  // 誰先搶到球（自己的視角的數字）：回傳 [最早趕得上的時間, 那時球的 x, y]
  function intercept(px, py, ux, uy, mx, my, vm, rsum, W, ylim) {
    let bt = A.icpt_none, bx_ = 0.0, by_ = 0.0, found = false;
    for (let i = 0; i <= A.icpt_n; i++) {
      const t = i * A.icpt_dt;
      const bx = fold(px + ux * t, W);
      const by = Math.min(Math.max(py + uy * t, -ylim), ylim);
      const dx = bx - mx, dy = by - my;
      const ok = (Math.sqrt(dx * dx + dy * dy) <= vm * t + rsum) && !found;
      if (ok) bt = t;
      if (ok || !found) { bx_ = bx; by_ = by; }
      found = found || ok;
    }
    return [bt, bx_, by_];
  }

  // 完整新版眼睛的 36～46 號（src/agent.py 的 geometry）
  function geometry(g, k, seen, hit) {
    const C = g.C, T = g.T;
    const s = T.forward[k][1];
    const W = T.half_w - C.puck_r, L = T.half_l, ylim = T.half_l - C.puck_r, vm = C.mallet_vmax;
    const px = seen[0] * s, py = seen[1] * s, ux = seen[2] * s, uy = seen[3] * s;
    const ox = seen[4] * s, oy = seen[5] * s;
    const mx = g.mx[k] * s, my = g.my[k] * s;
    const f = [];
    for (const [ax, ay] of [[mx, my], [ox, oy]]) {
      const r = intercept(px, py, ux, uy, ax, ay, vm, C.rsum, W, ylim);
      f.push(r[0], r[1] * 2.0, r[2]);
    }
    const gx = T.goal_half_w - C.puck_r - 0.01;
    const den = Math.max(L - py, 1e-6);
    for (const tx of [-gx, gx, -2.0 * W, 2.0 * W]) {
      const xu = px + (tx - px) * ((oy - py) / den);
      const clear = oy > py ? Math.abs(fold(xu, W) - ox) : A.lane_cap;
      f.push(Math.min(clear, A.lane_cap) * 2.0);
    }
    f.push(hit ? 1.0 : 0.0);
    return f;
  }

  // 延遲以前看到的球（自己的視角，和觀察 0～3 同樣的縮放）
  function staleBall(g, k, st) {
    const s = g.T.forward[k][1];
    return [st.px * s * 2.0, st.py * s, st.ux * s * 0.25, st.uy * s * 0.25];
  }

  const FIELDS = ["px", "py", "ux", "uy", "mx", "my", "mvx", "mvy", "score", "tick", "stall_k", "stall_n", "human"];
  function getState(g) {
    const st = {};
    for (const f of FIELDS) st[f] = Array.isArray(g[f]) ? g[f].slice() : g[f];
    return st;
  }
  function setState(g, st) {
    for (const f of FIELDS) g[f] = Array.isArray(st[f]) ? st[f].slice() : st[f];
  }

  // 一個座位的眼睛：see(g) 每次決定前呼叫一次；refill(g) 開新的一局時呼叫。
  // mode："base"（或 false／不給）= 原本的 32 個；"replay"（或 true）= 重新走到現在（36 個）；"full" = 完整新版（47 個）。
  // replay、full 每次出手後要呼叫 act(vx, vy)（src/agent.py 的說明）。
  function makeEyes(k, delay, mode) {
    const replay = mode === true || mode === "replay" || mode === "full";
    const full = mode === "full";
    const D = (delay === undefined ? A.delay : delay), size = D + 1;
    let buf = null, t = 0;
    if (!replay) {
      return {
        dim: A.obs_dim,
        see(g) {
          const sn = snap(g, k);
          if (buf === null) { buf = []; for (let i = 0; i < size; i++) buf.push(sn.slice()); }
          buf[t % size] = sn;
          const old = buf[(t + 1) % size];
          t += 1;
          return features(g, k, old);
        },
        act() {},
        refill(g) {
          if (buf === null) return;
          const sn = snap(g, k);
          for (let i = 0; i < size; i++) buf[i] = sn.slice();
        },
      };
    }
    let cx = null, cy = null, im = null, acted = true;
    const noise = [A.replay_noise, A.replay_noise];
    return {
      dim: full ? A.obs_dim_full : A.obs_dim_replay,
      see(g) {
        if (!acted) throw new Error("重新走到現在的眼睛：上一次出手後沒有呼叫 act() 記下指令");
        const st = getState(g);
        if (buf === null) {
          buf = []; cx = []; cy = [];
          for (let i = 0; i < size; i++) { buf.push(getState(g)); cx.push(0.0); cy.push(0.0); }
          im = new AH.Game(g.goalTarget, g.data);
        }
        buf[t % size] = st;
        const old = buf[(t + 1) % size];
        im.goalTarget = g.goalTarget;
        if (im.data !== g.data) im.setData(g.data);   // 「調整手感」換了遊戲數字
        setState(im, old);
        let hit = false;
        for (let j = t - D; j < t; j++) {
          const i = ((j % size) + size) % size;
          const vx = [0.0, 0.0], vy = [0.0, 0.0];
          vx[k] = cx[i]; vy[k] = cy[i];
          const info = im.step(vx, vy, noise);
          hit = hit || info.hit[k];
        }
        t += 1;
        acted = false;
        const now = snap(im, k);
        const out = features(g, k, now).concat(staleBall(g, k, old));
        return full ? out.concat(geometry(g, k, now, hit)) : out;
      },
      act(vx, vy) {
        const i = (t - 1) % size;
        cx[i] = vx; cy[i] = vy;
        acted = true;
      },
      refill(g) {
        if (buf === null) return;
        for (let i = 0; i < size; i++) { buf[i] = getState(g); cx[i] = 0.0; cy[i] = 0.0; }
      },
    };
  }

  window.AH = window.AH || {};
  window.AH.agent = { actionToVel, contToVel, makeEyes, features, N_ACT: A.n_act, OBS_DIM: A.obs_dim, OBS_DIM_REPLAY: A.obs_dim_replay, OBS_DIM_FULL: A.obs_dim_full, DELAY: A.delay };
})();
