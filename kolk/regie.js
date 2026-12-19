/* Kolk – Regie. Alles hängt am Scrollstand, nichts läuft von allein. Läuft auch per Doppelklick (file://):
   keine Module, kein fetch. Bilder werden nur gezeichnet, nie ausgelesen. Die Licht-Ebenen für die Glasuren liegen als
   data:-Bilder in licht/*.js, weil der Browser nur solche unter file:// in WebGL lässt. */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const wurzel = document.documentElement, film = wurzel.classList.contains('film');
const PUNKTE = window.KOLK_PUNKTE || {};
const klemm = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, weich = x => { x = klemm(x); return x * x * (3 - 2 * x); };
const misch = (a, b, t) => a + (b - a) * t;
const hoch = matchMedia('(max-aspect-ratio: 9/10)');
let fmt = hoch.matches ? 'm' : 'd';

/* ───────── Glasuren: eine Lampe auf einem Bogen ─────────
   Je Glasur 13 Renderings mit derselben Lampe in 13 Stellungen von links nach rechts, linear gerechnet und logarithmisch gespeichert.
   Gezeigt werden immer nur die zwei Nachbarn der gewünschten Stellung. Die Spiegelungen überlappen sich zu zwei Dritteln, deshalb
   wandert eine einzige über die Glasur. Im Schatten-Programm wird wie echtes Licht addiert, danach kommt die Filmkurve der anderen Bilder. */
const NAMEN = { B: 'Seladon', C: 'Tenmoku', A: 'Shino' };
const TEXTE = {
  B: 'Graugrün und glasig. Wenig Eisen, gebrannt fast ohne Sauerstoff.',
  C: 'Fast schwarz, an den Kanten rostbraun. Viel Eisen, das an dünnen Stellen durchkommt.',
  A: 'Milchig weiß, stellenweise warm überhaucht. Dick aufgetragen und seidenmatt, kleine Poren gehören dazu.' };
/* Lampenstärke je Glasur: Schwarz braucht mehr Licht, damit der Rost am Rand sichtbar wird */
const LAMPE = { B: 1.36, C: 1.85, A: 1.12 };
const BOGEN = 72; /* Grad nach jeder Seite, wie in blender/runde2.py */
const Licht = (() => {
  const daten = {}, warten = {}, laedt = {}, MAX = 12; /* so viele Stellungen liegen gleichzeitig im Grafikspeicher */
  let gl, prog, uni = {}, flaeche, cpu, lut, lutTex, tex = new Map(), bereitLut, lutLaedt;
  const bild = src => new Promise((ok, nein) => { const i = new Image(); i.onload = () => (i.decode ? i.decode().catch(() => {}) : Promise.resolve()).then(() => ok(i)); i.onerror = nein; i.src = src; });
  window.KOLK_LICHT = (f, g, d) => { const k = f + g; Promise.all(d.map(bild)).then(b => { daten[k] = b; (warten[k] || []).forEach(fn => fn()); }); };
  window.KOLK_LUT = d => { bereitLut = bild(d).then(b => { lut = b; }); };
  const skript = src => new Promise((ok, nein) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = nein; document.head.append(s); });
  const laden = (f, g) => laedt[f + g] || (laedt[f + g] = (lutLaedt || (lutLaedt = skript('licht/film.js').then(() => bereitLut)))
    .then(() => new Promise((ok, nein) => { (warten[f + g] = warten[f + g] || []).push(ok); skript(`licht/bogen-${f}-${g}.js`).catch(nein); })).catch(e => { delete laedt[f + g]; throw e; }));
  const VS = 'attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
  const FS = `precision highp float;varying vec2 v;uniform sampler2D a0,a1,b0,b1,film;uniform vec4 w;uniform float korn;
  const float L=9.002815;vec3 lin(vec3 e){return (exp2(e*L)-1.)/64.;}
  vec3 tab(vec3 e){float n=33.;e=clamp(e,0.,1.)*(n-1.);float z=floor(e.b),f=e.b-z;vec2 q=vec2(e.r+.5,(e.g+.5)/n);
    vec3 x=texture2D(film,vec2((q.x+z*n)/(n*n),q.y)).rgb,y=texture2D(film,vec2((q.x+min(z+1.,n-1.)*n)/(n*n),q.y)).rgb;return mix(x,y,f);}
  float r(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
  void main(){vec3 c=lin(texture2D(a0,v).rgb)*w.x+lin(texture2D(a1,v).rgb)*w.y+lin(texture2D(b0,v).rgb)*w.z+lin(texture2D(b1,v).rgb)*w.w;
    gl_FragColor=vec4(tab(log2(c*64.+1.)/L)+(r(gl_FragCoord.xy)-.5)*korn,1.);}`;
  function start() {
    if (flaeche) return; flaeche = document.createElement('canvas');
    gl = window.KOLK_OHNE_WEBGL ? null : flaeche.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    if (gl) try {
      const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(o); gl.attachShader(prog, o); };
      prog = gl.createProgram(); sh(gl.VERTEX_SHADER, VS); sh(gl.FRAGMENT_SHADER, FS); gl.linkProgram(prog); gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const l = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
      ['a0', 'a1', 'b0', 'b1', 'film'].forEach((n, i) => gl.uniform1i(gl.getUniformLocation(prog, n), i));
      ['w', 'korn'].forEach(n => { uni[n] = gl.getUniformLocation(prog, n); });
      flaeche.addEventListener('webglcontextlost', () => { gl = null; tex.clear(); lutTex = null; flaeche = document.createElement('canvas'); cpu = null; });
    } catch (e) { gl = null; flaeche = document.createElement('canvas'); }
  }
  const textur = (img, t = gl.createTexture()) => { gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, img !== lut);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    for (const [k, w] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, w); return t; };
  /* Stellung in den Grafikspeicher holen, die am längsten ungenutzte macht Platz */
  function stellung(k, i) {
    const n = k + i; let t = tex.get(n); if (t) { tex.delete(n); tex.set(n, t); return t; }
    let alt; if (tex.size >= MAX) { const [e, x] = tex.entries().next().value; tex.delete(e); alt = x; }
    t = textur(daten[k][i], alt); tex.set(n, t); return t;
  }
  const lage = (k, r) => { const n = daten[k].length - 1, p = klemm(r) * n, i = Math.min(Math.floor(p), n - 1); return [i, p - i]; };
  /* von/nach = Glasur, m = Übergang 0..1, r = Richtung 0 (links) … 1 (rechts), e = Helligkeit der Lampe */
  function zeichne(f, von, nach, m, r, e = 1) {
    start(); const A = daten[f + nach] && m > 0 ? nach : von, ka = f + von, kb = f + A; if (!daten[ka] || !lut) return null;
    const b0 = daten[ka][0], br = b0.naturalWidth, ho = b0.naturalHeight, [i, t] = lage(ka, r), u = A === von ? 0 : m;
    const w = [(1 - t) * (1 - u) * LAMPE[von], t * (1 - u) * LAMPE[von], (1 - t) * u * LAMPE[A], t * u * LAMPE[A]].map(x => x * e);
    if (!gl) return zeichneCpu(ka, kb, i, w, br, ho);
    if (flaeche.width !== br || flaeche.height !== ho) { flaeche.width = br; flaeche.height = ho; gl.viewport(0, 0, br, ho); }
    if (!lutTex) lutTex = textur(lut);
    [stellung(ka, i), stellung(ka, i + 1), stellung(kb, i), stellung(kb, i + 1), lutTex].forEach((x, n) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, x); });
    gl.uniform4f(uni.w, ...w); gl.uniform1f(uni.korn, 1.6 / 255); gl.drawArrays(gl.TRIANGLES, 0, 3); return flaeche;
  }
  /* Ersatz ohne WebGL: dieselbe Rechnung in kleiner Auflösung auf dem Prozessor */
  function zeichneCpu(ka, kb, i, w, br, ho) {
    const s = .4, W = Math.round(br * s), H = Math.round(ho * s), N = 33;
    if (!cpu) { cpu = { px: new Map(), tab: new Float32Array(256) }; for (let n = 0; n < 256; n++) cpu.tab[n] = (2 ** (n / 255 * 9.002815) - 1) / 64; const c = document.createElement('canvas'); c.width = N * N; c.height = N; const x = c.getContext('2d'); x.drawImage(lut, 0, 0); cpu.lut = x.getImageData(0, 0, N * N, N).data; }
    const lies = (k, n) => { const id = k + n; if (!cpu.px.has(id)) { if (cpu.px.size > 26) cpu.px.clear(); const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.drawImage(daten[k][n], 0, 0, W, H); cpu.px.set(id, x.getImageData(0, 0, W, H).data); } return cpu.px.get(id); };
    flaeche.width = W; flaeche.height = H; const x = flaeche.getContext('2d'), aus = x.createImageData(W, H), o = aus.data, T = cpu.tab, L = cpu.lut;
    const q = [[ka, i], [ka, i + 1], [kb, i], [kb, i + 1]].map((a, n) => [w[n], a]).filter(a => a[0] > 1e-4).map(([g, a]) => [g, lies(...a)]), e = [0, 0, 0];
    for (let p = 0; p < o.length; p += 4) { /* zwischen den acht Nachbarn der Farbtabelle mitteln, sonst entstehen Ringe auf der Wand */
      for (let c = 0; c < 3; c++) { let v = 0; for (const [g, d] of q) v += g * T[d[p + c]]; e[c] = Math.min(N - 1.001, Math.log2(v * 64 + 1) / 9.002815 * (N - 1)); }
      const r0 = e[0] | 0, g0 = e[1] | 0, b0 = e[2] | 0, r = e[0] - r0, g = e[1] - g0, b = e[2] - b0, j = (g0 * N * N + b0 * N + r0) * 4, jg = j + N * N * 4, jb = N * 4, k = Math.random() - .5;
      for (let c = 0; c < 3; c++) { const u = j + c, v = jg + c; o[p + c] = k + ((L[u] * (1 - r) + L[u + 4] * r) * (1 - g) + (L[v] * (1 - r) + L[v + 4] * r) * g) * (1 - b) + ((L[u + jb] * (1 - r) + L[u + jb + 4] * r) * (1 - g) + (L[v + jb] * (1 - r) + L[v + jb + 4] * r) * g) * b; }
      o[p + 3] = 255;
    }
    x.putImageData(aus, 0, 0); return flaeche;
  }
  return { laden, zeichne, da: (f, g) => !!daten[f + g] && !!lut };
})();

