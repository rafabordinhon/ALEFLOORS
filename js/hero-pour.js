// Ale Floors — home hero: metallic epoxy poured live over bare concrete.
// Plain WebGL (no library, no images): one shader paints the floor seen at an angle.
//   0.0-0.4 s  bare concrete      | a stream of epoxy falls and starts to spread
//   0.4-4.6 s  four puddles spread and merge, the metallic swirls still flowing
//   then       the floor "cures": the swirls slow to a crawl; the light follows the pointer
//              (on touch screens it drifts slowly), so the metallic pigment shimmers like a real floor.
// The color chips pour a new color over the floor, starting from the chip.
// Without WebGL: html.no-pour shows the still (assets/images/hero/pour*.webp, made with ?still).
// Reduced motion: one still frame of the finished floor, drawn by the same shader.
// URL options: ?still = finished floor, fixed light (used to make the still images); ?palette=0..3.
(() => {
    'use strict';

    const hero = document.getElementById('hero');
    const canvas = hero && hero.querySelector('.pour-canvas');
    if (!canvas) return;
    const root = document.documentElement;
    const params = new URLSearchParams(window.location.search);
    const STILL = params.has('still');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarse = window.matchMedia('(pointer: coarse)').matches;

    const fail = () => { root.classList.remove('has-pour'); root.classList.add('no-pour'); };
    let gl = null;
    try {
        gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: STILL, powerPreference: 'high-performance' });
    } catch (error) { gl = null; }
    if (!gl) { fail(); return; }

    // ---------- the palettes: base, vein (the pale pigment), accent (a second pigment), sparkle ----------
    const PALETTES = [
        { name: 'Onyx & Copper', colors: [[0.075, 0.068, 0.072], [0.66, 0.64, 0.61], [0.64, 0.37, 0.2], [1.0, 0.92, 0.82]] },
        { name: 'Pearl Silver', colors: [[0.36, 0.37, 0.39], [0.88, 0.88, 0.87], [0.58, 0.6, 0.64], [1.0, 1.0, 1.0]] },
        { name: 'Ocean Blue', colors: [[0.025, 0.06, 0.1], [0.32, 0.58, 0.72], [0.74, 0.78, 0.8], [0.85, 0.95, 1.0]] },
        { name: 'Champagne Gold', colors: [[0.13, 0.1, 0.07], [0.8, 0.68, 0.47], [0.46, 0.3, 0.18], [1.0, 0.9, 0.7]] },
    ];

    const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';
    const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uPour;     // first pour, 0..1
uniform float uTime;     // seconds (stream wobble)
uniform float uFlow;     // how far the liquid swirls have moved
uniform vec2 uLight;     // light position on screen, 0..1
uniform vec3 uPal[8];    // 0-3 current palette, 4-7 previous one
uniform vec3 uRe;        // new color pour: xy origin on screen, z progress 0..1

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
    float v = 0.0; float a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
    return v;
}
// cell edges (Voronoi F2 - F1): the "lunar" lacing metallic pigment forms as it settles
float cells(vec2 x) {
    vec2 n = floor(x); vec2 f = fract(x);
    float f1 = 8.0; float f2 = 8.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = vec2(hash(n + g), hash(n + g + 17.0));
        vec2 rr = g + o - f;
        float d = dot(rr, rr);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
    return sqrt(f2) - sqrt(f1);
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }

float aspect;
// screen (0..1) -> floor: the camera looks down at the floor at an angle, so it recedes toward the top
vec2 toFloor(vec2 uv) { float d = 1.0 / (1.32 - uv.y); return vec2((uv.x - 0.5) * aspect * d, d); }

// one puddle: center (screen), start, how long it takes to spread, final radius (floor units)
float puddle(vec2 fp, vec2 c, float start, float len, float r) {
    float t = clamp((uPour - start) / len, 0.0, 1.0);
    t = 1.0 - pow(1.0 - t, 2.4);
    return length(fp - toFloor(c)) - r * t;
}

vec3 shade(vec3 base, vec3 vein, vec3 accent, vec3 spark, float cloud, float lace, float acc, float shimmer) {
    vec3 col = mix(base, vein, cloud * 0.85);
    col = mix(col, accent, acc);
    col += spark * lace;
    col += mix(vein, spark, 0.4) * shimmer;
    return col;
}

