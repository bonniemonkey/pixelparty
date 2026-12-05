(() => {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const titleScreen = document.getElementById('title-screen');
  const pauseScreen = document.getElementById('pause-screen');
  const gameOverScreen = document.getElementById('game-over-screen');
  const hud = document.getElementById('hud');
  const scoreValue = document.getElementById('score-value');
  const passedValue = document.getElementById('passed-value');
  const speedValue = document.getElementById('speed-value');
  const laneValue = document.getElementById('lane-value');
  const statusValue = document.getElementById('status-value');
  const finalScore = document.getElementById('final-score');
  const finalPassed = document.getElementById('final-passed');
  const bestScore = document.getElementById('best-score');
  const gameOverTitle = document.getElementById('game-over-title');
  const gameOverCopy = document.getElementById('game-over-copy');

  const SAVE_KEY = 'pixel-party-big-crawler-best';
  const palette = ['#2ea996', '#168773', '#3cbca6', '#6c9f87', '#38a7a5'];
  const state = {
    running: false,
    paused: false,
    time: 0,
    score: 0,
    passed: 0,
    speed: 325,
    roadOffset: 0,
    spawnTimer: 0.55,
    rivals: [],
    lastFrame: 0,
    laneChangeCooldown: 0,
    best: Number(localStorage.getItem(SAVE_KEY)) || 0,
    debugHitboxes: false
  };
  const player = { lane: 1, targetLane: 1, x: 0, y: 0, bodyW: 82, bodyH: 92, walkPhase: 0, scale: 1 };
  let width = 0;
  let height = 0;
  let dpr = 1;

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function lerp(start, end, amount) { return start + (end - start) * amount; }
  function randomBetween(min, max) { return min + Math.random() * (max - min); }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    player.y = height * .77;
    player.x = laneX(player.targetLane, player.y);
  }
  window.addEventListener('resize', resize);

  function roadGeometry() {
    const bottomWidth = Math.min(width * .88, 820);
    return {
      topY: 0,
      bottomY: height * 1.08,
      topWidth: bottomWidth,
      bottomWidth
    };
  }

  function roadWidthAt(y) {
    const road = roadGeometry();
    const t = clamp((y - road.topY) / (road.bottomY - road.topY), 0, 1);
    return lerp(road.topWidth, road.bottomWidth, t);
  }

  function laneX(lane, y) {
    return width / 2 + (lane - 1) * roadWidthAt(y) / 3;
  }

  function showScreen(screen, visible) {
    screen.classList.toggle('visible', visible);
    screen.classList.toggle('hidden', !visible);
  }

  function updateHud() {
    scoreValue.textContent = String(state.score).padStart(4, '0');
    passedValue.textContent = String(state.passed).padStart(2, '0');
    speedValue.textContent = String(Math.round(state.speed));
    laneValue.textContent = `LANE ${player.targetLane + 1} / 3`;
    statusValue.textContent = state.paused ? 'PAUSED' : 'RUNNING';
  }

  function resetRun() {
    state.running = true;
    state.paused = false;
    state.time = 0;
    state.score = 0;
    state.passed = 0;
    state.speed = 325;
    state.roadOffset = 0;
    state.spawnTimer = .55;
    state.rivals = [];
    state.laneChangeCooldown = 0;
    player.lane = 1;
    player.targetLane = 1;
    player.y = height * .77;
    player.x = laneX(1, player.y);
    player.walkPhase = 0;
    showScreen(titleScreen, false);
    showScreen(pauseScreen, false);
    showScreen(gameOverScreen, false);
    hud.classList.remove('hidden');
    updateHud();
  }

  function moveLane(direction) {
    if (!state.running || state.paused || state.laneChangeCooldown > 0) return;
    const nextLane = clamp(player.targetLane + direction, 0, 2);
    if (nextLane === player.targetLane) return;
    player.targetLane = nextLane;
    state.laneChangeCooldown = .1;
    updateHud();
  }

  function setLaneFromPointer(event) {
    if (!state.running || state.paused) return;
    const bounds = canvas.getBoundingClientRect();
    const pointerX = event.clientX - bounds.left;
    const laneCenters = [0, 1, 2].map((lane) => laneX(lane, player.y));
    const nearestLane = laneCenters.reduce((best, center, lane) => Math.abs(center - pointerX) < Math.abs(laneCenters[best] - pointerX) ? lane : best, 0);
    if (nearestLane < player.targetLane) moveLane(-1);
    if (nearestLane > player.targetLane) moveLane(1);
  }

  function spawnRival(y = -110, laneOverride = null) {
    const openLanes = [0, 1, 2].filter((lane) => !state.rivals.some((rival) => rival.lane === lane && rival.y < 180));
    const lane = laneOverride ?? (openLanes.length ? openLanes[Math.floor(Math.random() * openLanes.length)] : Math.floor(Math.random() * 3));
    const scale = randomBetween(.78, .92);
    state.rivals.push({
      lane,
      y,
      x: laneX(lane, y),
      bodyW: 58,
      bodyH: 70,
      scale,
      color: palette[Math.floor(Math.random() * palette.length)],
      forwardSpeed: randomBetween(74, 142),
      walkPhase: Math.random() * Math.PI * 2,
      passed: false
    });
  }

  function hitbox(bug) {
    const bodyWidth = bug.bodyW * bug.scale;
    const bodyHeight = bug.bodyH * bug.scale;
    // Legs are visual motion only. The collision box follows the shell and abdomen.
    return { x: bug.x - bodyWidth * .34, y: bug.y - bodyHeight * .43, w: bodyWidth * .68, h: bodyHeight * .84 };
  }

  function overlaps(first, second) {
    return first.x < second.x + second.w && first.x + first.w > second.x && first.y < second.y + second.h && first.y + first.h > second.y;
  }

  function finishRun(reason) {
    state.running = false;
    state.paused = false;
    state.score = Math.max(0, Math.floor(state.time * 18) + state.passed * 150);
    state.best = Math.max(state.best, state.score);
    localStorage.setItem(SAVE_KEY, String(state.best));
    finalScore.textContent = String(state.score).padStart(4, '0');
    finalPassed.textContent = String(state.passed).padStart(2, '0');
    bestScore.textContent = String(state.best).padStart(4, '0');
    gameOverTitle.textContent = reason === 'SHELL CONTACT' ? 'The road got crowded.' : 'The run is over.';
    gameOverCopy.textContent = reason === 'SHELL CONTACT' ? 'Your shell touched another crawler. Shift earlier and keep the center of your bug clear.' : 'The road is still moving. Try one more pass.';
    showScreen(gameOverScreen, true);
    hud.classList.add('hidden');
  }

  function togglePause() {
    if (!state.running) return;
    state.paused = !state.paused;
    showScreen(pauseScreen, state.paused);
    updateHud();
  }

  function update(dt) {
    state.time += dt;
    state.speed = Math.min(620, 325 + state.time * 7.5);
    state.roadOffset = (state.roadOffset + state.speed * dt) % 86;
    state.laneChangeCooldown = Math.max(0, state.laneChangeCooldown - dt);
    player.y = height * .77;
    player.x += (laneX(player.targetLane, player.y) - player.x) * Math.min(1, dt * 14);
    player.walkPhase += dt * (8 + state.speed / 80);

    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      state.spawnTimer = Math.max(.52, 1.02 - state.time * .004);
      spawnRival();
      if (state.time > 8 && Math.random() < .22) spawnRival(-235);
    }

    const playerBox = hitbox(player);
    for (const rival of state.rivals) {
      rival.y += (state.speed - rival.forwardSpeed) * dt;
      rival.x = laneX(rival.lane, rival.y);
      rival.walkPhase += dt * (7 + rival.forwardSpeed / 32);
      if (!rival.passed && rival.y > player.y + 100) {
        rival.passed = true;
        state.passed += 1;
      }
      if (overlaps(playerBox, hitbox(rival))) {
        finishRun('SHELL CONTACT');
        return;
      }
    }
    state.rivals = state.rivals.filter((rival) => rival.y < height + 150);
    state.score = Math.floor(state.time * 18) + state.passed * 150;
    updateHud();
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#26393f');
    sky.addColorStop(.5, '#6c8b79');
    sky.addColorStop(1, '#26382f');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(218, 226, 185, .18)';
    ctx.fillRect(0, height * .19, width, height * .04);
    const offset = state.running ? state.roadOffset : (performance.now() / 1000 * 170) % 86;
    for (let y = -80; y < height + 100; y += 86) {
      const markY = y + offset;
      const markWidth = Math.max(0, width * .13 - markY * .02);
      ctx.fillStyle = 'rgba(18, 37, 30, .25)';
      ctx.fillRect(0, markY, markWidth, 3);
      ctx.fillRect(width - markWidth, markY, markWidth, 3);
    }
  }

  function drawRoad() {
    const road = roadGeometry();
    const topLeft = width / 2 - road.topWidth / 2;
    const topRight = width / 2 + road.topWidth / 2;
    const bottomLeft = width / 2 - road.bottomWidth / 2;
    const bottomRight = width / 2 + road.bottomWidth / 2;
    ctx.fillStyle = '#171e25';
    ctx.beginPath();
    ctx.moveTo(topLeft, road.topY);
    ctx.lineTo(topRight, road.topY);
    ctx.lineTo(bottomRight, height);
    ctx.lineTo(bottomLeft, height);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 238, 215, .52)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(topLeft, road.topY);
    ctx.lineTo(bottomLeft, height);
    ctx.moveTo(topRight, road.topY);
    ctx.lineTo(bottomRight, height);
    ctx.stroke();

    const offset = state.running ? state.roadOffset : (performance.now() / 1000 * 170) % 86;
    for (const divider of [1, 2]) {
      for (let y = road.topY - 86; y < height; y += 86) {
        const start = y + offset;
        const end = start + 43;
        const visibleStart = Math.max(start, road.topY + 8);
        const visibleEnd = Math.min(end, height - 12);
        if (visibleEnd <= visibleStart) continue;
        const startX = width / 2 + (divider - 1.5) * roadWidthAt(visibleStart) / 3;
        const endX = width / 2 + (divider - 1.5) * roadWidthAt(visibleEnd) / 3;
        ctx.strokeStyle = 'rgba(244, 189, 94, .9)';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(startX, visibleStart);
        ctx.lineTo(endX, visibleEnd);
        ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
    for (let y = road.topY - 70; y < height; y += 70) {
      const markerY = y + offset * .82;
      const markerWidth = 13 + clamp((markerY - road.topY) / height, 0, 1) * 20;
      const leftX = width / 2 - roadWidthAt(markerY) / 2 - markerWidth * 1.8;
      const rightX = width / 2 + roadWidthAt(markerY) / 2 + markerWidth * .8;
      ctx.fillStyle = markerY % 140 < 70 ? '#e86e58' : '#f1ead7';
      ctx.fillRect(leftX, markerY, markerWidth, 5);
      ctx.fillRect(rightX, markerY, markerWidth, 5);
    }
  }

  function drawBug(bug, isPlayer = false) {
    const scale = bug.scale;
    const bodyWidth = bug.bodyW * scale;
    const bodyHeight = bug.bodyH * scale;
    const crawlBob = Math.sin(bug.walkPhase * 2) * 1.8 * scale;
    const shellColor = isPlayer ? '#27b7a0' : bug.color;
    const shellShadow = isPlayer ? '#117867' : '#0d5b58';
    const headColor = isPlayer ? '#14515c' : '#214c4d';
    const legColor = isPlayer ? '#f4bd5e' : '#d1d6c7';
    ctx.save();
    ctx.translate(bug.x, bug.y + crawlBob);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.fillStyle = 'rgba(5, 12, 15, .32)';
    ctx.shadowColor = 'rgba(5, 12, 15, .45)';
    ctx.shadowBlur = 12 * scale;
    ctx.beginPath();
    ctx.ellipse(0, bodyHeight * .47, bodyWidth * .48, bodyHeight * .13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    const drawLegSegment = (fromX, fromY, toX, toY, thickness) => {
      ctx.strokeStyle = '#10151a';
      ctx.lineWidth = (thickness + 2.4) * scale;
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.lineTo(toX, toY);
      ctx.stroke();
      ctx.strokeStyle = legColor;
      ctx.lineWidth = thickness * scale;
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.lineTo(toX, toY);
      ctx.stroke();
    };
    for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
      const side = sideIndex === 0 ? -1 : 1;
      for (let legIndex = 0; legIndex < 3; legIndex++) {
        const yOffset = (-bodyHeight * .25) + legIndex * bodyHeight * .25;
        const legDirection = legIndex === 0 ? -1 : legIndex === 2 ? 1 : 0;
        const tripod = (legIndex + sideIndex) % 2;
        const phase = bug.walkPhase + tripod * Math.PI;
        const lift = Math.max(0, Math.sin(phase));
        const sweep = Math.cos(phase) * 7 * scale;
        const attachX = side * bodyWidth * .32;
        const coxaX = side * (bodyWidth * .41 + 2 * scale);
        const coxaY = yOffset + legDirection * 2 * scale;
        const kneeX = side * (bodyWidth * .56 + (5 + lift * 3) * scale);
        const kneeY = yOffset + legDirection * 6 * scale + sweep * .5 - lift * 9 * scale;
        const stanceOffset = legIndex === 0 ? -6 : legIndex === 2 ? 6 : 1;
        const plantedY = yOffset + stanceOffset * scale;
        const ankleX = side * (bodyWidth * .72 + (7 + lift * 4) * scale);
        const ankleY = plantedY + legDirection * 3 * scale + sweep * .25 - lift * 14 * scale;
        const footX = side * (bodyWidth * .84 + (6 + lift * 3) * scale);
        const footY = ankleY + (3 - lift * 1.5) * scale;
        drawLegSegment(attachX, yOffset, coxaX, coxaY, 4.5);
        drawLegSegment(coxaX, coxaY, kneeX, kneeY, 4);
        drawLegSegment(kneeX, kneeY, ankleX, ankleY, 3.4);
        drawLegSegment(ankleX, ankleY, footX, footY, 2.5);
        ctx.fillStyle = legColor;
        ctx.strokeStyle = '#10151a';
        ctx.lineWidth = 1.8 * scale;
        ctx.beginPath();
        ctx.arc(kneeX, kneeY, 3.8 * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ankleX, ankleY, 2.4 * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#10151a';
        ctx.lineWidth = 3.4 * scale;
        ctx.beginPath();
        ctx.moveTo(footX - side * 2 * scale, footY);
        ctx.lineTo(footX + side * 8 * scale, footY - 1.2 * scale);
        ctx.stroke();
        ctx.strokeStyle = legColor;
        ctx.lineWidth = 1.6 * scale;
        ctx.beginPath();
        ctx.moveTo(footX - side * 2 * scale, footY);
        ctx.lineTo(footX + side * 8 * scale, footY - 1.2 * scale);
        ctx.stroke();
      }
    }
    const shellGradient = ctx.createLinearGradient(-bodyWidth * .5, 0, bodyWidth * .5, 0);
    shellGradient.addColorStop(0, shellShadow);
    shellGradient.addColorStop(.42, shellColor);
    shellGradient.addColorStop(.56, '#42c8ac');
    shellGradient.addColorStop(1, shellShadow);
    ctx.fillStyle = shellGradient;
    ctx.strokeStyle = '#10151a';
    ctx.lineWidth = 4 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 5 * scale, bodyWidth * .5, bodyHeight * .5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(10, 55, 55, .75)';
    ctx.lineWidth = 3 * scale;
    ctx.beginPath();
    ctx.moveTo(0, -bodyHeight * .13);
    ctx.lineTo(0, bodyHeight * .43);
    ctx.stroke();
    ctx.fillStyle = headColor;
    ctx.strokeStyle = '#10151a';
    ctx.lineWidth = 4 * scale;
    ctx.beginPath();
    ctx.ellipse(0, -bodyHeight * .35, bodyWidth * .34, bodyHeight * .2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = headColor;
    ctx.lineWidth = 5 * scale;
    ctx.beginPath();
    ctx.moveTo(-bodyWidth * .22, -bodyHeight * .44);
    ctx.quadraticCurveTo(-bodyWidth * .4, -bodyHeight * .62, -bodyWidth * .32, -bodyHeight * .76);
    ctx.moveTo(bodyWidth * .22, -bodyHeight * .44);
    ctx.quadraticCurveTo(bodyWidth * .4, -bodyHeight * .62, bodyWidth * .32, -bodyHeight * .76);
    ctx.stroke();
    ctx.fillStyle = isPlayer ? '#e86e58' : '#f4bd5e';
    ctx.beginPath();
    ctx.arc(-bodyWidth * .2, -bodyHeight * .38, 5 * scale, 0, Math.PI * 2);
    ctx.arc(bodyWidth * .2, -bodyHeight * .38, 5 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#10151a';
    ctx.beginPath();
    ctx.arc(-bodyWidth * .2, -bodyHeight * .38, 2 * scale, 0, Math.PI * 2);
    ctx.arc(bodyWidth * .2, -bodyHeight * .38, 2 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (state.debugHitboxes) {
      const box = hitbox(bug);
      ctx.strokeStyle = isPlayer ? '#fff' : '#ff5b5b';
      ctx.lineWidth = 2;
      ctx.strokeRect(box.x, box.y, box.w, box.h);
    }
  }

  function draw() {
    drawBackground();
    drawRoad();
    for (const rival of state.rivals) drawBug(rival);
    drawBug(player, true);
    if (!state.running && !gameOverScreen.classList.contains('visible')) {
      ctx.fillStyle = 'rgba(130, 224, 194, .35)';
      ctx.font = 'bold 10px Courier New';
      ctx.textAlign = 'center';
      ctx.fillText('THREE LANES // SIX LEGS // FULL SPEED', width / 2, height * .92);
    }
  }

  function frame(now) {
    const dt = Math.min((now - state.lastFrame) / 1000 || 0, .04);
    state.lastFrame = now;
    if (state.running && !state.paused) update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  document.getElementById('start-button').addEventListener('click', resetRun);
  document.getElementById('restart-button').addEventListener('click', resetRun);
  document.getElementById('pause-button').addEventListener('click', togglePause);
  document.getElementById('resume-button').addEventListener('click', togglePause);
  canvas.addEventListener('pointerdown', setLaneFromPointer);
  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (['arrowleft', 'arrowright', 'a', 'd', 'p', 'escape', 'h'].includes(key)) event.preventDefault();
    if (key === 'arrowleft' || key === 'a') moveLane(-1);
    if (key === 'arrowright' || key === 'd') moveLane(1);
    if (key === 'p' || key === 'escape') togglePause();
    if (key === 'h') state.debugHitboxes = !state.debugHitboxes;
  });

  resize();
  bestScore.textContent = String(state.best).padStart(4, '0');
  requestAnimationFrame((now) => { state.lastFrame = now; requestAnimationFrame(frame); });
})();
