// 桌上曲棍球（網頁版，一次一局）。src/game.py 的逐行翻譯：兩邊必須算出完全相同的數字。
// 規則：只用加減乘除、Math.sqrt、比大小；算式順序和 game.py 一樣。
// 數字來自 data（預設 AH.cur：Python 匯出的 AH_DATA；「調整手感」拉桿會換成 params.js 重算的版本）。
// 改這個檔案就要跑一致性測試（run_tests.bat 會跑）。
(function () {
  "use strict";
  class Game {
    constructor(goalTarget, data) {
      this.setData(data || window.AH.cur);
      const K = this.K;
      this.goalTarget = goalTarget || this.C.goal_target;
      this.px = 0; this.py = 0; this.ux = 0; this.uy = 0;
      this.mx = new Array(K).fill(0); this.my = new Array(K).fill(0);
      this.mvx = new Array(K).fill(0); this.mvy = new Array(K).fill(0);
      this.score = new Array(K).fill(0);
      this.tick = 0; this.stall_k = 0; this.stall_n = 0;
      this.human = new Array(K).fill(false);   // 真人控制的擊球器：真人速度上限、沒有加速度限制
    }

    // 換一組遊戲數字（局面、比分不變）
    setData(data) {
      this.data = data; this.T = data.table; this.C = data.table.cfg; this.B = data.bot;
      this.K = this.T.n_players;
    }

    // 重新開一局。server：誰先發球；noise：兩個 0～1 的亂數，決定發球位置
    reset(server, noise) {
      const K = this.K;
      for (let k = 0; k < K; k++) this.score[k] = 0;
      this.tick = 0;
      this._malletsHome();
      this._serveTo(server, noise);
    }

    _malletsHome() {
      const T = this.T, K = this.K;
      for (let k = 0; k < K; k++) {
        this.mx[k] = T.home[k][0]; this.my[k] = T.home[k][1];
        this.mvx[k] = 0.0; this.mvy[k] = 0.0;
      }
    }

    _serveTo(server, noise) {
      const T = this.T;
      this.px = T.serve[server][0] + (noise[0] * 2.0 - 1.0) * T.serve_range[server][0];
      this.py = T.serve[server][1] + (noise[1] * 2.0 - 1.0) * T.serve_range[server][1];
      this.ux = 0.0; this.uy = 0.0;
      this.stall_k = server; this.stall_n = 0;
    }

    // vx, vy：長度 K 的陣列（每個玩家想要的速度）；noise：這一步如果要發球用的兩個亂數
    step(vxIn, vyIn, noise) {
      const T = this.T, C = this.C, K = this.K;
      const vx = vxIn.slice(), vy = vyIn.slice();
      for (let k = 0; k < K; k++) {
        const vm = this.human[k] ? C.human_vmax : C.mallet_vmax;
        const vm2 = this.human[k] ? C.human_vmax2 : C.mallet_vmax2;
        const sp2 = vx[k] * vx[k] + vy[k] * vy[k];
        if (sp2 > vm2) {
          const s = vm / Math.sqrt(sp2);
          vx[k] = vx[k] * s; vy[k] = vy[k] * s;
        }
      }
      let px = this.px, py = this.py, ux = this.ux, uy = this.uy;
      const mx = this.mx.slice(), my = this.my.slice();
      const mvx = this.mvx.slice(), mvy = this.mvy.slice();
      const evx = new Array(K).fill(0), evy = new Array(K).fill(0);
      let goalIdx = -1;
      const hits = new Array(K).fill(false);   // 這一步誰打到球
      const dt = C.dt, pr = C.puck_r, pr2 = C.puck_r2, rs = C.rsum, rs2 = C.rsum2;
      // 越打越快：開局後擊球力道、摩擦照時間慢慢變（進度 0 → 1，之後不變）
      const prog = Math.min(this.tick * C.ramp_k, 1.0);
      const damp = 1.0 - C.damp_rate * (1.0 + C.fric_gain * prog);
      const chit = C.c_mallet * (1.0 + C.hit_gain * prog);

      for (let sub = 0; sub < C.substeps; sub++) {
        // 1. 擊球器加速（有上限）、移動，超出自己的範圍就拉回邊界
        for (let k = 0; k < K; k++) {
          const dvx = vx[k] - mvx[k], dvy = vy[k] - mvy[k];
          const d2 = dvx * dvx + dvy * dvy;
          const ac = this.human[k] ? C.human_acc : C.acc;
          const ac2 = this.human[k] ? C.human_acc2 : C.acc2;
          let s = 1.0;
          if (d2 > ac2) s = ac / Math.sqrt(d2);
          const wx = mvx[k] + dvx * s, wy = mvy[k] + dvy * s;
          let nx = mx[k] + wx * dt, ny = my[k] + wy * dt;
          for (let p = 0; p < C.zone_passes; p++) {
            for (const z of T.zones[k]) {
              const a = z[0], b = z[1], cc = z[2];
              const e = a * nx + b * ny - cc;
              if (e > 0) { nx = nx - e * a; ny = ny - e * b; }
            }
            for (const z of T.zone_arcs[k]) {          // 圓角：離圓心太遠就拉回圓上
              const cx = z[0], cy = z[1], ra = z[4];
              const dx = nx - cx, dy = ny - cy;
              const d2 = dx * dx + dy * dy;
              if (dx * z[2] > 0 && dy * z[3] > 0 && d2 > ra * ra) { const d = Math.sqrt(d2); nx = cx + dx / d * ra; ny = cy + dy / d * ra; }
            }
          }
          evx[k] = (nx - mx[k]) * C.sub_hz;
          evy[k] = (ny - my[k]) * C.sub_hz;
          mvx[k] = evx[k]; mvy[k] = evy[k];
          mx[k] = nx; my[k] = ny;
        }
        // 2. 球減速、移動
        ux = ux * damp; uy = uy * damp;
        px = px + ux * dt; py = py + uy * dt;
        // 3. 撞擊球器：每個擊球器都用碰撞前同一個狀態算（同時結算，src/game.py 的說明），兩邊同時碰到時速度變化相加、位置取平均
        {
          let nHit = 0, dvxS = 0.0, dvyS = 0.0, txS = 0.0, tyS = 0.0, oDvx = 0.0, oDvy = 0.0, oTx = 0.0, oTy = 0.0;
          for (let k = 0; k < K; k++) {
            const dx = px - mx[k], dy = py - my[k];
            const d2 = dx * dx + dy * dy;
            if (d2 < rs2) {
              let nx, ny;
              if (d2 > 0) { const d = Math.sqrt(d2); nx = dx / d; ny = dy / d; }
              else { nx = T.default_normal[k][0]; ny = T.default_normal[k][1]; }
              const rux = ux - evx[k], ruy = uy - evy[k];
              const un = rux * nx + ruy * ny;
              let dvx = 0.0, dvy = 0.0;
              if (un < 0) { hits[k] = true; dvx = chit * un * nx; dvy = chit * un * ny; }
              const tx = mx[k] + nx * rs, ty = my[k] + ny * rs;
              nHit += 1;
              dvxS = dvxS + dvx; dvyS = dvyS + dvy; txS = txS + tx; tyS = tyS + ty;
              oDvx = dvx; oDvy = dvy; oTx = tx; oTy = ty;
            }
          }
          if (nHit === 1) { ux = ux - oDvx; uy = uy - oDvy; px = oTx; py = oTy; }
          else if (nHit > 1) { ux = ux - dvxS; uy = uy - dvyS; px = txS / nHit; py = tyS / nHit; }
        }
        // 4. 撞牆（只往桌內推）
        for (let w = 0; w < C.wall_passes; w++) {
          for (const W of T.walls) {
            const Ax = W[0], Ay = W[1], Dx = W[2], Dy = W[3], iL = W[4], Nx = W[5], Ny = W[6], t0 = W[7], t1 = W[8];
            const rx = px - Ax, ry = py - Ay;
            const t = (rx * Dx + ry * Dy) * iL;
            const sd = rx * Nx + ry * Ny;
            if (t >= t0 && t <= t1 && sd < pr) {
              const un = ux * Nx + uy * Ny;
              if (un < 0) { ux = ux - C.c_wall * un * Nx; uy = uy - C.c_wall * un * Ny; }
              px = px + (pr - sd) * Nx; py = py + (pr - sd) * Ny;
            }
          }
          if (T.corner_r > pr) {                       // 圓角：球中心離圓心不能超過 corner_r - 球半徑
            const ra = T.corner_r - pr;
            for (const A of T.arcs) {
              const cx = A[0], cy = A[1];
              const dx = px - cx, dy = py - cy;
              const d2 = dx * dx + dy * dy;
              if (dx * A[2] > 0 && dy * A[3] > 0 && d2 > ra * ra) {
                const d = Math.sqrt(d2);
                const nx = -dx / d, ny = -dy / d;
                const un = ux * nx + uy * ny;
                if (un < 0) { ux = ux - C.c_wall * un * nx; uy = uy - C.c_wall * un * ny; }
                px = cx + dx / d * ra; py = cy + dy / d * ra;
              }
            }
          }
        }
        // 5. 撞門柱
        for (const Q of T.posts) {
          const dx = px - Q[0], dy = py - Q[1];
          const d2 = dx * dx + dy * dy;
          if (d2 < pr2 && d2 > 0) {
            const d = Math.sqrt(d2);
            const nx = dx / d, ny = dy / d;
            const un = ux * nx + uy * ny;
            if (un < 0) { ux = ux - C.c_wall * un * nx; uy = uy - C.c_wall * un * ny; }
            px = Q[0] + nx * pr; py = Q[1] + ny * pr;
          }
        }
        // 6. 球限速
        const u2 = ux * ux + uy * uy;
        if (u2 > C.puck_vmax2) { const s = C.puck_vmax / Math.sqrt(u2); ux = ux * s; uy = uy * s; }
        // 7. 進球（同一步只算第一次）
        for (let gi = 0; gi < T.goals.length; gi++) {
          const G = T.goals[gi];
          const rx = px - G[0], ry = py - G[1];
          const t = (rx * G[2] + ry * G[3]) * G[4];
          const sd = rx * G[5] + ry * G[6];
          if (sd < 0 && t >= 0 && t <= 1 && goalIdx < 0) goalIdx = gi;
        }
      }

      this.px = px; this.py = py; this.ux = ux; this.uy = uy;
      this.mx = mx; this.my = my; this.mvx = mvx; this.mvy = mvy;
      this.tick = this.tick + 1;

      let conceded = -1, scorer = -1, foul = -1;
      if (goalIdx >= 0) {
        conceded = T.goals[goalIdx][7]; scorer = T.goals[goalIdx][8];
        this.score[scorer] += 1;
        this._malletsHome();
        this._serveTo(conceded, noise);
      } else {
        const owner = this._regionOwner();
        if (owner === this.stall_k) this.stall_n = this.stall_n + 1;
        else this.stall_n = 0;
        this.stall_k = owner;
        if (this.stall_n >= C.stall_limit) {
          foul = this.stall_k;
          this._serveTo(T.foul_server[this.stall_k], noise);
        }
      }
      let top = this.score[0];
      for (let k = 1; k < K; k++) if (this.score[k] > top) top = this.score[k];
      const done = top >= this.goalTarget || this.tick >= C.time_limit;
      let nTop = 0, arg = -1;
      for (let k = 0; k < K; k++) if (this.score[k] === top) { nTop++; if (arg < 0) arg = k; }
      const winner = done && nTop === 1 ? arg : -1;
      return { conceded, scorer, foul, done, winner, hit: hits };
    }

    _regionOwner() {
      const T = this.T, K = this.K;
      for (let k = 0; k < T.regions.length; k++) {
        let inside = true;
        for (const L of T.regions[k]) if (!((L[0] * this.px + L[1] * this.py) <= L[2])) inside = false;
        if (inside) return k;
      }
      return K - 1;
    }

    // 局面轉成 32 位元整數（小數取原始位元），順序和 game.py 的 hash_words 一樣
    hashWords() {
      const K = this.K;
      const f = [this.px, this.py, this.ux, this.uy];
      for (let k = 0; k < K; k++) f.push(this.mx[k], this.my[k], this.mvx[k], this.mvy[k]);
      const out = [];
      for (const x of f) out.push(...f64Words(x));
      for (let k = 0; k < K; k++) out.push(this.score[k] >>> 0);
      out.push(this.tick >>> 0, this.stall_k >>> 0, this.stall_n >>> 0);
      return out;
    }
  }

  const _f64 = new Float64Array(1);
  const _u32 = new Uint32Array(_f64.buffer);
  function f64Words(x) { _f64[0] = x; return [_u32[0], _u32[1]]; }   // 低位、高位（和 numpy 相同）

  function fnvUpdate(h, words) {
    for (const w of words) h = Math.imul((h ^ w) >>> 0, 16777619) >>> 0;
    return h;
  }

  window.AH = window.AH || {};
  window.AH.Game = Game;
  window.AH.f64Words = f64Words;
  window.AH.fnvUpdate = fnvUpdate;
  window.AH.FNV_OFFSET = 2166136261;
})();