/* Zustand der Glasur-Bühne (Film und ruhige Fassung). frei = der Besucher führt das Licht, vorher führt es der Scrollstand */
const G = { von: 'B', nach: 'B', m: 1, r: .26, zr: .26, frei: false };
let neuMalen = () => {};
const regler = $('#richtung'), wort = $('#richtung-wort');
const wortFuer = r => r < .17 ? 'von links' : r < .41 ? 'von halb links' : r < .59 ? 'von vorn' : r < .83 ? 'von halb rechts' : 'von rechts';
function richtung(r, ausRegler) { G.zr = klemm(r); const t = wortFuer(G.zr); if (!ausRegler) regler.value = Math.round(G.zr * 100); if (wort.textContent !== t) { wort.textContent = t; regler.setAttribute('aria-valuetext', t); } neuMalen(); }
regler.addEventListener('input', () => { G.frei = true; richtung(regler.value / 100, true); });
const glasur = () => $('input[name=glasur]:checked').value;
$$('input[name=glasur]').forEach(i => {
  const holen = () => Licht.laden(fmt, i.value).catch(() => {}); i.addEventListener('focus', holen); i.closest('label').addEventListener('pointerenter', holen); /* schon beim Hinzeigen laden */
  i.addEventListener('change', () => {
    const g = i.value; $('#glasurtext').textContent = TEXTE[g]; $$('[data-glasurname]').forEach(e => { e.textContent = NAMEN[g]; }); $('#a-glasur').value = g;
    const l = i.closest('label'); l.classList.toggle('laedt', !Licht.da(fmt, g));
    Licht.laden(fmt, g).then(() => { l.classList.remove('laedt'); if (glasur() !== g) return; G.von = G.m >= .5 ? G.nach : G.von; G.nach = g; G.m = 0; neuMalen(); }).catch(() => l.classList.remove('laedt'));
  });
});

