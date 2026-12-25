// Calcul du score : on ne compare que la forme (ni la taille, ni la position à l'écran).
const Score = (() => {
  const N = 240;     // points répartis le long de chaque contour
  const GRID = 160;  // finesse de la grille pour comparer les surfaces

  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  // Met les traits bout à bout, en reliant à chaque fois les extrémités les plus proches.
  function joinStrokes(strokes) {
    const rest = strokes.filter(s => s.length > 1).map(s => s.slice());
    if (!rest.length) return [];
    let chain = rest.shift();
    while (rest.length) {
      let best = null;
      rest.forEach((s, i) => {
        const a = chain[0], b = chain[chain.length - 1], c = s[0], d = s[s.length - 1];
        for (const [gap, atEnd, reverse] of [
          [dist(b, c), true, false], [dist(b, d), true, true],
          [dist(a, d), false, false], [dist(a, c), false, true]]) {
          if (!best || gap < best.gap) best = { gap, i, atEnd, reverse };
        }
      });
      const s = rest.splice(best.i, 1)[0];
      if (best.reverse) s.reverse();
      chain = best.atEnd ? chain.concat(s) : s.concat(chain);
    }
    return chain;
  }

  // Aire et centre de gravité d'un contour fermé.
  function measure(p) {
    let a = 0, x = 0, y = 0;
    for (let i = 0; i < p.length; i++) {
      const u = p[i], v = p[(i + 1) % p.length], c = u[0] * v[1] - v[0] * u[1];
      a += c; x += (u[0] + v[0]) * c; y += (u[1] + v[1]) * c;
    }
    return { area: Math.abs(a / 2), cx: a ? x / (3 * a) : 0, cy: a ? y / (3 * a) : 0 };
  }

  // Ramène le contour à une aire de 1, centrée sur (0, 0).
  function normalize(p) {
    const m = measure(p), k = 1 / Math.sqrt(m.area);
    return { pts: p.map(q => [(q[0] - m.cx) * k, (q[1] - m.cy) * k]), k, cx: m.cx, cy: m.cy, area: m.area };
  }

  function resample(p, n) {
    const len = p.map((q, i) => dist(q, p[(i + 1) % p.length]));
    const step = len.reduce((s, l) => s + l, 0) / n;
    const out = [];
    let i = 0, before = 0;
    for (let k = 0; k < n; k++) {
      const target = k * step;
      while (before + len[i] < target && i < p.length - 1) before += len[i++];
      const t = len[i] ? (target - before) / len[i] : 0, a = p[i], b = p[(i + 1) % p.length];
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    return out;
  }

  // Distances de chaque point de "from" au contour "to".
  function distances(from, to) {
    return from.map(([x, y]) => {
      let best = Infinity;
      for (let i = 0; i < to.length; i++) {
        const a = to[i], b = to[(i + 1) % to.length];
        const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
        let t = l ? ((x - a[0]) * dx + (y - a[1]) * dy) / l : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x - a[0] - t * dx, ey = y - a[1] - t * dy, d = ex * ex + ey * ey;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    });
  }

  // Remplit la forme sur une grille (balayage ligne par ligne).
  function raster(p, half) {
    const cell = 2 * half / GRID, g = new Uint8Array(GRID * GRID);
    for (let row = 0; row < GRID; row++) {
      const y = -half + (row + 0.5) * cell, xs = [];
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length];
        if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      xs.sort((u, v) => u - v);
      for (let j = 0; j + 1 < xs.length; j += 2) {
        const c0 = Math.max(0, Math.ceil((xs[j] + half) / cell - 0.5));
        const c1 = Math.min(GRID - 1, Math.floor((xs[j + 1] + half) / cell - 0.5));
        for (let c = c0; c <= c1; c++) g[row * GRID + c] = 1;
      }
    }
    return g;
  }

  function metrics(drawn, ref, refGrid, half) {
    const g = raster(drawn, half);
    let inter = 0, union = 0;
    for (let i = 0; i < g.length; i++) { inter += g[i] & refGrid[i]; union += g[i] | refGrid[i]; }
    const a = distances(drawn, ref), b = distances(ref, drawn);
    const mean = v => v.reduce((s, x) => s + x, 0) / v.length;
    const high = v => v.slice().sort((x, y) => x - y)[Math.floor(v.length * 0.95)];
    return { iou: union ? inter / union : 0, gap: (mean(a) + mean(b)) / 2, worst: Math.max(high(a), high(b)) };
  }

  // Barème : un cercle ou un carré doit rapporter peu, un tracé fidèle presque 100.
  const scale = (v, zero, full) => Math.max(0, Math.min(1, (v - zero) / (full - zero)));
  // [valeur qui rapporte 0, valeur qui rapporte le maximum] pour chaque critère.
  const LEVELS = {
    hard: { iou: [0.68, 0.97], gap: [0.075, 0.008], worst: [0.19, 0.025] },
    easy: { iou: [0.68, 0.94], gap: [0.085, 0.015], worst: [0.22, 0.045] },
  };
  function points(m, level) {
    const L = LEVELS[level];
    return 100 * (0.3 * scale(m.iou, ...L.iou)
      + 0.45 * scale(m.gap, ...L.gap)
      + 0.25 * scale(m.worst, ...L.worst));
  }

  // Simplifie un contour (Douglas-Peucker) : ne garde que les points qui comptent.
  function simplify(p, tolerance) {
    const cut = q => {
      let far = 0, index = 0;
      for (let i = 1; i < q.length - 1; i++) {
        const d = distances([q[i]], [q[0], q[q.length - 1]])[0];
        if (d > far) { far = d; index = i; }
      }
      return far > tolerance ? cut(q.slice(0, index + 1)).slice(0, -1).concat(cut(q.slice(index))) : [q[0], q[q.length - 1]];
    };
    // Le contour est fermé : on le coupe au point le plus éloigné du premier.
    let half = 0;
    p.forEach((q, i) => { if (dist(q, p[0]) > dist(p[half], p[0])) half = i; });
    return cut(p.slice(0, half + 1)).slice(0, -1).concat(cut(p.slice(half).concat([p[0]])).slice(0, -1));
  }

  // Superpose au mieux un contour normalisé sur le modèle (position et taille).
  function align(base, ref, refGrid, half) {
    const place = ([x, y, s]) => base.map(p => [p[0] * s + x, p[1] * s + y]);
    const fit = t => { const m = metrics(place(t), ref, refGrid, half); return { t, m, v: m.iou - 2 * m.gap - 0.5 * m.worst }; };
    let best = fit([0, 0, 1]);
    for (const step of [0.08, 0.04, 0.02, 0.01, 0.005]) {
      for (let moved = true, n = 0; moved && n < 8; n++) {
        moved = false;
        for (let axis = 0; axis < 3; axis++) for (const sign of [1, -1]) {
          const t = best.t.slice(); t[axis] += sign * step;
          const c = fit(t);
          if (c.v > best.v + 1e-6) { best = c; moved = true; }
        }
      }
    }
    return best;
  }

  // Certains pays ressemblent à un rond : on retire cet avantage pour qu'un cercle rapporte peu partout.
  const CIRCLE = 15;
  const circles = new Map();
  function circleScore(reference, level, ref, refGrid, half) {
    const key = level + reference.length + ':' + reference.slice(0, 8).join();
    if (!circles.has(key)) {
      const r = 1 / Math.sqrt(Math.PI);
      const round = Array.from({ length: N }, (_, i) => [r * Math.cos(i * 2 * Math.PI / N), r * Math.sin(i * 2 * Math.PI / N)]);
      circles.set(key, points(align(round, ref, refGrid, half).m, level));
    }
    return circles.get(key);
  }

  function evaluate(strokes, reference, level = 'hard') {
    const chain = joinStrokes(strokes);
    if (chain.length < 3) return null;
    const drawnN = normalize(chain);
    const xs = chain.map(p => p[0]), ys = chain.map(p => p[1]);
    const box = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
    if (!box || drawnN.area < 0.08 * box) return null; // un simple trait n'est pas un pays
    const refN = normalize(reference);
    // La grille suit l'étendue du pays (la Norvège est très allongée).
    const half = Math.max(1.1, 0.2 + Math.max(...refN.pts.flat().map(Math.abs)));
    const ref = resample(refN.pts, N), refGrid = raster(ref, half);
    const best = align(resample(drawnN.pts, N), ref, refGrid, half);
    let score = points(best.m, level);
    const c = circleScore(reference, level, ref, refGrid, half);
    if (c > CIRCLE) score = score <= c ? score * CIRCLE / c : CIRCLE + (score - c) * (100 - CIRCLE) / (100 - c);

    // Replace la vraie frontière dans le repère de l'écran, par-dessus le dessin.
    const [tx, ty, s] = best.t;
    const overlay = refN.pts.map(([x, y]) => [
      (x - tx) / s / drawnN.k + drawnN.cx, (y - ty) / s / drawnN.k + drawnN.cy]);
    return { score: Math.round(score), metrics: best.m, overlay, chain };
  }

  // Version simplifiée d'environ "max" points, pour le niveau facile.
  function easy(p, max = 20) {
    let low = 0, high = 300;
    if (p.length <= max) return p;
    for (let i = 0; i < 20; i++) {
      const mid = (low + high) / 2;
      if (simplify(p, mid).length > max) low = mid; else high = mid;
    }
    return simplify(p, high);
  }

  return { evaluate, joinStrokes, simplify, easy };
})();
if (typeof module !== "undefined") module.exports = Score;
