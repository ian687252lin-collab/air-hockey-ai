// 規則對手（弱、中、強）網頁版。src/bots.py 的逐行翻譯，一致性測試會比對兩邊算出的速度。
// 弱、中、強都用「強」的打法，差在反應時間、誤差、速度（見 src/bots.py 開頭的說明）。
// 也提供真人控制用的 seek（往滑鼠位置移動、提早煞車），和規則對手用同一個做法。
(function () {
  "use strict";
  // B：規則對手用的數字（g.B，跟著遊戲的數字走）
  function unit(x, y, B) {
    const n = Math.sqrt(x * x + y * y);
    if (n > B.eps) return [x / n, y / n];
    return [0.0, 0.0];
  }

  function seek(tx, ty, mx, my, B, brake) {
    if (brake === undefined) brake = B.brake;
    const dx = tx - mx, dy = ty - my;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (!(d > B.eps)) return [0.0, 0.0];
    const sp = Math.min(d * B.gain, Math.sqrt(d * brake));
    return [dx / d * sp, dy / d * sp];
  }

  function fold(x, B) {
    const w = B.fold_w, p = B.fold_p;
    let z = x + w;
    z = z - p * Math.floor(z / p);
    if (z > B.fold_2w) z = p - z;
    return z - w;
  }

  // 翻成「自己的球門在下方」的視角
  function local(g, k) {
    const sgn = g.T.forward[k][1];
    return { sgn, px: g.px, py: g.py * sgn, ux: g.ux, uy: g.uy * sgn, mx: g.mx[k], my: g.my[k] * sgn };
  }

  // 「強」的打法（自己的視角）。aim、dfn：瞄準、站位誤差；vch：衝球速度；brake：煞車
  // S：風格（等級的數字，含 ydef、fast、calm2、tsel、shadow）；不給 = 強的預設（src/bots.py 的 _core）
  function core(px, py, ux, uy, mx, my, omx, omy, aim, dfn, vch, brake, B, S) {
    const ydef = S ? S.ydef : B.s_ydef, fast = S ? S.fast : B.s_fast, calm2 = S ? S.calm2 : 1e18;
    const shadow = S ? S.shadow : B.s_shadow;
    const targets = S ? S.tsel.map((i) => B.s_targets[i]) : B.s_targets;
    const coming = uy < B.s_coming;
    const own = py < 0;
    const fastIn = coming && (uy < fast);
    const attackMode = own && !fastIn && (ux * ux + uy * uy < calm2);
    let vx, vy;
    if (!attackMode) {
      // 防守
      let dtx;
      if (coming) {
        let tau = (ydef - py) / uy;
        tau = Math.max(tau, 0.0);
        const xp = fold(px + ux * tau, B);
        dtx = Math.min(Math.max(xp + dfn, -B.s_xlim), B.s_xlim);
      } else {
        dtx = px * shadow + dfn;
      }
      const d = seek(dtx, ydef, mx, my, B, brake);
      vx = d[0]; vy = d[1];
    } else if (py > my) {
      // 進攻：挑對方最擋不到的路線
      const qx = px + ux * B.s_lead, qy = py + uy * B.s_lead;
      let best = -1.0, ex = 0.0, ey = 0.0;
      for (const t0 of targets) {
        const tx = t0 + aim;
        const c = unit(tx - qx, B.L - qy, B);
        let clear;
        if (omy > qy) {
          const xu = qx + (tx - qx) * ((omy - qy) / (B.L - qy));
          clear = Math.abs(fold(xu, B) - omx);
        } else {
          clear = B.s_far;
        }
        if (clear > best) { best = clear; ex = c[0]; ey = c[1]; }
      }
      const bx = qx - ex * B.s_back, by = qy - ey * B.s_back;
      const rx = mx - qx, ry = my - qy;
      const along = rx * ex + ry * ey;
      const perp = rx * ey - ry * ex;
      const aligned = (along < 0) && (Math.abs(perp) < B.s_align);
      if (aligned) {
        const s = unit(qx - mx, qy - my, B);
        vx = s[0] * vch; vy = s[1] * vch;
      } else {
        const a = seek(bx, by, mx, my, B, brake);
        vx = a[0]; vy = a[1];
      }
    } else {
      // 球跑到我後面：從旁邊繞回去
      const side = (mx - px >= 0) ? 1.0 : -1.0;
      const r = seek(px + side * B.s_side, py - B.s_retreat, mx, my, B, brake);
      vx = r[0]; vy = r[1];
    }
    return [vx, vy];
  }

  function strong(g, k) {
    const B = g.B, L = local(g, k);
    const v = core(L.px, L.py, L.ux, L.uy, L.mx, L.my, g.mx[1 - k], g.my[1 - k] * L.sgn, 0.0, 0.0, B.vmax, B.brake, B);
    return [v[0], v[1] * L.sgn];
  }

  const TWO32 = 4294967296.0;
  function xorshift(x) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x >>> 0; }
  // 每局、每個座位的亂數起點（src/bots.py 的 bot_seed）
  function botSeed(s, k) { const x = ((s >>> 0) ^ (k ? 0x9E3779B9 : 0x85EBCA6B)) >>> 0; return x === 0 ? 1 : x; }

  // 有人的限制的陪練（src/bots.py 的 LevelBot，一局一份）
  function levelBot(level, seed) {
    let x = seed >>> 0, aim = 0.0, dfn = 0.0, vch = null, buf = null, t = 0;
    return function (g, k) {
      const B = g.B, L = B.lv[level], size = L.delay + 1;
      if (vch === null) vch = L.vhi;
      const obs = [g.px, g.py, g.ux, g.uy, g.mx[1 - k], g.my[1 - k]];
      if (buf === null || buf.length !== size) { buf = []; for (let i = 0; i < size; i++) buf.push(obs.slice()); }
      buf[t % size] = obs;
      const old = buf[(t + 1) % size];
      t++;
      const sgn = g.T.forward[k][1];
      let px = old[0], py = old[1] * sgn;
      const ux = old[2], uy = old[3] * sgn, omx = old[4], omy = old[5] * sgn;
      px = fold(px + ux * L.pt, B);
      py = Math.min(Math.max(py + uy * L.pt, -B.ylim), B.ylim);
      const mx = g.mx[k], my = g.my[k] * sgn;
      const r = [];
      for (let i = 0; i < 6; i++) { x = xorshift(x); r.push(x / TWO32); }
      if (r[0] < L.q) {
        aim = (r[1] + r[2] - 1.0) * L.aim;
        dfn = (r[3] + r[4] - 1.0) * L.dfn;
        vch = L.vlo + r[5] * (L.vhi - L.vlo);
      }
      const v = core(px, py, ux, uy, mx, my, omx, omy, aim, dfn, vch, L.brake, B, L);
      return [v[0] * L.spd, v[1] * L.spd * sgn];
    };
  }

  // name：strong／medium／weak／turtle（鐵桶）／rush（猛攻）／bank（反彈）；seed：亂數起點（strong 以外用得到）
  function makeBot(name, seed) {
    if (name === "strong") return strong;
    if (name.startsWith("ai:")) return AH.nn.makeAIBot(name.slice(3));   // AI 模型（web/js/nn.js）
    return levelBot(name, seed);
  }

  window.AH = window.AH || {};
  window.AH.bots = { strong };
  window.AH.makeBot = makeBot;
  window.AH.botSeed = botSeed;
  window.AH.seek = seek;
})();