/* ───────── Dialoge ───────── */
const anfrage = $('#anfrage'), menue = $('#menue'), formular = $('form', anfrage), danke = $('.danke', anfrage), fehler = $('#a-fehler');
$$('[data-anfragen]').forEach(b => b.addEventListener('click', () => { formular.hidden = false; danke.hidden = true; fehler.textContent = ''; $('#a-glasur').value = glasur(); anfrage.showModal(); }));
$$('[data-zu]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
$('[data-menue]').addEventListener('click', () => menue.showModal());
$$('a', menue).forEach(a => a.addEventListener('click', () => menue.close()));
anfrage.addEventListener('click', e => { if (e.target === anfrage) anfrage.close(); });
formular.addEventListener('submit', e => {
  e.preventDefault(); const n = $('#a-name'), m = $('#a-mail'), okN = !!n.value.trim(), okM = m.value.trim() && m.checkValidity();
  n.setAttribute('aria-invalid', !okN); m.setAttribute('aria-invalid', !okM);
  if (!okN || !okM) { fehler.textContent = !okN ? 'Bitte tragen Sie einen Namen ein.' : 'Bitte prüfen Sie die E-Mail-Adresse.'; (okN ? m : n).focus(); return; }
  $('#a-danke').textContent = `${n.value.trim()}, Kolk 07 in ${NAMEN[$('#a-glasur').value]}, 420 €.`;
  formular.hidden = true; danke.hidden = false; danke.focus(); formular.reset();
});

/* ───────── Ruhige Fassung: nur die Glasuren sind beweglich ───────── */
if (!film) {
  const c = $('#licht-ruhig'), x = c.getContext('2d');
  const male = () => { G.von = G.nach; G.m = 1; const f = Licht.zeichne(fmt, G.nach, G.nach, 1, G.zr); if (!f) return; if (c.width !== f.width || c.height !== f.height) { c.width = f.width; c.height = f.height; } x.drawImage(f, 0, 0); };
  neuMalen = male;
  new IntersectionObserver((e, o) => { if (e.some(i => i.isIntersecting)) { o.disconnect(); Licht.laden(fmt, 'B').then(male).catch(() => {}); } }, { rootMargin: '600px' }).observe(c);
  return;
}

/* ───────── Film ───────── */
const buehne = $('#buehne'), kopf = $('#kopf'); buehne.prepend(kopf); /* Kopf gehört zum Bild und rollt am Ende mit ihm weg */
const bahn = $('#bahn'), cv = $('#film'), mal = cv.getContext('2d', { alpha: false }); let cx = mal;
/* Strecken in vh. Halte heißen …_h */
const PLAN = {
  d: { k0: 30, dreh: 66, dreh_h: 30, nah: 38, nah_h: 34, naht: 11, ton: 72, ton_h: 34, schrueh: 20, schrueh_h: 32, roh: 20, roh_h: 30, ofen: 20, ofen_h: 30, auf: 42, auf_h: 46, tisch: 26, linien: 18, linien_h: 36, licht: 26, licht_h: 74, fuss: 36, fuss_h: 26, rueck: 56, zwoelf_h: 42 },
  m: { k0: 26, dreh: 56, dreh_h: 30, nah: 36, nah_h: 34, naht: 11, ton: 62, ton_h: 34, schrueh: 20, schrueh_h: 36, roh: 20, roh_h: 32, ofen: 20, ofen_h: 30, auf: 38, auf_h: 46, tisch: 26, linien: 16, linien_h: 36, licht: 24, licht_h: 68, fuss: 34, fuss_h: 26, rueck: 46, zwoelf_h: 36 } };
let A = {}, E = {}, GES = 0;
const strecke = () => { let s = 0; A = {}; E = {}; for (const [k, l] of Object.entries(PLAN[fmt])) { A[k] = s; s += l; E[k] = s; } GES = s; };
const in_ = (k, v) => klemm((v - A[k]) / (E[k] - A[k]));
const rampe = (v, a, b) => klemm((v - a) / (b - a));

/* Bilder */
const ANZAHL = { sonne: { d: 72, m: 48 }, nah: { d: 26, m: 18 }, ton: { d: 60, m: 40 }, auf: { d: 32, m: 24 }, rueck: { d: 34, m: 24 } }, SCHARF = { d: 19, m: 13 };
let V = {}, schmutz = true;
const lade = src => { const i = new Image(); i.decoding = 'async'; const o = { i, ok: false }; i.onload = () => { (i.decode ? i.decode().catch(() => {}) : Promise.resolve()).then(() => { o.ok = true; schmutz = true; weck(); }); }; i.src = src; return o; };
class Bild { constructor(n) { this.n = n; } hol() { this.o = this.o || lade(`img/${this.n}-${fmt}.webp`); return this.o; } get da() { return !!this.o && this.o.ok; } get quelle() { this.hol(); return this.da ? this.o.i : null; } }
class Folge {
  constructor(n) { this.n = ANZAHL[n][fmt]; this.p = `img/${n}-${fmt}/`; this.f = []; }
  hol() { if (this.gestartet) return; this.gestartet = true; const dran = new Set(); let q = [];
    for (const s of [this.n - 1, 8, 4, 2, 1]) for (let i = 0; i < this.n; i += s) if (!dran.has(i)) { dran.add(i); q.push(i); }
    let offen = 0; const weiter = () => { while (offen < 8 && q.length) { const i = q.shift(); offen++; const o = lade(this.p + String(i).padStart(3, '0') + '.webp'); this.f[i] = o; const f = () => { offen--; weiter(); }; o.i.addEventListener('load', f, { once: true }); o.i.addEventListener('error', f, { once: true }); } }; weiter(); }
  fenster(k) { /* Nachbarn vorwärmen. Kein createImageBitmap: damit stürzte der Tab beim schnellen Vor und Zurück ab (16.12.) */
    if (k === this.warm) return; this.warm = k; for (let d = 1; d <= 4; d++) for (const i of [k + d, k - d]) { const o = this.f[i]; if (o && o.ok && o.i.decode) o.i.decode().catch(() => {}); } }
  bild(k) { this.hol(); k = klemm(Math.round(k), 0, this.n - 1); this.fenster(k);
    for (let d = 0; d < this.n; d++) for (const i of d ? [k - d, k + d] : [k]) { const o = this.f[i]; if (o && o.ok) return { q: o.i, i }; } return null; }
}
const anlegen = () => { V = { k0: new Bild('k0'), makro: new Bild('makro'), nass: new Bild('nass'), schrueh: new Bild('schrueh'), roh: new Bild('roh'), ofen: new Bild('ofen'), fertig: new Bild('fertig'), rissig: new Bild('rissig'), tisch: new Bild('tisch'), fussL: new Bild('fuss-leer'), fussS: new Bild('fuss-stempel'), sonne: new Folge('sonne'), nah: new Folge('nah'), ton: new Folge('ton'), auf: new Folge('auf'), rueck: new Folge('rueck'), zwoelf: new Bild('zwoelf') }; };
/* wann was geladen wird: Szene und Vorlauf in vh */
const LADEN = [['sonne', 'k0', 0], ['rissig', 'dreh', 10], ['nah', 'dreh_h', 90], ['makro', 'nah_h', 130], ['ton', 'naht', 150], ['nass', 'ton_h', 120], ['schrueh', 'schrueh', 130], ['roh', 'roh', 130], ['ofen', 'ofen', 130], ['auf', 'auf', 190], ['fertig', 'auf_h', 160], ['tisch', 'tisch', 130], ['fussL', 'fuss', 170], ['fussS', 'fuss', 170], ['rueck', 'fuss', 120], ['zwoelf', 'rueck', 60]];

/* Bildfläche */
let B = 1, H = 1, K = 1, kar = { x: 0, y: 0, w: 1, h: 1 };
const MASS = { d: [16, 9, .5, .56], m: [9, 16, .5, .72] };
function messen() {
  B = buehne.clientWidth; H = buehne.clientHeight; K = Math.min(devicePixelRatio || 1, 2, 2560 / Math.max(B, H)); K = Math.max(K, 1);
  const w = Math.round(B * K), h = Math.round(H * K); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const [a, b, fx, fy] = MASS[fmt], s = Math.max(B / a, H / b); kar = { w: a * s, h: b * s, x: (B - a * s) * fx, y: (H - b * s) * fy };
  bahn.style.height = Math.round(H * (GES / 100 + 1)) + 'px'; schmutz = true;
}
const px = ([x, y]) => [kar.x + x * kar.w, kar.y + y * kar.h];
/* Bild deckend zeichnen. z = {s, ax, ay}: Vergrößerung s, bei der der Bildpunkt (ax,ay) auf (zx,zy) landet */
function zeichne(q, a = 1, z) {
  if (!q || a <= 0) return; let { x, y, w, h } = kar;
  if (z) { const nx = kar.x + z.zx * kar.w - z.ax * kar.w * z.s, ny = kar.y + z.zy * kar.h - z.ay * kar.h * z.s; x = nx; y = ny; w *= z.s; h *= z.s; }
  cx.globalAlpha = Math.min(a, 1); cx.drawImage(q, x * K, y * K, w * K, h * K); cx.globalAlpha = 1;
}
/* zwischen zwei Bildern einer Folge überblenden: der Sonnenstreifen wandert ohne Stufen */
function ueber(folge, t, a = 1) {
  const i = Math.min(Math.floor(t), folge.n - 1), f = t - i, p = folge.bild(i); if (!p) return; zeichne(p.q, a);
  if (f > .02 && i + 1 < folge.n) { const o = folge.f[i + 1]; if (o && o.ok && p.i === i) zeichne(o.i, f * a); }
}
/* Folge als Licht auf das Vorhandene addieren (Laden geht auf, während der Ofen noch glüht) */
function licht(folge, t) {
  const i = Math.min(Math.floor(t), folge.n - 1), f = t - i, p = folge.bild(i); if (!p) return; const o = folge.f[i + 1], mit = f > .02 && o && o.ok && p.i === i;
  cx.globalCompositeOperation = 'lighter'; zeichne(p.q, mit ? 1 - f : 1); if (mit) zeichne(o.i, f); cx.globalCompositeOperation = 'source-over';
}
/* Glut: das Ofenbild wird dunkler und roter */
function auskuehlen(a) {
  const k = 1 - rampe(a, 0, .62); dunkel(1, '#000'); if (k <= 0) return; zeichne(V.ofen.quelle, k ** 1.5);
  if (k < 1) { cx.globalCompositeOperation = 'multiply'; dunkel(1, `rgb(255,${Math.round(255 * (.6 + .4 * k))},${Math.round(255 * (.35 + .65 * k))})`); cx.globalCompositeOperation = 'source-over'; }
}
/* Kopfzeile ohne Kasten: je Szene helle oder dunkle Schrift. Wo die Farbe allein nicht trägt, liegt ein weicher Schatten von oben über dem Bild */
const oben = a => { if (a < .003) return; const h = Math.max(H * .44, 170) * K, g = cx.createLinearGradient(0, 0, 0, h); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(13,9,7,${a * (1 - weich(i / 8))})`); cx.fillStyle = g; cx.fillRect(0, 0, cv.width, h); };
const ecke = a => { if (a < .003) return; const r = cv.width * .62, g = cx.createRadialGradient(cv.width, 0, 0, cv.width, 0, r); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(13,9,7,${a * (1 - weich(i / 8))})`); cx.fillStyle = g; cx.fillRect(cv.width - r, 0, r, r); };
/* Wechselpunkte in vh ab Szenenbeginn: zwischen [an, aus] ist die Schrift hell. l = Marke, r = Knopf oder Menü, w = die drei Menüwörter einzeln (der Gefäßrand
   läuft unter ihnen durch), s = Schatten [an von, an bis, aus von, aus bis, Stärke], e = Schatten nur in der rechten Ecke. Alle Wechsel liegen in der Bewegung */
