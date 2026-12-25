const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);

let strokes = [];      // liste des traits, chacun une liste de points [x, y]
let current = null;    // trait en cours
let pointer = null;    // doigt suivi (les autres sont ignorés)
let result = null;

const SIMPLE = Score.simplify(FRANCE, 45); // modèle du niveau facile
let level = 'easy';
try { if (localStorage.getItem('geodraw-level') === 'hard') level = 'hard'; } catch {}

function setLevel(value) {
  level = value;
  try { localStorage.setItem('geodraw-level', level); } catch {}
  document.querySelectorAll('#levels button').forEach(b =>
    b.setAttribute('aria-pressed', b.dataset.level === level));
}
document.querySelectorAll('#levels button').forEach(b => b.onclick = () => setLevel(b.dataset.level));
setLevel(level);

function resize() {
  const r = canvas.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  canvas.width = Math.round(r.width * d);
  canvas.height = Math.round(r.height * d);
  draw();
}

function path(points, color, width, closed, fill) {
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  if (closed) ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = ctx.lineCap = 'round';
  ctx.stroke();
}

function draw() {
  const d = window.devicePixelRatio || 1, w = canvas.width / d, h = canvas.height / d;
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!result) {
    strokes.forEach(s => path(s, '#1d4ed8', 4));
    return;
  }
  // Recadre pour que le dessin et la vraie France tiennent à l'écran.
  const all = result.chain.concat(result.overlay);
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), bw = Math.max(...xs) - x0, bh = Math.max(...ys) - y0;
  const k = Math.min((w - 32) / bw, (h - 32) / bh);
  const view = p => p.map(([x, y]) => [(x - x0) * k + (w - bw * k) / 2, (y - y0) * k + (h - bh * k) / 2]);
  path(view(result.overlay), '#e4572e', 3, true, 'rgba(228,87,46,.18)');
  path(view(result.chain), '#1d4ed8', 3, true);
}

function update() {
  $('undo').disabled = $('clear').disabled = $('validate').disabled = strokes.length === 0;
  draw();
}

function position(e) {
  const r = canvas.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}

canvas.addEventListener('pointerdown', e => {
  if (result || pointer !== null || e.button > 0) return;
  e.preventDefault();
  pointer = e.pointerId;
  canvas.setPointerCapture(pointer);
  current = [position(e)];
  strokes.push(current);
  $('hint').textContent = 'Relève le doigt quand tu veux, puis reprends.';
  update();
});

canvas.addEventListener('pointermove', e => {
  if (e.pointerId !== pointer) return;
  const p = position(e), last = current[current.length - 1];
  if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 2) return;
  current.push(p);
  draw();
});

function end(e) {
  if (e.pointerId !== pointer) return;
  pointer = null;
  if (current.length < 2) strokes.pop(); // un simple toucher ne compte pas
  update();
}
canvas.addEventListener('pointerup', end);
canvas.addEventListener('pointercancel', end);

function comment(score) {
  if (score >= 90) return 'Incroyable, tu es cartographe ?';
  if (score >= 75) return 'Très ressemblant !';
  if (score >= 55) return 'On reconnaît bien la France.';
  if (score >= 30) return 'Il y a de l’idée…';
  return 'Hmm, c’est un autre pays ?';
}

$('undo').onclick = () => { strokes.pop(); update(); };
$('clear').onclick = () => { strokes = []; update(); };
$('validate').onclick = () => {
  result = Score.evaluate(strokes, level === 'easy' ? SIMPLE : FRANCE, level);
  if (!result) { $('hint').textContent = 'Dessine le tour complet du pays avant de valider.'; return; }
  $('score').textContent = result.score + ' / 100';
  $('comment').textContent = comment(result.score);
  $('reallabel').textContent = level === 'easy' ? 'La France simplifiée' : 'La vraie France';
  $('result').hidden = $('again').hidden = false;
  $('tools').hidden = $('hint').hidden = $('north').hidden = $('levels').hidden = true;
  resize();
};
$('replay').onclick = () => {
  strokes = []; result = null;
  $('result').hidden = $('again').hidden = true;
  $('tools').hidden = $('hint').hidden = $('north').hidden = $('levels').hidden = false;
  $('hint').textContent = 'De tête, la métropole sans la Corse. Plusieurs traits possibles.';
  resize(); update();
};

new ResizeObserver(resize).observe(canvas);
update();