void main() {
    vec2 uv = gl_FragCoord.xy / uRes;
    aspect = uRes.x / uRes.y;
    vec2 fp = toFloor(uv);
    float scale = 1.1 + 0.55 / clamp(aspect, 0.45, 2.0);
    vec2 p = fp * scale;

    // ---------- bare concrete ----------
    float cn = fbm(p * 2.6 + 7.0);
    vec3 concrete = mix(vec3(0.33, 0.325, 0.31), vec3(0.47, 0.46, 0.44), cn);
    concrete *= 0.93 + 0.07 * noise(p * 26.0);
    concrete *= 1.0 - 0.25 * smoothstep(0.78, 0.9, noise(p * 55.0 + 3.0));   // pores
    vec2 ld = (uv - uLight) * vec2(aspect, 1.0);
    concrete *= 0.8 + 0.35 * exp(-dot(ld, ld) * 1.2);                          // the room's light

    // ---------- metallic swirls (domain warping); they move while liquid ----------
    float t = uFlow;
    vec2 q = vec2(fbm(p + vec2(0.0, 0.0) + 0.05 * t), fbm(p + vec2(5.2, 1.3) - 0.04 * t));
    vec2 r = vec2(fbm(p + 3.4 * q + vec2(1.7, 9.2) + 0.12 * t), fbm(p + 3.4 * q + vec2(8.3, 2.8) - 0.1 * t));
    float f = fbm(p + 3.0 * r);
    float cloud = smoothstep(0.36, 0.86, f) * 0.9;
    float edge = 1.0 - smoothstep(0.0, 0.07, cells(p * 2.3 + 2.6 * r));
    float lace = (1.0 - smoothstep(0.0, 0.045, abs(f - 0.53))) * 0.26 + (1.0 - smoothstep(0.0, 0.03, abs(r.x - 0.56))) * 0.12 + edge * (0.1 + 0.3 * cloud);
    float acc = smoothstep(0.5, 0.95, length(q)) * 0.5 * (1.0 - cloud * 0.6);
    // the pigment platelets lie along the swirl: they catch the light where they face it
    vec2 dir = normalize(r - vec2(0.5) + 1e-4);
    vec2 toL = normalize((uLight - uv) * vec2(aspect, 1.0) + 1e-4);
    float shimmer = pow(dot(dir, toL) * 0.5 + 0.5, 7.0) * exp(-length(ld) * 1.6) * (0.3 + cloud) * 0.7;

    vec3 now = shade(uPal[0], uPal[1], uPal[2], uPal[3], cloud, lace, acc, shimmer);
    vec3 before = shade(uPal[4], uPal[5], uPal[6], uPal[7], cloud, lace, acc, shimmer);

    // ---------- the first pour: puddles spread and merge ----------
    float d = puddle(fp, vec2(0.66, 0.5), 0.03, 0.75, 1.5);
    d = smin(d, puddle(fp, vec2(0.3, 0.22), 0.2, 0.65, 1.0), 0.2);
    d = smin(d, puddle(fp, vec2(0.9, 0.14), 0.32, 0.6, 0.9), 0.2);
    d = smin(d, puddle(fp, vec2(0.2, 0.78), 0.42, 0.55, 1.8), 0.2);
    d += (noise(fp * 5.0 + uTime * 0.25) - 0.5) * 0.12 + (noise(fp * 17.0) - 0.5) * 0.03;
    d -= smoothstep(0.82, 1.0, uPour) * 4.0;   // by the end it covers everything
    float px = 1.5 * fp.y * fp.y / uRes.y;      // about one pixel, in floor units
    float inside = 1.0 - smoothstep(-px, px, d);

    // ---------- a new color, poured from a chip ----------
    float dr = length(fp - toFloor(uRe.xy)) - 6.0 * (1.0 - pow(1.0 - uRe.z, 2.2));
    dr += (noise(fp * 5.0 + 11.0) - 0.5) * 0.12;
    dr -= step(0.999, uRe.z) * 10.0;
    float fresh = 1.0 - smoothstep(-px, px, dr);
    vec3 epoxy = mix(before, now, fresh);

    // a raised edge on the liquid (bright toward the light, a thin shadow at the rim)
    float rim = min(exp(-abs(d) * 26.0) * inside * step(uPour, 0.999), 1.0) + exp(-abs(dr) * 26.0) * fresh * step(uRe.z, 0.999);
    float rimLine = exp(-abs(d) * 140.0) * step(uPour, 0.999) + exp(-abs(dr) * 140.0) * step(uRe.z, 0.999) * step(0.001, uRe.z);
    epoxy += vec3(0.9, 0.88, 0.85) * rim * 0.16 * (0.5 + 0.5 * dot(toL, normalize(fp - toFloor(vec2(0.5, 0.5)) + 1e-4)));
    epoxy *= 1.0 - 0.35 * min(rimLine, 1.0);

    // wet concrete just ahead of the edge
    float wet = (1.0 - smoothstep(0.0, 0.09, d)) * step(0.0, d);
    concrete *= 1.0 - 0.28 * wet;

    vec3 col = mix(concrete, epoxy, inside);

    // ---------- the glossy top coat: a stretched reflection of the light + more reflection toward the back ----------
    float streak = exp(-ld.x * ld.x * 16.0 - ld.y * ld.y * 2.2);
    float fres = 0.03 + 0.2 * pow(uv.y, 3.0);
    col += vec3(1.0, 0.96, 0.9) * inside * (streak * 0.16 + fres * 0.18);
    // a tall window behind the viewer, mirrored in the top coat (it shifts a little with the light);
    // the coat isn't a perfect mirror, so the swirls ripple its edges
    float wx = abs(uv.x - (0.56 + (uLight.x - 0.5) * 0.3) + (f - 0.5) * 0.012) * aspect / min(1.0, aspect * 1.2);   // narrower on phones
    float win = (1.0 - smoothstep(0.075, 0.085, wx)) * smoothstep(0.3, 0.75, uv.y);
    win *= smoothstep(0.003, 0.006, wx) * smoothstep(0.003, 0.006, abs(wx - 0.04));   // mullions: four panes
    col += vec3(1.0, 0.98, 0.95) * win * inside * (0.05 + 0.2 * uv.y * uv.y);

    // ---------- the stream of epoxy falling onto the first puddle ----------
    vec2 a = vec2(0.66, 0.5);
    float bottomY = mix(1.05, a.y, smoothstep(0.0, 0.035, uPour));
    float topY = mix(1.2, a.y, smoothstep(0.2, 0.34, uPour));
    float sx = abs(uv.x - a.x - 0.0035 * sin(uv.y * 34.0 + uTime * 14.0)) * aspect;
    float w = 0.006 + 0.008 * smoothstep(a.y + 0.2, a.y, uv.y);
    float stream = (1.0 - smoothstep(w * 0.55, w, sx)) * step(bottomY, uv.y) * step(uv.y, topY);
    vec3 streamCol = mix(uPal[0], uPal[1], 0.45 + 0.35 * sin(uv.y * 40.0 - uTime * 30.0)) + uPal[3] * 0.25 * (1.0 - smoothstep(0.0, w, sx));
    col = mix(col, streamCol, stream);

    // soft vignette + a little grain (no banding)
    col *= 0.86 + 0.14 * smoothstep(1.25, 0.3, length((uv - 0.5) * vec2(aspect * 0.8, 1.0)));
    col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0 * 2.0;
    gl_FragColor = vec4(col, 1.0);
}`;

    // ---------- compile ----------
    function compile(type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        return shader;
    }
    let program;
    try {
        program = gl.createProgram();
        gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    } catch (error) {
        console.warn('Pour hero disabled:', error);
        fail();
        return;
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);   // one triangle covers the screen
    const loc = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {};
    ['uRes', 'uPour', 'uTime', 'uFlow', 'uLight', 'uPal', 'uRe'].forEach((name) => { U[name] = gl.getUniformLocation(program, name); });

    // ---------- size: the swirls are soft, so the canvas is drawn at a capped pixel count ----------
    let budget = STILL ? 4e6 : coarse ? 380000 : 820000;
    function resize() {
        const w = canvas.clientWidth || hero.clientWidth;
        const h = canvas.clientHeight || hero.clientHeight;
        const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt(budget / Math.max(1, w * h)));
        const bw = Math.max(2, Math.round(w * scale));
        const bh = Math.max(2, Math.round(h * scale));
        if (canvas.width !== bw || canvas.height !== bh) {
            canvas.width = bw;
            canvas.height = bh;
            gl.viewport(0, 0, bw, bh);
        }
    }

    // ---------- state ----------
    const startPalette = Math.min(PALETTES.length - 1, Math.max(0, parseInt(params.get('palette'), 10) || 0));
    let current = startPalette;
    let previous = startPalette;
    const repour = { x: 0.5, y: 0.5, start: -1, progress: 1 };
    const finished = STILL || reduceMotion;
    let pour = finished ? 1 : 0;
    let flow = 0;
    let time = 0;
    const light = { x: 0.68, y: 0.62, tx: 0.68, ty: 0.62 };
    let lastPointer = -1e9;
    let startAt = 0;
    let last = 0;
    let running = false;
    let raf = 0;
    let onScreen = true;
    let shown = false;
    let skip = false;
    let slowFrames = 0;
    let measured = 0;

    const POUR_DELAY = 0.35;  // s: the page paints, the title starts to rise, then the stream falls
    const POUR_TIME = 4.2;    // s

    function setPalettes() {
        const pal = PALETTES[current].colors.concat(PALETTES[previous].colors);
        gl.uniform3fv(U.uPal, new Float32Array(pal.flat()));
    }

    function draw() {
        gl.uniform2f(U.uRes, canvas.width, canvas.height);
        gl.uniform1f(U.uPour, pour);
        gl.uniform1f(U.uTime, time);
        gl.uniform1f(U.uFlow, flow);
        gl.uniform2f(U.uLight, light.x, light.y);
        gl.uniform3f(U.uRe, repour.x, repour.y, repour.progress);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (!shown) {
            shown = true;
            root.classList.add('has-pour');
            if (pour >= 1) hero.classList.add('is-poured');
        }
    }

    function frame(now) {
        raf = 0;
        if (!running) return;
        raf = window.requestAnimationFrame(frame);
        const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60);
        last = now;
        if (!startAt) startAt = now;
        const elapsed = (now - startAt) / 1000;
        time += dt;

        const settled = pour >= 1 && repour.progress >= 1;
        // once the floor has cured and nobody is moving the light, 30 frames a second are enough
        if (settled && now - lastPointer > 2500) {
            skip = !skip;
            if (skip) return;
        }

        if (pour < 1) {
            pour = Math.min(1, Math.max(0, (elapsed - POUR_DELAY) / POUR_TIME));
            if (pour >= 1) hero.classList.add('is-poured');
        }
        if (repour.progress < 1) repour.progress = Math.min(1, (now - repour.start) / 1600);
        // the swirls flow fast while liquid and slow down as it cures (a fresh color flows again)
        const liquid = Math.max(1 - pour, 1 - repour.progress);
        flow += dt * (0.12 + 3.2 * liquid * liquid);

        // the light: the pointer, or a slow drift when it is idle (always on touch screens)
        if (now - lastPointer > 3000) {
            light.tx = 0.64 + 0.2 * Math.sin(time * 0.21);
            light.ty = 0.6 + 0.14 * Math.sin(time * 0.29 + 1.0);
        }
        const k = 1 - Math.exp(-dt * 3.5);
        light.x += (light.tx - light.x) * k;
        light.y += (light.ty - light.y) * k;

        draw();

        // a slow device: fewer pixels, once (measured after the pour, so loading doesn't count)
        if (pour >= 1 && measured < 90) {
            measured += 1;
            if (dt > 0.028) slowFrames += 1;
            if (measured === 90 && slowFrames > 45) { budget *= 0.55; resize(); }
        }
    }

    function play() {
        if (finished || running || !onScreen || document.hidden) return;
        running = true;
        last = 0;
        raf = window.requestAnimationFrame(frame);
    }
    function stop() {
        running = false;
        if (raf) window.cancelAnimationFrame(raf);
        raf = 0;
    }

    // ---------- pointer: the light follows it (relative to the hero) ----------
    if (!finished && !coarse) {
        hero.addEventListener('pointermove', (event) => {
            const rect = hero.getBoundingClientRect();
            light.tx = (event.clientX - rect.left) / rect.width;
            light.ty = 1 - (event.clientY - rect.top) / rect.height;
            lastPointer = performance.now();
        }, { passive: true });
    }

    // ---------- color chips ----------
    const chips = Array.from(hero.querySelectorAll('.pour-chip'));
    const label = hero.querySelector('#pourName');
    function choose(index, chip) {
        if (index === current && repour.progress >= 1) return;
        previous = current;
        current = index;
        setPalettes();
        chips.forEach((other) => other.setAttribute('aria-pressed', String(other === chip)));
        if (label) label.textContent = PALETTES[index].name;
        if (finished) { repour.progress = 1; draw(); return; }
        // the new color starts from the chip (or the middle of the floor if the chip is off it)
        const rect = hero.getBoundingClientRect();
        const box = chip.getBoundingClientRect();
        repour.x = Math.min(0.95, Math.max(0.05, (box.left + box.width / 2 - rect.left) / rect.width));
        repour.y = Math.min(0.95, Math.max(0.02, 1 - (box.top - rect.top) / rect.height));
        repour.start = performance.now();
        repour.progress = 0;
        lastPointer = performance.now() - 2000;   // full frame rate while it pours
        play();
    }
    chips.forEach((chip, i) => {
        chip.setAttribute('aria-pressed', String(i === current));
        chip.addEventListener('click', () => choose(i, chip));
    });
    if (label) label.textContent = PALETTES[current].name;

    // ---------- go ----------
    canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); stop(); fail(); });
    resize();
    setPalettes();
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => { resize(); if (!running) draw(); }, 120);
    });

    if (finished) {
        light.x = light.tx = 0.66;
        light.y = light.ty = 0.6;
        flow = 3.0;
        draw();
        return;
    }
    draw();   // first frame: bare concrete, same color as the hero's background
    new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting;
        if (onScreen) play(); else stop();
    }).observe(hero);
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));
})();