const KOPF = {
  d: { nah: { r: [0, 0], l: [0, 0], w: [[16.4, 19.2], [17.8, 20.2], [18.6, 21.7]] },
    ton: { r: [-3, 39.4], l: [-1.4, 38.5], w: [[-2.6, 39.4], [-3.3, 39.4], [-3.8, 39.4]], s: [-5, .5, 36.5, 40, .41] },
    rueck: { r: [-9, 34.6], l: [-9, 34.6], s: [0, 20, 33, 37, .58] } },
  m: { nah: { r: [15.6, 19.2], l: [0, 0] },
    ton: { r: [-3.5, 12.6], l: [6.6, 12.6], s: [5.5, 7.5, 11, 14.5, .35], e: [-5, -2.5, 8, 12, .3] },
    rueck: { r: [-9, 25.4], l: [-9, 25.4], s: [-1, 14, 24.2, 27.6, .58] } } };
const SPAETER = { ton: 18, rueck: 1.6 }; /* Tablet hochkant: Wanne und Gefäße stehen länger hinter der Kopfzeile */
const drin = (x, w, d) => x > w[0] && x - d < w[1], woerter = $$('.kopf nav a'), kraft = (x, s, d) => s[4] * weich(rampe(x, s[0], s[1])) * (1 - weich(rampe(x - d, s[2], s[3])));
const dunkel = (a, farbe = '#0d0907') => { if (a <= 0) return; cx.globalAlpha = Math.min(a, 1); cx.fillStyle = farbe; cx.fillRect(0, 0, cv.width, cv.height); cx.globalAlpha = 1; };
/* Fahrt ohne Stufen: Zwischen zwei Bildern wird das weitere Bild im Maß der echten Kamera vergrößert.
   L[i] = [x, y, Maß] oder [x, y, Maß, x', y', Maß'] mit demselben Punkt im nächsten Bild */
function fahrt(folge, name, t) {
  const L = PUNKTE[name + '-' + fmt], n = folge.n; t = klemm(t, 0, n - 1); const i = Math.min(Math.floor(t), n - 2), f = t - i; if (!L) { const b = folge.bild(t); return b && zeichne(b.q); }
  const a = L[i].slice(0, 3), b = L[i].length > 3 ? L[i].slice(3) : L[i + 1], weit = f < 1e-3 ? i : f > .999 ? i + 1 : a[2] <= b[2] ? i : i + 1, r = folge.bild(weit); if (!r) return; if (r.i !== weit) return zeichne(r.q);
  const s = Math.exp(misch(Math.log(a[2]), Math.log(b[2]), f)), g = Math.abs(b[2] - a[2]) < 1e-5 ? f : (s - a[2]) / (b[2] - a[2]), zx = misch(a[0], b[0], g), zy = misch(a[1], b[1], g), W = weit === i ? a : b, z = s / W[2];
  zeichne(r.q, 1, z > 1.0005 ? { s: z, ax: W[0], ay: W[1], zx, zy } : undefined);
}
/* Wischkante über ein Hilfsbild: q wird nur oberhalb der Kante gezeigt */
const hilf = document.createElement('canvas'), hx = hilf.getContext('2d');
function wischen(q, t, weite, bogen, oben, unten) {
  if (!q || t <= 0) return; if (t >= 1) return zeichne(q);
  if (hilf.width !== cv.width || hilf.height !== cv.height) { hilf.width = cv.width; hilf.height = cv.height; }
  const y0 = (kar.y + oben * kar.h) * K, y1 = (kar.y + unten * kar.h) * K, d = weite * kar.h * K, y = misch(y0 - d, y1 + d, t);
  hx.globalCompositeOperation = 'source-over'; hx.clearRect(0, 0, hilf.width, hilf.height);
  if (bogen) { /* Kante folgt der Rundung des Gefäßes */
    const m = PUNKTE['masse-' + fmt], mx = (kar.x + m.m0[0] * kar.w) * K, r = (m.br[0] - m.bl[0]) / 2 * kar.w * K * 1.05, k = r * Math.sin(6 * Math.PI / 180);
    hx.filter = `blur(${Math.max(1, d * .5)}px)`; hx.fillStyle = '#000'; hx.beginPath(); hx.moveTo(-60, -60); hx.lineTo(hilf.width + 60, -60); hx.lineTo(hilf.width + 60, y - k); hx.lineTo(mx + r, y - k); hx.ellipse(mx, y - k, r, k * 2, 0, 0, Math.PI); hx.lineTo(-60, y - k); hx.closePath(); hx.fill(); hx.filter = 'none';
  } else { const g = hx.createLinearGradient(0, y - d, 0, y + d); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(0,0,0,${1 - weich(i / 8)})`); hx.fillStyle = g; hx.fillRect(0, 0, hilf.width, hilf.height); }
  hx.globalCompositeOperation = 'source-in'; hx.drawImage(q, kar.x * K, kar.y * K, kar.w * K, kar.h * K); cx.drawImage(hilf, 0, 0);
}

/* Das Möbel wechselt im Schatten: Ein breiter, weicher Schatten zieht von links nach rechts durchs Bild. Hinter ihm steht schon das neue Bild,
   die Naht liegt im dunkelsten Teil. Das Gefäß steht in beiden Bildern auf demselben Punkt. */
function schatten(q, t, z) {
  if (!q || t <= 0) return; if (t >= 1) return zeichne(q, 1, z);
  if (hilf.width !== cv.width || hilf.height !== cv.height) { hilf.width = cv.width; hilf.height = cv.height; }
  const W = cv.width, Hh = cv.height, b = (fmt === 'm' ? .85 : .50) * W, x = misch(-b, W + b, t), k = .10 * Hh; /* Kante leicht gekippt wie ein Giebel */
  const lauf = (c, x0, x1) => { const m = (x0 + x1) / 2, h = (x1 - x0) / 2, n = 2 * k / Hh; return c.createLinearGradient(m - h, Hh / 2 - h * n, m + h, Hh / 2 + h * n); };
  const g = lauf(hx, x - b * .16, x + b * .16); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(0,0,0,${1 - weich(i / 8)})`);
  hx.globalCompositeOperation = 'source-over'; hx.clearRect(0, 0, W, Hh); hx.fillStyle = g; hx.fillRect(0, 0, W, Hh);
  hx.globalCompositeOperation = 'source-in'; const alt = cx; cx = hx; hx.globalCompositeOperation = 'source-in'; zeichne(q, 1, z); cx = alt; cx.drawImage(hilf, 0, 0);
  /* Schatten: unten am Möbel fast schwarz, oben an der Wand nur ein Hauch, dort ändert sich nichts und die Navigation bleibt lesbar */
  hx.globalCompositeOperation = 'source-over'; hx.clearRect(0, 0, W, Hh); const d = lauf(hx, x - b, x + b); for (let i = 0; i <= 16; i++) { const u = Math.abs(i / 8 - 1); d.addColorStop(i / 16, `rgba(9,7,5,${weich((1 - u) / .78)})`); } hx.fillStyle = d; hx.fillRect(0, 0, W, Hh);
  hx.globalCompositeOperation = 'destination-in'; const e = hx.createLinearGradient(0, kar.y * K, 0, (kar.y + kar.h) * K), [w1, w2, m1, m2] = fmt === 'm' ? [.07, .34, .46, .72] : [.07, .30, .42, .66];
  for (let i = 0; i <= 24; i++) { const y = i / 24; e.addColorStop(y, `rgba(0,0,0,${misch(misch(.22, .70, weich(rampe(y, w1, w2))), .965, weich(rampe(y, m1, m2)))})`); } hx.fillStyle = e; hx.fillRect(0, 0, W, Hh);
  cx.drawImage(hilf, 0, 0);
}

