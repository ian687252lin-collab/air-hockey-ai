// 闖關模式：從剛開始學的 AI 一關一關打到練完的 AI。關卡資料在 web/js/levels.js（tools/make_levels.py 產生）。
// 規則和一般對戰完全一樣（正式的數字、AI 一樣延遲 0.2 秒），只有「先進幾球」是 3；5 分鐘到了領先也算過關。進度照玩家名字分開記在這台裝置。
(function () {
  "use strict";
  const app = window.app, ui = app.ui, LV = window.AH_LEVELS || [];
  const $ = (id) => document.getElementById(id);
  const GOALS = "3";                       // 闖關先進幾球過關
  const params = new URLSearchParams(location.search);

  // ---------- 玩家名字、進度（存在瀏覽器裡；不能存也能玩，只是重開後要重來） ----------
  let mem = {};
  function read() {
    try { const v = JSON.parse(localStorage.getItem("ah_levels") || "{}"); return v && typeof v === "object" ? v : {}; }
    catch (e) { return mem; }
  }
  const key = () => "玩家:" + app.player;
  function cleared() {                     // 這位玩家已經過了幾關
    const n = read()[key()];
    return Number.isInteger(n) ? Math.max(0, Math.min(n, LV.length)) : 0;
  }
  function setCleared(n) {
    mem = read(); mem[key()] = n;
    try { localStorage.setItem("ah_levels", JSON.stringify(mem)); } catch (e) { /* 不能存也沒關係 */ }
  }
  function setPlayer(name, save) {
    app.player = name.trim();
    if (save) { try { localStorage.setItem("ah_player", app.player); } catch (e) { /* 同上 */ } }
    if (app.phase !== "ready" || (app.challenge && app.challenge.test)) app.restart();            // 一局只屬於一個人：打到一半換名字就重來
    if (app.challenge && app.challenge.level && app.challenge.level > cleared() + 1) play(cleared());
    app.updateHud();
    render();
  }

  // ---------- 開始某一關、離開闖關 ----------
  let before = null;                       // 進闖關前的選單設定，離開時還原
  function play(i) {
    if (!before) before = { bottom: ui.bottom.value, opponent: ui.opponent.value, mode: ui.mode.value };
    const lv = LV[i];
    ui.bottom.value = "human"; ui.opponent.value = "ai:" + lv.model; ui.mode.value = GOALS;
    app.challenge = {
      level: i + 1,
      readyText: () => `第 ${i + 1} 關<br><small>${lv.short}</small><br><small>先進 ${GOALS} 球過關。點一下桌面或按「開始」</small>`,
      endText: (winner, s) => {
        const win = winner === 0, lastOne = i + 1 === LV.length;
        if (win && cleared() < i + 1) setCleared(i + 1);
        const head = win ? (lastOne ? "全部過關！你打敗練完的 AI 了" : `第 ${i + 1} 關過關！`) : winner === 1 ? "這關沒過" : "平手，還不算過關";
        return `${head}<br>${s[0]} : ${s[1]}<br>` +
          (win && !lastOne ? '<button type="button" class="btn primary" id="btnNext">下一關</button><br>' : "") +
          `<small>${win ? "點一下再打一次這關" : "點一下再挑戰一次"}</small>`;
      },
      afterEnd: () => {
        const b = $("btnNext");
        if (b) {
          b.addEventListener("pointerdown", (e) => e.stopPropagation());
          b.addEventListener("click", (e) => { e.stopPropagation(); play(i + 1); app.start(); });
        }
        render();
      },
    };
    app.applyTune(false);
    app.restart();
    render();
  }
  // ---------- 組員測試（驗收 2）：網址有 ?test 才出現（手機測試.bat 的 /t、公開網站的 ?test=1） ----------
  // 固定：正式 AI、先進 7 球、原本的手感；要先填名字；打完的局數以「電腦收到」為準；公開網站收不到，改成本人把結果檔傳給負責程式的組員。
  const TEST = params.has("test") && location.protocol.startsWith("http"), NEED = 5, PUBLIC = !!window.AH_PUBLIC;
  const testKey = () => "ah_test:" + app.player;
  function testDone() { try { return JSON.parse(localStorage.getItem(testKey()) || "[]"); } catch (e) { return []; } }
  function playTest() {
    if (!before) before = { bottom: ui.bottom.value, opponent: ui.opponent.value, mode: ui.mode.value };
    ui.bottom.value = "human"; ui.opponent.value = "ai:正式"; ui.mode.value = "7";
    app.challenge = {
      level: null, test: true,
      blocked: () => {
        if (app.player) return false;
        setTimeout(() => { $("player").scrollIntoView({ block: "center" }); $("player").focus(); }, 0);
        return true;
      },
      readyText: () => app.player
        ? `組員測試：${esc(app.player)}<br><small>先進 7 球（最多 5 分鐘），至少打 ${NEED} 局</small><br><small>點一下桌面或按「開始」</small>`
        : "組員測試<br><small>點這裡，先填名字</small>",
      endText: (winner, s) => `${winner === 0 ? "你贏了！" : winner === 1 ? "AI 贏了" : "平手"}<br>${s[0]} : ${s[1]}<br><small id="testSaved">正在存紀錄…</small><br><small>點一下再打一局</small>`,
      afterEnd: () => { if (PUBLIC) renderTest(); },      // 公開網站馬上就存好了；有電腦的等電腦說收到
    };
    app.applyTune(false);
    app.restart();
    render();
  }
  const esc = (t) => t.replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");
  function testText() {
    const n = testDone().length, wait = app.gamelog.pending();
    if (PUBLIC) return n >= NEED ? `已打完 ${n} 局，謝謝！最後請按下面的「傳送測試結果」。` : `已打完 ${n} 局，至少要 ${NEED} 局。中途不要清除瀏覽器資料。`;
    return (n >= NEED ? `已存好 ${n} 局，完成了，謝謝！想再打也可以。` : `已存好 ${n} 局，至少要 ${NEED} 局。`) +
      (wait ? `有 ${wait} 局還沒存進電腦，請先不要關掉網頁（會自動重試）。` : "");
  }
  // ---------- 公開網站：把這位玩家的測試局包成一個檔案，用手機的「分享」傳出去（不支援就下載） ----------
  const myGames = () => app.gamelog.keptGames().filter((c) => c.test && c.player === app.player);
  function resultFile() {
    const games = myGames(), n = games.filter((c) => c.finished).length;
    const safe = app.player.replace(/[\\/:*?"<>|.\s]/g, "_");
    return new File([JSON.stringify({ kind: "ah_test_results", player: app.player, games })], `桌上曲棍球結果_${safe}_${n}局.txt`, { type: "text/plain" });
  }
  async function sendResults() {
    const f = resultFile(), say = (t) => { $("sendInfo").textContent = t; };
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f] }); say("已經交給分享功能，請確認負責程式的組員有收到檔案。"); return; }
      catch (e) { if (e.name === "AbortError") { say("還沒傳出去，要傳請再按一次。"); return; } }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    say(`已下載「${f.name}」，請把這個檔案傳給負責程式的組員。`);
  }
  $("btnSend").addEventListener("click", sendResults);
  function renderTest() {
    $("btnSend").hidden = $("sendInfo").hidden = !PUBLIC || !testDone().length;
    $("testInfo").textContent = testText();
    if ($("testSaved")) $("testSaved").textContent = testText();
  }
  app.gamelog.onSaved = (c) => {
    if (!c.test || !c.finished) return;
    const k = "ah_test:" + c.player, id = c.session + "_" + c.idx;
    try {
      const a = JSON.parse(localStorage.getItem(k) || "[]");
      if (!a.includes(id)) localStorage.setItem(k, JSON.stringify(a.concat(id)));
    } catch (e) { /* 不能記也沒關係，電腦裡有紀錄 */ }
  };
  app.gamelog.onChange = renderTest;

  function leave() {
    if (!app.challenge) return;
    app.challenge = null;
    if (before) { ui.bottom.value = before.bottom; ui.opponent.value = before.opponent; ui.mode.value = before.mode; before = null; }
    app.applyTune(false);
    app.restart();
    render();
  }

  // ---------- 畫面 ----------
  function render() {
    const test = !!(app.challenge && app.challenge.test), on = !!app.challenge && !test, done = cleared();
    $("tabTest").hidden = !TEST;
    $("tabTest").classList.toggle("on", test);
    $("testBox").hidden = !test;
    $("tabFree").classList.toggle("on", !on && !test);
    $("tabLevels").classList.toggle("on", on);
    $("levelBox").hidden = !on;
    $("freeBox").hidden = on || test;
    $("tune").hidden = on || test;
    renderTest();
    if (!on) return;
    const grid = $("levelGrid");
    grid.innerHTML = "";
    LV.forEach((lv, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.disabled = i > done;
      b.className = (i < done ? "done " : "") + (app.challenge.level === i + 1 ? "now" : "");
      b.innerHTML = `${i + 1}<small>${i < done ? "過關" : i > done ? "還沒開" : "挑戰"}</small>`;
      b.setAttribute("aria-label", `第 ${i + 1} 關`);
      b.addEventListener("click", () => play(i));
      grid.appendChild(b);
    });
    const lv = LV[app.challenge.level - 1];
    $("levelInfo").innerHTML = `<b>第 ${app.challenge.level} 關：${lv.short}</b><br>${lv.learned}<br>${lv.numbers}`;
  }

  $("tabFree").addEventListener("click", leave);
  $("tabLevels").addEventListener("click", () => { if (!app.challenge || app.challenge.test) play(Math.min(cleared(), LV.length - 1)); });
  $("tabTest").addEventListener("click", () => { if (!app.challenge || !app.challenge.test) playTest(); });
  $("player").addEventListener("input", () => setPlayer($("player").value, true));
  if (!LV.length) $("tabs").hidden = true;

  let name = params.get("player");
  if (name === null) { try { name = localStorage.getItem("ah_player"); } catch (e) { name = null; } }
  $("player").value = (name || "").slice(0, 12);
  setPlayer($("player").value, false);
  if (TEST) playTest();
  else if (LV.length && params.get("level")) play(Math.max(0, Math.min(parseInt(params.get("level"), 10) - 1 || 0, cleared(), LV.length - 1)));
  app.playLevel = play;                    // 自動測試用
})();
