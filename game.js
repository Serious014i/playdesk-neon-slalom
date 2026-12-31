(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const scoreEl = document.getElementById("scoreVal");
  const gateEl = document.getElementById("gateVal");
  const spdEl = document.getElementById("spdVal");
  const bestEl = document.getElementById("bestVal");
  const muteBtn = document.getElementById("muteBtn");
  const overlay = document.getElementById("overlay");
  const ovTitle = document.getElementById("ovTitle");
  const ovSub = document.getElementById("ovSub");
  const playBtn = document.getElementById("playBtn");
  const adBtn = document.getElementById("adBtn");

  const THUMB_MODE = new URLSearchParams(location.search).get("thumb") === "1";
  let W = 1280, H = 720, dpr = 1;
  let state = "menu", score = 0, gatesPassed = 0, combo = 1, best = 0, muted = false, audioCtx = null, usedAd = false;

  try { best = parseInt(localStorage.getItem("neon_slalom_best") || "0", 10) || 0; } catch (_) {}
  bestEl.textContent = String(best);

  function saveBest() {
    if (score > best) {
      best = score;
      bestEl.textContent = String(best);
      try { localStorage.setItem("neon_slalom_best", String(best)); } catch (_) {}
    }
  }

  function initAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }

  function sfx(type) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.connect(g); g.connect(audioCtx.destination);
    if (type === "gate") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520 + combo * 45, now);
      osc.frequency.exponentialRampToValueAtTime(880 + combo * 55, now + 0.12);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.start(now); osc.stop(now + 0.15);
    } else if (type === "crash") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.28);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.29);
      osc.start(now); osc.stop(now + 0.3);
    }
  }

  const keys = { left: false, right: false, boost: false };
  const skier = { x: 640, y: 200, vx: 0, speed: 340, lean: 0 };
  let gates = [], obstacles = [], trail = [], snow = [], pops = [];
  let gateTimer = 0, obsTimer = 0, distY = 0, pointerX = null;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth || window.innerWidth || 1280;
    H = canvas.clientHeight || window.innerHeight || 720;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    skier.y = Math.max(120, H * 0.26);
    if (skier.x < 40 || skier.x > W - 40) skier.x = W * 0.5;
  }

  function initSnow() {
    snow = [];
    for (let i = 0; i < 60; i++) {
      snow.push({ x: Math.random() * W, y: Math.random() * H, r: 1.5 + Math.random() * 2.5, s: 0.4 + Math.random() * 0.9 });
    }
  }

  function resetGame() {
    score = 0; gatesPassed = 0; combo = 1; usedAd = false; distY = 0;
    skier.x = W * 0.5; skier.vx = 0; skier.speed = 350; skier.lean = 0;
    gates = []; obstacles = []; trail = []; pops = [];
    gateTimer = 0.7; obsTimer = 0.5;
    syncHud();
  }

  function syncHud() {
    scoreEl.textContent = String(Math.floor(score));
    gateEl.textContent = String(gatesPassed);
    spdEl.textContent = String(Math.round(skier.speed * 0.36)) + " KM/H";
  }

  function spawnGate() {
    const gw = Math.max(118, 175 - gatesPassed * 1.2);
    const margin = gw * 0.7 + 40;
    const cx = margin + Math.random() * Math.max(60, W - margin * 2);
    gates.push({ x: cx, y: H + 60, w: gw, color: gatesPassed % 2 === 0 ? "#22d3ee" : "#f472b6", cleared: false, missed: false });
  }

  function spawnObstacle() {
    const x = 45 + Math.random() * (W - 90);
    const kind = Math.random() < 0.68 ? "pine" : "rock";
    obstacles.push({ x, y: H + 50, r: kind === "pine" ? 20 : 18, kind });
  }

  function update(dt) {
    for (const f of snow) {
      f.y -= (skier.speed * 0.35 + 40) * f.s * dt;
      f.x += Math.sin(f.y * 0.02) * 18 * dt;
      if (f.y < -10) { f.y = H + 10; f.x = Math.random() * W; }
    }
    if (state !== "playing") return;

    const targetSpeed = Math.min(720, 350 + gatesPassed * 8 + (keys.boost ? 140 : 0));
    skier.speed += (targetSpeed - skier.speed) * Math.min(1, dt * 3);

    const steerAccel = 1850;
    if (pointerX !== null) {
      const diff = pointerX - skier.x;
      skier.vx += Math.max(-1, Math.min(1, diff / 90)) * steerAccel * dt;
    } else {
      if (keys.left) skier.vx -= steerAccel * dt;
      if (keys.right) skier.vx += steerAccel * dt;
    }
    skier.vx *= Math.pow(0.0025, dt);
    skier.vx = Math.max(-520, Math.min(520, skier.vx));
    skier.x = Math.max(36, Math.min(W - 36, skier.x + skier.vx * dt));
    skier.lean = skier.vx / 520;

    const dy = skier.speed * dt;
    distY += dy;
    score += dy * 0.05 * combo;

    trail.push({ x: skier.x, y: skier.y - 10, lean: skier.lean });
    for (let i = trail.length - 1; i >= 0; i--) {
      trail[i].y -= dy;
      if (trail[i].y < -40) trail.splice(i, 1);
    }

    gateTimer -= dt;
    if (gateTimer <= 0) {
      spawnGate();
      gateTimer = Math.max(0.75, 1.45 - gatesPassed * 0.014);
    }

    obsTimer -= dt;
    if (obsTimer <= 0) {
      spawnObstacle();
      obsTimer = Math.max(0.28, 0.72 - gatesPassed * 0.008);
    }

    for (let i = gates.length - 1; i >= 0; i--) {
      const g = gates[i];
      g.y -= dy;
      if (!g.cleared && !g.missed && g.y <= skier.y) {
        if (Math.abs(skier.x - g.x) <= g.w * 0.5) {
          g.cleared = true;
          gatesPassed++;
          combo = Math.min(10, combo + 1);
          const bonus = 100 * combo;
          score += bonus;
          sfx("gate");
          pops.push({ x: g.x, y: skier.y + 18, text: "+" + bonus + " x" + combo, life: 0.9, color: g.color });
        } else {
          g.missed = true;
          combo = 1;
          pops.push({ x: g.x, y: skier.y + 18, text: "MISSED", life: 0.8, color: "#fb7185" });
        }
      }
      if (g.y < -60) gates.splice(i, 1);
    }

    for (let i = obstacles.length - 1; i >= 0; i--) {
      const o = obstacles[i];
      o.y -= dy;
      if (Math.hypot(o.x - skier.x, o.y - skier.y) < o.r + 12) {
        sfx("crash");
        state = "gameover";
        saveBest();
        ovTitle.textContent = "WIPEOUT!";
        ovSub.textContent = "Score: " + Math.floor(score) + "  |  Gates: " + gatesPassed + "  |  Best: " + Math.floor(best);
        playBtn.textContent = "RUN AGAIN";
        adBtn.classList.toggle("hidden", usedAd);
        overlay.classList.remove("hidden");
        if (window.PlayDeskAds) window.PlayDeskAds.onNaturalTransition();
        return;
      }
      if (o.y < -60) obstacles.splice(i, 1);
    }

    for (let i = pops.length - 1; i >= 0; i--) {
      pops[i].y -= 42 * dt;
      pops[i].life -= dt;
      if (pops[i].life <= 0) pops.splice(i, 1);
    }
    syncHud();
  }

  function render() {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#081428");
    bg.addColorStop(0.5, "#0e2240");
    bg.addColorStop(1, "#132c52");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(56, 189, 248, 0.08)";
    ctx.lineWidth = 1;
    const gridOff = -(distY % 64);
    for (let y = gridOff; y < H; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    for (let x = 0; x < W; x += 96) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }

    if (trail.length > 1) {
      for (const side of [-7, 7]) {
        ctx.strokeStyle = "rgba(125, 211, 252, 0.35)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < trail.length; i++) {
          const tx = trail[i].x + side;
          const ty = trail[i].y;
          if (i === 0) ctx.moveTo(tx, ty); else ctx.lineTo(tx, ty);
        }
        ctx.stroke();
      }
    }

    for (const g of gates) {
      const lx = g.x - g.w * 0.5;
      const rx = g.x + g.w * 0.5;
      ctx.strokeStyle = g.cleared ? "#4ade80" : g.missed ? "#fb7185" : g.color;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.moveTo(lx, g.y); ctx.lineTo(rx, g.y); ctx.stroke();
      ctx.setLineDash([]);

      for (const px of [lx, rx]) {
        ctx.fillStyle = g.cleared ? "#4ade80" : g.color;
        ctx.fillRect(px - 4, g.y - 26, 8, 28);
        ctx.beginPath(); ctx.arc(px, g.y - 28, 7, 0, Math.PI * 2); ctx.fill();
      }
    }

    for (const o of obstacles) {
      ctx.save();
      ctx.translate(o.x, o.y);
      if (o.kind === "pine") {
        ctx.fillStyle = "#064e3b";
        ctx.beginPath(); ctx.moveTo(0, -28); ctx.lineTo(-20, 14); ctx.lineTo(20, 14); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#34d399"; ctx.lineWidth = 2; ctx.stroke();
      } else {
        ctx.fillStyle = "#334155";
        ctx.beginPath(); ctx.moveTo(-18, 10); ctx.lineTo(-8, -16); ctx.lineTo(12, -12); ctx.lineTo(18, 10); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(skier.x, skier.y);
    ctx.rotate(skier.lean * 0.45);
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(-10, -18, 4, 34);
    ctx.fillRect(6, -18, 4, 34);
    ctx.fillStyle = "#f43f5e";
    ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fde047";
    ctx.beginPath(); ctx.arc(0, -2, 6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    for (const f of snow) {
      ctx.fillStyle = "rgba(224, 242, 254, 0.55)";
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }

    for (const p of pops) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.font = "800 18px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
  }

  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!THUMB_MODE) update(dt);
    render();
    requestAnimationFrame(loop);
  }

  window.addEventListener("keydown", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = true;
    if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = true;
    if (e.code === "Space") keys.boost = true;
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
    if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
    if (e.code === "Space") keys.boost = false;
  });
  canvas.addEventListener("pointerdown", (e) => { initAudio(); pointerX = e.clientX; });
  canvas.addEventListener("pointermove", (e) => { if (pointerX !== null) pointerX = e.clientX; });
  window.addEventListener("pointerup", () => { pointerX = null; });

  muteBtn.addEventListener("click", () => { muted = !muted; muteBtn.textContent = muted ? "MUTE" : "SFX"; });
  playBtn.addEventListener("click", () => { initAudio(); resetGame(); state = "playing"; overlay.classList.add("hidden"); });
  adBtn.addEventListener("click", () => {
    if (usedAd) return;
    const go = () => {
      usedAd = true;
      obstacles = obstacles.filter((o) => o.y > skier.y + 180);
      state = "playing";
      overlay.classList.add("hidden");
    };
    if (window.PlayDeskAds) window.PlayDeskAds.requestRewarded(go, go); else go();
  });

  window.addEventListener("resize", resize);
  resize();
  initSnow();

  if (THUMB_MODE) {
    state = "playing";
    overlay.classList.add("hidden");
    score = 4280; gatesPassed = 14; combo = 5; skier.x = W * 0.48; skier.lean = 0.25; skier.speed = 540;
    syncHud();
    for (let i = 0; i < 16; i++) trail.push({ x: W * 0.48 - Math.sin(i * 0.35) * 40, y: skier.y - i * 16, lean: 0 });
    gates = [
      { x: W * 0.48, y: H * 0.45, w: 170, color: "#22d3ee", cleared: false, missed: false },
      { x: W * 0.62, y: H * 0.72, w: 165, color: "#f472b6", cleared: false, missed: false }
    ];
    obstacles = [
      { x: W * 0.25, y: H * 0.42, r: 20, kind: "pine" },
      { x: W * 0.76, y: H * 0.52, r: 20, kind: "pine" },
      { x: W * 0.34, y: H * 0.68, r: 18, kind: "rock" },
      { x: W * 0.82, y: H * 0.30, r: 20, kind: "pine" }
    ];
    pops = [{ x: W * 0.48, y: H * 0.34, text: "+500 x5", life: 1, color: "#22d3ee" }];
  }

  requestAnimationFrame(loop);
})();