/* Text: Deckkraft als Funktion des Scrollstands, nichts fliegt ein */
const texte = {}; $$('[data-szene]').forEach(e => { texte[e.dataset.szene] = e; });
const TEXT = () => ({ start: [-9, -8, A.dreh + 2, A.dreh + 14], dreh: [E.dreh - 8, E.dreh + 1, A.nah, A.nah + 9], makro: [E.nah - 6, E.nah + 3, A.naht - 3, A.naht + 5], ton: [E.ton - 13, E.ton - 2, A.schrueh, A.schrueh + 8],
  schrueh: [E.schrueh - 7, E.schrueh + 1, A.roh, A.roh + 8], roh: [E.roh - 7, E.roh + 1, A.ofen, A.ofen + 8], fertig: [A.auf_h + 1, A.auf_h + 9, A.tisch, A.tisch + 8], masse: [A.linien - 6, A.linien + 3, A.licht, A.licht + 8], licht: [E.licht - 10, E.licht, A.fuss, A.fuss + 9], fuss: [E.fuss - 3, E.fuss + 5, A.rueck, A.rueck + 9], schluss: [E.rueck - 9, E.rueck + 1, 1e6, 1e6 + 1] });
const sicht = (r, v) => Math.min(rampe(v, r[0], r[1]), 1 - rampe(v, r[2], r[3]));
let TX = {};

/* Temperatur über die Strecke: Schrühbrand 950 °C, Glattbrand 1.280 °C */
const temperatur = v => 20 + 930 * Math.sin(Math.PI * rampe(v, A.schrueh, E.schrueh)) ** 2 + 1260 * weich(rampe(v, A.ofen + 3, E.ofen + 4)) * (1 - weich(rampe(v, A.auf, E.auf - 4)));
const werdegang = $('#werdegang'), kurve = $('#kurve'), kSvg = $('svg', kurve), grund = $('.grund', kurve), wegP = $('.weg', kurve), punkt = $('ellipse', kurve), gradE = $('#grad'), schritte = $$('#schritte li');
/* vier gleich breite Abschnitte: Drehen, Schrühbrand, Glasieren, Glattbrand */
const kx = v => { const g = [A.ton, A.schrueh, A.roh, A.ofen, E.auf]; for (let i = 0; i < 4; i++) if (v <= g[i + 1] || i === 3) return (i + rampe(v, g[i], g[i + 1])) * 110; }, ky = v => 66 - (temperatur(v) - 20) / 1260 * 58;
function kurveBauen() { let d = ''; for (let i = 0; i <= 220; i++) { const v = misch(A.ton, E.auf, i / 220); d += (i ? 'L' : 'M') + kx(v).toFixed(1) + ' ' + ky(v).toFixed(1); } grund.setAttribute('d', d); wegP.setAttribute('d', d); }
let schritt = -1;
function kurveSetzen(v) {
  const tb = E.ton - A.ton, o = Math.min(rampe(v, A.ton + .70 * tb, A.ton + .82 * tb), /* der Blick von oben bleibt frei von Schrift */ 1 - rampe(v, A.tisch, A.tisch + 8)); if (kurve._o !== o) { kurve._o = o; werdegang.style.opacity = kurve.style.opacity = o; } if (o <= 0) return;
  const x = kx(v); punkt.setAttribute('cx', x); punkt.setAttribute('cy', ky(v)); schnitt.setAttribute('width', x);
  const i = v < A.schrueh ? 0 : v < A.roh ? 1 : v < A.ofen ? 2 : 3; if (i !== schritt) { schritt = i; schritte.forEach((e, n) => e.classList.toggle('jetzt', n === i)); kurve.style.setProperty('--schritt', i); }
  const g = (Math.round(temperatur(v) / 10) * 10).toLocaleString('de-DE'); if (gradE.textContent !== g) gradE.textContent = g;
}
const NS = 'http://www.w3.org/2000/svg', el = (n, a, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t) e.textContent = t; return e; };
const schnittPfad = el('clipPath', { id: 'bis' }), schnitt = el('rect', { x: 0, y: -10, width: 0, height: 100 }); schnittPfad.append(schnitt); kSvg.prepend(schnittPfad); wegP.style.clipPath = 'url(#bis)';

/* Maßlinien aus der Render-Kamera */
const svg = $('#linien'); let striche = [];
function linienBauen() {
  const m = PUNKTE['tisch-' + fmt] || PUNKTE['masse-' + fmt]; svg.textContent = ''; striche = []; if (!m) return;
  const P = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, px(v)])), eng = fmt === 'm', t = 6;
  const strich = (a, b, von, bis) => { const l = el('line', { x1: a[0], y1: a[1], x2: a[0], y2: a[1] }); svg.append(l); striche.push(q => { const f = weich(rampe(q, von, bis)); l.setAttribute('x2', misch(a[0], b[0], f)); l.setAttribute('y2', misch(a[1], b[1], f)); l.style.opacity = f > 0 ? 1 : 0; }); };
  const schrift = (x, y, s, von, anker = 'middle', dreh) => { const e = el('text', { x, y, 'text-anchor': anker, ...(dreh ? { transform: `rotate(-90 ${x} ${y})` } : {}) }, s); svg.append(e); striche.push(q => { e.style.opacity = rampe(q, von, von + .12); }); };
  const hx0 = P.h0[0] + (P.h1[1] < 48 ? 20 : 0); strich([hx0, P.h0[1]], [hx0, P.h1[1]], 0, .5); strich([hx0 - t, P.h0[1]], [P.fl[0] - 6, P.h0[1]], 0, .2); strich([hx0 - t, P.h1[1]], [P.h1[1] < 48 ? hx0 + t : P.ol[0] - 6, P.h1[1]], .4, .6); /* Querformat: nicht durch die Kopfzeile */ eng ? schrift(hx0 + 7, misch(P.h1[1], P.h0[1], .2), '284', .45, 'start') : schrift(hx0 - 12, (P.h0[1] + P.h1[1]) / 2, '284', .45, 'middle', true);
  const oy = P.ol[1] - (eng ? 16 : 24); if (oy > 24) { strich([P.ol[0], oy], [P.or_[0], oy], .3, .55); for (const x of [P.ol[0], P.or_[0]]) strich([x, oy - t], [x, oy + t], .3, .4); schrift((P.ol[0] + P.or_[0]) / 2, oy - 10, 'Ø 87', .5); }
  strich(P.bl, P.br, .4, .7); schrift((P.bl[0] + P.br[0]) / 2 + (P.bl[0] - P.br[0]) * .05, P.br[1] - 10, 'Ø 194', .6);
  const fy = P.fl[1] + (eng ? 22 : 34); strich([P.fl[0], fy], [P.fr[0], fy], .5, .75); for (const x of [P.fl[0], P.fr[0]]) strich([x, fy - t], [x, fy + t], .5, .6); schrift((P.fl[0] + P.fr[0]) / 2, fy + 20, 'Ø 97', .7);
  const bx = P.b0[0] + (eng ? 18 : 40); /* Buchrücken liegt dahinter */ strich([bx, P.b0[1]], [bx, P.b1[1]], .6, .95); for (const y of [P.b0[1], P.b1[1]]) strich([bx - t, y], [bx + t, y], .6, .7); schrift(bx + (eng ? 15 : 20), P.b0[1] * .30 + P.b1[1] * .70, eng ? 'Buch 210' : 'Buch, 210 mm', .85, 'middle', true);
}

/* Wort wird Stempel: KOLK verlässt den Kopf und liegt am Ende in der gekrümmten Fläche */
const wortE = $('#wort'), marke = $('.marke'); const INK = [8.6, 18.4, 284.7, 84.4]; /* Schriftkante bei 100 px Schriftgröße */
function homographie(q) { /* Rechteck INK -> vier Ecken lo, ro, ru, lu */
  const [x0, y0, x1, y1] = INK, [a, b, c, d] = q, s = a[0] - b[0] + c[0] - d[0], t = a[1] - b[1] + c[1] - d[1], dx1 = b[0] - c[0], dx2 = d[0] - c[0], dy1 = b[1] - c[1], dy2 = d[1] - c[1], D = dx1 * dy2 - dx2 * dy1, g = (s * dy2 - dx2 * t) / D, h = (dx1 * t - s * dy1) / D;
  const M = [b[0] - a[0] + g * b[0], d[0] - a[0] + h * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + h * d[1], a[1], g, h, 1], w = 1 / (x1 - x0), k = 1 / (y1 - y0);
  const N = [M[0] * w, M[1] * k, M[2] - M[0] * w * x0 - M[1] * k * y0, M[3] * w, M[4] * k, M[5] - M[3] * w * x0 - M[4] * k * y0, M[6] * w, M[7] * k, 1 - M[6] * w * x0 - M[7] * k * y0];
  return `matrix3d(${[N[0], N[3], 0, N[6], N[1], N[4], 0, N[7], 0, 0, 1, 0, N[2], N[5], 0, N[8]].map(x => +x.toPrecision(8)).join()})`; }
let markenEcken;
function markeMessen() { const q = buehne.getBoundingClientRect(), m = marke.getBoundingClientRect(), r = { left: m.left - q.left, top: m.top - q.top }; const f = 19 / 100, y = r.top + (44 - 19) / 2; markenEcken = [[r.left + INK[0] * f, y + INK[1] * f], [r.left + INK[2] * f, y + INK[1] * f], [r.left + INK[2] * f, y + INK[3] * f], [r.left + INK[0] * f, y + INK[3] * f]]; }

/* Handy: Werkbank mit Buch braucht einen weiteren Ausschnitt. q = 0 deckungsgleich mit den anderen Bildern, 1 = ganzer Rahmen */
function rahmen(q) {
  const T = PUNKTE['tisch-m'], M = PUNKTE['masse-m']; if (fmt !== 'm' || !T || !M || q >= 1) return undefined;
  const s1 = (M.br[0] - M.bl[0]) / (T.br[0] - T.bl[0]), s = Math.exp(misch(Math.log(s1), 0, q)), g = (s1 - s) / (s1 - 1); return { s, ax: T.m0[0], ay: T.m0[1], zx: misch(M.m0[0], T.m0[0], g), zy: misch(M.m0[1], T.m0[1], g) };
}
const ZOOM = 1.1, FUSS = { d: [.40, .6416], m: [.50, .6241] }; /* Standfläche im Fußbild */

/* Malen */
let hell = false, hellL = false, szene = '';
function male(v, sofort) {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  const t = k => in_(k, v); let hl = false, hlL, hlW; /* rechts und links getrennt: das Fenster macht die Wand links früher hell */
  const kopfzeile = k => { const w = KOPF[fmt][k], x = v - A[k], d = fmt === 'm' && cv.width > .65 * cv.height && SPAETER[k] || 0; if (w.s) oben(kraft(x, w.s, d)); if (w.e) ecke(kraft(x, w.e, d)); hl = drin(x, w.r, d); hlL = drin(x, w.l, d); if (w.w) hlW = w.w.map(b => drin(x, b, d)); };
  if (v < A.nah) { zeichne(V.k0.quelle); const f = t('dreh') * (V.sonne.n - 1); if (f > 0) ueber(V.sonne, f, rampe(f, 0, 2)); zeichne(V.rissig.quelle, rampe(v, E.dreh - 1.5, E.dreh + 2)); }
  else if (v < A.ton_h) {
    const S = SCHARF[fmt], n = t('naht'), start = A.naht + (E.naht - A.naht) * .5, q = rampe(v, start, E.ton), bl = rampe(n, .42, .78);
    if (bl < 1) { if (n > 0) ueber(V.nah, S - 1 + Math.min(weich(n / .6), 1) * (V.nah.n - S)); else { fahrt(V.nah, 'nah', t('nah') * (S - 1)); zeichne(V.makro.quelle, rampe(v, A.nah_h, A.nah_h + 5)); } }
    if (bl > 0) { const i = q * (V.ton.n - 1); if (i < (fmt === 'd' ? 6 : 4)) ueber(V.ton, i, weich(bl)); else fahrt(V.ton, 'ton', i); zeichne(V.nass.quelle, rampe(v, E.ton - 2.5, E.ton)); }
    kopfzeile(v < A.naht ? 'nah' : 'ton');
  }
  else if (v < A.ofen) {
    if (v < A.roh) { if (t('schrueh') < 1) zeichne(V.nass.quelle); wischen(V.schrueh.quelle, t('schrueh'), .22, false, .02, 1); }
    else { if (t('roh') < 1) zeichne(V.schrueh.quelle); wischen(V.roh.quelle, t('roh'), .006, true, fmt === 'd' ? .13 : .345, fmt === 'd' ? .80 : .85); }
  }
  else if (v < A.auf_h) {
    if (v < A.auf) { const o = t('ofen'); if (o < 1) zeichne(V.roh.quelle); dunkel(weich(o / .6)); zeichne(V.ofen.quelle, weich((o - .25) / .75)); hl = o > .3; }
    else { const a = t('auf'); auskuehlen(a); licht(V.auf, a * (V.auf.n - 1)); zeichne(V.fertig.quelle, rampe(v, E.auf - 2.5, E.auf)); hl = a < (fmt === 'd' ? .62 : .55); hlL = a < .525; }
  }
  else if (v < A.licht) { /* Sockel -> Werkbank: im Schatten. Handy: erst deckungsgleich, dann geht der Rahmen auf, damit das Buch hineinpasst */
    const u = t('tisch'), s = fmt === 'm' ? .72 : 1; if (u < s) zeichne(V.fertig.quelle); schatten(V.tisch.quelle, u / s, rahmen(weich((u - .55) / .45)));
  }
  else if (v < A.rueck) {
    const l = t('licht'), f = t('fuss'), da = Licht.da(fmt, G.von);
    /* Es wird Abend: Das Tageslicht geht, während die Lampe schon brennt. Ganz dunkel ist es nie */
    if (l < 1) { zeichne(V.tisch.quelle, 1, rahmen(1 - weich(l / .5))); dunkel(weich(l / .74) * (da ? 1 : .6), '#000');
      /* Der Abend kommt von rechts: Das Buch verschwindet im Schatten, bevor die Lampe die Wand erreicht */
      const b = fmt === 'd' ? [.36, .53] : [.78, .94], w = weich(l / .42), n = misch(1.08 - b[0], 0, w), g = cx.createLinearGradient((kar.x + (b[0] + n) * kar.w) * K, 0, (kar.x + (b[1] + n + .5 * (1 - w)) * kar.w) * K, 0);
      for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(0,0,0,${.96 * weich(i / 8)})`); cx.fillStyle = g; cx.fillRect(0, 0, cv.width, cv.height);
    } else dunkel(1, '#000');
    if (f < .42) {
      if (!G.frei) { const r = .26 + .42 * weich(rampe(v, E.licht - 6, A.licht_h + 46)); if (Math.abs(r - G.r) > 1e-4) { G.r = r; richtung(r); } } /* solange niemand führt, zieht das Licht mit dem Scrollen */
      const e = weich((l - (fmt === 'm' ? .34 : .16)) / .58) * (1 - weich((f - .03) / .37)), bq = e > 0 && Licht.zeichne(fmt, G.von, G.nach, G.m, G.r, e), z = 1 + (ZOOM - 1) * weich(rampe(v, E.licht - 4, A.licht_h + 40));
      if (bq) { /* erst eine Spur näher, dann Fahrt auf den Fuß: Die Lampe geht aus, am Fuß geht das Tageslicht auf. Beide Bilder liegen nie sichtbar übereinander, hell bleibt nur das fliegende Wort */
        const m = PUNKTE['masse-' + fmt], my = (m.m0[1] + m.m1[1]) / 2, g = (z - 1) / (ZOOM - 1), px_ = m.m0[0] - (fmt === 'd' ? .015 : 0) * g, py = my - (fmt === 'm' ? .05 : 0) * g + (m.m0[1] - my) * z, u = weich(f / .8), s = z * Math.exp(Math.log(2.7) * u);
        cx.globalCompositeOperation = 'lighter'; zeichne(bq, 1, s > 1 ? { s, ax: m.m0[0], ay: m.m0[1], zx: misch(px_, FUSS[fmt][0], u), zy: misch(py, FUSS[fmt][1], u) } : undefined); cx.globalCompositeOperation = 'source-over';
        const q = fmt === 'm' ? cx.createLinearGradient(0, H * .66 * K, 0, H * .84 * K) : cx.createRadialGradient(cv.width, cv.height * .82, 0, cv.width, cv.height * .82, cv.width * .64), ga = (fmt === 'm' ? .5 : .54) * weich((l - .5) / .5); for (let i = 0; i <= 8; i++) q.addColorStop(fmt === 'm' ? i / 8 : 1 - i / 8, `rgba(12,9,7,${ga * weich(i / 8)})`); cx.fillStyle = q; cx.fillRect(0, 0, cv.width, cv.height); /* ruhiger Grund für die Bedienung */
      }
    }
    if (f > .22) { const s = 1 + .16 * (1 - weich((f - .1) / .7)), p = FUSS[fmt], zu = s > 1.0005 ? { s, ax: p[0], ay: p[1], zx: p[0], zy: p[1] } : undefined; zeichne(V.fussL.quelle, weich((f - .23) / .40), zu); zeichne(V.fussS.quelle, weich((f - .80) / .18)); }
    hl = l > (fmt === 'd' ? .24 : .30); hlL = l > .33;
  }
  else { const u = t('rueck'); zeichne(V.fussS.quelle); if (u > 0) fahrt(V.rueck, 'rueck', u * (V.rueck.n - 1)); zeichne(V.zwoelf.quelle, rampe(v, E.rueck - 2.5, E.rueck)); kopfzeile('rueck'); }
  /* Wort -> Stempel */
  const f = in_('fuss', v), ecken = PUNKTE['stempel-' + fmt], flug = f > 0 && f < 1 && v < E.fuss && ecken;
  if (flug) { const u = weich(rampe(f, .12, .8)), ziel = ['lo', 'ro', 'ru', 'lu'].map(k => px(ecken[k])); wortE.style.transform = homographie(markenEcken.map((p, i) => [misch(p[0], ziel[i][0], u), misch(p[1], ziel[i][1], u)])); wortE.style.opacity = 1 - weich((f - .8) / .18); wortE.style.color = `rgb(${[[241, 74], [233, 58], [220, 47]].map(([a, b]) => Math.round(misch(a, b, rampe(f, .5, .8)))).join()})`; } else wortE.style.opacity = 0;
  marke.style.opacity = flug ? rampe(f, .86, 1) : 1;
  /* Text und Linien */
  for (const k in texte) { const o = sicht(TX[k], v); if (texte[k]._o !== o) { texte[k]._o = o; texte[k].style.opacity = o; const b = k === 'licht' || k === 'schluss'; texte[k].style.visibility = o > 0 || b ? 'visible' : 'hidden'; if (b) texte[k].classList.toggle('aktiv', o > .5); } }
  const q = rampe(v, A.linien, E.linien + 4); striche.forEach(s => s(q)); svg.style.opacity = v >= A.linien ? 1 - rampe(v, A.licht - 3, A.licht + (fmt === 'm' ? 1 : 5)) : 0;
  kurveSetzen(v);
  if (hlL === undefined) hlL = hl;
  if (hl !== hell) { hell = hl; wurzel.classList.toggle('hell', hl); }
  if (hlL !== hellL) { hellL = hlL; wurzel.classList.toggle('hell-l', hlL); }
  woerter.forEach((a, i) => { const h = hlW ? hlW[i] : hl; if (a._h !== h) { a._h = h; a.classList.toggle('an', h); } });
  const s = v >= A.licht + 8 ? (v < A.fuss ? 'glasuren' : v >= E.rueck - 6 ? 'anfragen' : '') : v >= A.tisch ? 'masse' : v >= A.naht ? 'werden' : ''; if (s !== szene) { szene = s; $$('.kopf nav a').forEach(a => a.getAttribute('href') === '#' + s ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')); }
}

/* Takt: folgt dem Scrollstand mit 45 ms Trägheit und schläft, sobald alles ruht */
let ist = 0, ziel = 0, zeit = 0, laeuft = false;
const lies = () => { ziel = klemm((scrollY - bahn.offsetTop) / H * 100, 0, GES + 100); };
function takt(jetzt) {
  const dt = Math.min(60, jetzt - zeit); zeit = jetzt; lies(); let rest = ziel - ist;
  if (Math.abs(rest) > 170) { ist = ziel; rest = 0; schmutz = true; }
  if (rest) { ist += rest * (1 - Math.exp(-dt / 45)); if (Math.abs(ziel - ist) * H / 100 < .5) ist = ziel; schmutz = true; }
  let licht = false; if (G.frei && (ist < A.licht - 20 || ist > E.fuss)) G.frei = false; /* Szene verlassen: das Licht hängt wieder am Scrollstand */
  if (G.frei && G.r !== G.zr) { G.r += (G.zr - G.r) * (1 - Math.exp(-dt / 70)); if (Math.abs(G.r - G.zr) < .002) G.r = G.zr; licht = true; }
  if (G.m < 1) { G.m = Math.min(1, G.m + dt / 420); if (G.m === 1) G.von = G.nach; licht = true; }
  if (licht) schmutz = true;
  if (schmutz) { schmutz = false; male(Math.min(ist, GES)); vorladen(); }
  if (ist !== ziel || licht || schmutz) requestAnimationFrame(takt); else laeuft = false;
}
function weck() { if (!laeuft) { laeuft = true; zeit = performance.now(); requestAnimationFrame(takt); } }
neuMalen = weck;
function vorladen() { if (V.k0.da || ziel > 60) for (const [n, k, vor] of LADEN) if (ziel >= A[k] - vor && ziel < E[k] + 400) V[n].hol(); if (ziel > A.auf_h - 10) Licht.laden(fmt, glasur()).then(() => { schmutz = true; weck(); }).catch(() => {}); }

function aufbau() { fmt = hoch.matches ? 'm' : 'd'; if (fmt === 'm') $('.leiste').insertBefore(kurve, $('.leiste .knopf')); else werdegang.prepend(kurve); strecke(); anlegen(); messen(); TX = TEXT(); kurveBauen(); linienBauen(); markeMessen(); lies(); ist = ziel; schmutz = true; weck(); }
let alt = innerWidth + 'x' + (hoch.matches ? '' : innerHeight);
addEventListener('resize', () => { const n = innerWidth + 'x' + (hoch.matches ? '' : innerHeight); const g = GES ? (scrollY - bahn.offsetTop) / (H * GES / 100) : 0; if (n === alt && buehne.clientHeight === H) return; alt = n; if ((hoch.matches ? 'm' : 'd') !== fmt) aufbau(); else { messen(); linienBauen(); markeMessen(); } if (g > 0 && g <= 1) scrollTo({ top: bahn.offsetTop + g * H * GES / 100, behavior: 'instant' }); lies(); ist = ziel; weck(); });
addEventListener('scroll', weck, { passive: true });

/* Zeiger und Wischen führen das Licht: Die Spiegelung steht unter dem Zeiger. Auf einer runden Fläche liegt sie bei der halben Lampenrichtung */
const inLicht = () => ist > A.licht + 10 && ist < A.fuss + 8;
buehne.addEventListener('pointermove', e => {
  if (!inLicht() || e.target.closest('.bedienung, .kopf')) return; const p = PUNKTE['masse-' + fmt], m = px(p.m0)[0] - (fmt === 'd' ? .015 * kar.w : 0), R = (p.br[0] - p.bl[0]) / 2 * kar.w * ZOOM;
  const grad = 2 * Math.asin(klemm((e.clientX - m) / R, -.6, .6)) * 180 / Math.PI; G.frei = true; richtung(.5 + grad / (2 * BOGEN));
});

/* Sprünge aus Navigation und Tastatur */
const ZIEL = { '#start': () => 0, '#werden': () => A.ton + 12, '#masse': () => A.linien_h + 6, '#glasuren': () => A.licht_h + 8, '#anfragen': () => A.zwoelf_h + 6 };
function springe(h, fokus) { const f = ZIEL[h]; if (!f) return false; scrollTo({ top: bahn.offsetTop + f() * H / 100, behavior: 'instant' }); if (fokus) { const k = $(h + ' h1,' + h + ' h2'); if (k) { k.tabIndex = -1; k.focus({ preventScroll: true }); } } weck(); return true; }
document.addEventListener('click', e => { const a = e.target.closest('a[href^="#"]'); if (a && springe(a.getAttribute('href'), true)) { e.preventDefault(); history.replaceState(null, '', a.getAttribute('href')); } });
$('.bedienung').addEventListener('focusin', () => { if (!inLicht() || (texte.licht._o || 0) < .5) springe('#glasuren'); });
texte.schluss.addEventListener('focusin', () => { if ((texte.schluss._o || 0) < .5) springe('#anfragen'); });

/* feines Korn, einmal erzeugt */
{ const c = document.createElement('canvas'); c.width = c.height = 220; const x = c.getContext('2d'), d = x.createImageData(220, 220); let s = 7; for (let i = 0; i < d.data.length; i += 4) { s = (s * 16807) % 2147483647; const a = s / 2147483647; s = (s * 16807) % 2147483647; const g = 128 + (a + s / 2147483647 - 1) * 70; d.data[i] = d.data[i + 1] = d.data[i + 2] = g; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); $('.korn').style.backgroundImage = `url(${c.toDataURL()})`; $('.korn').style.backgroundSize = '110px'; }
aufbau(); if (location.hash) springe(location.hash);
(document.fonts && document.fonts.ready || Promise.resolve()).then(() => { markeMessen(); schmutz = true; weck(); });
window.__kolk = { get v() { return ist; }, get A() { return A; }, get E() { return E; }, get ges() { return GES; }, gehe: v => { scrollTo({ top: bahn.offsetTop + v * H / 100, behavior: 'instant' }); } };
})();
