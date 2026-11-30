// Ale Floors — home hero: a walk through a house while the floors are installed.
//   living room  metallic epoxy poured (plays by itself when the page opens)
//   kitchen      base coat squeegeed, flakes broadcast and settling, clear topcoat     (scroll)
//   pool deck    polyaspartic coat rolled on                                            (scroll)
//   garage       base coat, flakes broadcast, topcoat                                   (scroll)
// Each room is two photos with the same camera (bare concrete / finished floor, assets/images/tour/, made with
// AI and aligned) and a mask of the floor; one WebGL shader paints the new floor over the concrete, only on the
// floor. The section is tall and its stage sticks to the screen; "Skip the tour" jumps past it.
// Without WebGL or with reduced motion: the finished living room, one screen tall (css/home.css).
// URL option: ?tour=0..1 freezes the scroll progress, ?pour=0..1 the living room's pour (screenshots).
(() => {
    'use strict';

    const hero = document.getElementById('hero');
    const canvas = hero && hero.querySelector('.tour-canvas');
    if (!canvas) return;
    const root = document.documentElement;
    const params = new URLSearchParams(window.location.search);
    const clamp01 = (v) => Math.min(1, Math.max(0, v));
    const FIXED = params.has('tour') ? clamp01(parseFloat(params.get('tour')) || 0) : null;
    const FIXED_POUR = params.has('pour') ? clamp01(parseFloat(params.get('pour')) || 0) : null;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const fail = () => { root.classList.remove('has-tour'); root.classList.add('no-tour'); };
    if (reduceMotion && FIXED === null) { fail(); return; }
    let gl = null;
    try {
        gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: FIXED !== null, powerPreference: 'high-performance' });
    } catch (error) { gl = null; }
    if (!gl) { fail(); return; }
    root.classList.add('has-tour');   // the section gets tall (css/home.css) before the first frame, so the page doesn't jump

    // ---------- the rooms ----------
    // origin / dir are in image coordinates (0..1, y up). mode: 0 pour, 1 flakes, 2 roller.
    const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const ROOMS = [
        { key: 'living', mode: 0, origin: [0.56, 0.2], dir: [0, 1] },
        { key: 'kitchen', mode: 1, origin: [0.5, 0.2], dir: [0, 1], base: '#b7b3ab', flakes: ['#f4f1ea', '#d6d2c9', '#c9b79c', '#9c8a70', '#3a3632'] },
        { key: 'pool', mode: 2, origin: [0.5, 0.2], dir: [1, 0.15] },
        { key: 'garage', mode: 1, origin: [0.5, 0.2], dir: [0.15, 1], base: '#6f7174', flakes: ['#d9dadb', '#8a8c8e', '#f2f2f0', '#1c1d1e', '#5c5e60'] },
    ];
    // scroll progress where each room starts (the living room is on screen at the top)
    const STARTS = [0, 0.08, 0.39, 0.7, 1];
    const mobileSet = () => window.innerWidth / window.innerHeight < 0.9;
    const V = '?v=20261130';
    const src = (room, kind, mobile) => `assets/images/tour/${room.key}${mobile ? '-m' : ''}${kind}.webp${V}`;

    // ---------- shader ----------
    const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';
    const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform sampler2D uPrev, uBefore, uAfter, uMask;
uniform vec4 uCoverCur, uCoverPrev;   // xy scale, zw offset: screen uv -> image uv
uniform float uZoomCur, uZoomPrev, uFade;
uniform float uMode, uK, uDone, uTime, uAspect;
uniform vec2 uOrigin, uDir;
uniform vec3 uBase;
uniform vec3 uFlake[5];
uniform float uFlakeScale;   // smaller flakes on phones

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float seg(float x, float a, float b) { return clamp((x - a) / (b - a), 0.0, 1.0); }
vec2 cover(vec2 uv, vec4 c, float zoom) { return ((uv - 0.5) / zoom + 0.5) * c.xy + c.zw; }

// distance to a puddle in image space (flattened: the floor recedes)
float puddle(vec2 tc, vec2 c, float start, float len, float r) {
    float t = clamp((uK - start) / len, 0.0, 1.0);
    t = 1.0 - pow(1.0 - t, 2.2);
    vec2 d = (tc - c) * vec2(uAspect, 2.1);
    return length(d) - r * t;
}

// flakes in the air: falling columns, a little tumble, colored from the blend
vec3 flakeRain(vec2 frag, float amount, out float a) {
    a = 0.0;
    if (amount <= 0.0) return vec3(0.0);
    vec2 sp = frag / uRes.y;
    float colW = 0.026 * uFlakeScale;
    float col = floor(sp.x / colW);
    float rnd = hash(vec2(col, 7.0));
    float fall = uTime * (0.55 + rnd * 0.5) + rnd * 13.0;
    float cellH = 0.09;
    float y = sp.y + fall;
    float cell = floor(y / cellH);
    float r2 = hash(vec2(col, cell));
    if (r2 > amount * 0.8) return vec3(0.0);
    vec2 c = vec2((col + 0.2 + 0.6 * hash(vec2(cell, col))) * colW, (cell + 0.5) * cellH);
    vec2 l = vec2(sp.x, y) - c;
    float ang = uTime * (2.0 + r2 * 4.0) + r2 * 6.28;
    l = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * l;
    vec2 size = vec2(0.0024 + r2 * 0.0026, 0.0016 + hash(vec2(cell, 3.0)) * 0.002) * (0.7 + 0.6 * abs(sin(ang * 0.5))) * uFlakeScale;
    vec2 e = abs(l) - size;
    a = 1.0 - smoothstep(0.0, 0.0012, max(e.x, e.y));
    int k = int(floor(hash(vec2(cell, col + 1.0)) * 4.99));
    vec3 fc = uFlake[0];
    if (k == 1) fc = uFlake[1]; else if (k == 2) fc = uFlake[2]; else if (k == 3) fc = uFlake[3]; else if (k == 4) fc = uFlake[4];
    return fc;
}

// how much the photo changes here between bare concrete and the new floor (a few taps, so it isn't noisy):
// keeps the effects off furniture legs and anything else inside the floor mask that stays the same
float changed(vec2 tc) {
    vec2 o = vec2(2.0 / 1600.0, 2.0 / 1000.0);
    float d = 0.0;
    for (int i = 0; i < 5; i++) {
        vec2 q = tc + o * vec2(float(i - 2), float(2 - i) * 0.5);
        d += length(texture2D(uAfter, q).rgb - texture2D(uBefore, q).rgb);
    }
    return d / 5.0;
}

void main() {
    vec2 uv = gl_FragCoord.xy / uRes;
    vec2 tc = cover(uv, uCoverCur, uZoomCur);
    float m = texture2D(uMask, tc).r;
    m *= smoothstep(0.04, 0.11, changed(tc));
    vec3 before = texture2D(uBefore, tc).rgb;
    float reveal = 0.0;
    vec3 floorCol = texture2D(uAfter, tc).rgb;
    float px = 1.5 / uRes.y;

    if (uMode < 0.5) {
        // ---- metallic epoxy poured: puddles spread and merge, the liquid still moving ----
        float d = puddle(tc, uOrigin, 0.0, 0.8, 0.75);
        d = smin(d, puddle(tc, uOrigin + vec2(-0.24, -0.06), 0.18, 0.65, 0.55), 0.12);
        d = smin(d, puddle(tc, uOrigin + vec2(0.26, -0.1), 0.3, 0.6, 0.55), 0.12);
        d = smin(d, puddle(tc, uOrigin + vec2(-0.02, -0.16), 0.42, 0.55, 0.65), 0.12);
        d += (fbm(tc * 9.0 + uTime * 0.15) - 0.5) * 0.09;
        d -= smoothstep(0.8, 1.0, uK) * 3.0;
        reveal = 1.0 - smoothstep(-px * 3.0, px * 3.0, d);
        float liquid = 1.0 - smoothstep(0.55, 1.0, uK);
        vec2 flow = vec2(fbm(tc * 7.0 + vec2(uTime * 0.4, 0.0)), fbm(tc * 7.0 + vec2(5.0, -uTime * 0.35))) - 0.5;
        floorCol = texture2D(uAfter, tc + flow * 0.012 * liquid).rgb;
        // raised wet edge, bright on top, a thin shadow at the rim; wet concrete just ahead of it
        float rim = exp(-abs(d) * 60.0) * step(uK, 0.999);
        floorCol += vec3(1.0) * rim * 0.22 * reveal;
        floorCol *= 1.0 - 0.3 * exp(-abs(d) * 260.0) * step(uK, 0.999);
        before *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.05, d)) * step(0.0, d) * m;
        // the stream falling onto the first puddle
        float sx = abs(tc.x - uOrigin.x - 0.002 * sin(tc.y * 60.0 + uTime * 14.0)) * uAspect;
        float w = 0.0035 + 0.004 * smoothstep(uOrigin.y + 0.15, uOrigin.y, tc.y);
        float bottomY = mix(1.05, uOrigin.y, smoothstep(0.0, 0.05, uK));
        float topY = mix(1.2, uOrigin.y, smoothstep(0.2, 0.36, uK));
        float stream = (1.0 - smoothstep(w * 0.5, w, sx)) * step(bottomY, tc.y) * step(tc.y, topY);
        vec3 sc = texture2D(uAfter, vec2(uOrigin.x, uOrigin.y - 0.05)).rgb * 1.05 + 0.25 * (1.0 - smoothstep(0.0, w, sx));
        before = mix(before, sc, stream);
        floorCol = mix(floorCol, sc, stream);
    } else if (uMode < 1.5) {
        // ---- flake floor: base coat squeegeed on, flakes broadcast and settle, clear topcoat ----
        float a = seg(uK, 0.0, 0.38);
        float b = seg(uK, 0.3, 0.86);
        float c = seg(uK, 0.82, 1.0);
        vec2 dir = normalize(uDir);
        float s = dot(tc - 0.5, dir) / (abs(dir.x) * 0.5 + abs(dir.y) * 0.5) * 0.5 + 0.5;   // 0 near .. 1 far
        float edge = mix(-0.08, 1.08, a) + (noise(tc * vec2(40.0, 6.0)) - 0.5) * 0.02;
        float based = 1.0 - smoothstep(edge - 0.004, edge + 0.004, s);
        float lum = dot(texture2D(uAfter, tc).rgb, vec3(0.299, 0.587, 0.114));
        vec3 baseCoat = uBase * (0.82 + 0.35 * smoothstep(0.2, 0.9, lum));
        float wet = exp(-max(edge - s, 0.0) * 18.0) * based * (1.0 - a * 0.6);
        baseCoat += vec3(0.25) * wet;
        float line = exp(-abs(s - edge) * 400.0) * step(a, 0.999);
        // flakes landing: each little cell of the finished floor appears when "its" flake lands
        vec2 cellN = vec2(uAspect, 1.0) * 240.0;
        float r = hash(floor(tc * cellN));
        float landed = step(r, b * 1.04 - 0.02);
        vec3 fin = texture2D(uAfter, tc).rgb;
        floorCol = mix(baseCoat, fin, landed);
        floorCol = mix(floorCol, vec3(0.08), line * 0.7);
        // topcoat: a gloss highlight sweeps across
        float g = dot(tc - 0.5, normalize(vec2(1.0, 0.45)));
        floorCol += vec3(1.0, 0.98, 0.95) * exp(-pow((g - mix(-0.9, 0.9, c)) * 7.0, 2.0)) * 0.28 * step(0.001, c) * step(c, 0.999);
        reveal = max(based, landed);
        float fa;
        vec3 fc = flakeRain(gl_FragCoord.xy, sin(3.1416 * b) * step(0.001, b), fa);
        floorCol = mix(floorCol, fc, fa);
        before = mix(before, fc, fa);
        reveal = mix(reveal, 1.0, fa);
        m = max(m, fa);
    } else {
        // ---- polyaspartic deck rolled on: a wet edge sweeps across the deck ----
        vec2 dir = normalize(uDir);
        float s = dot(tc - 0.5, dir) / (abs(dir.x) * 0.5 + abs(dir.y) * 0.5) * 0.5 + 0.5;
        float edge = mix(-0.06, 1.06, uK) + (noise(tc * vec2(6.0, 50.0)) - 0.5) * 0.015;
        reveal = 1.0 - smoothstep(edge - 0.003, edge + 0.003, s);
        float wet = exp(-max(edge - s, 0.0) * 9.0) * reveal * step(uK, 0.999);
        floorCol += vec3(0.9, 0.95, 1.0) * wet * 0.18;
        float line = exp(-abs(s - edge) * 300.0) * step(uK, 0.999);
        floorCol = mix(floorCol, vec3(0.96), line * 0.55);
    }

    vec3 col = mix(before, floorCol, clamp(reveal * m, 0.0, 1.0));
    col = mix(col, texture2D(uAfter, tc).rgb, uDone);

    // walking from the previous room: it fades and grows as this one comes closer
    if (uFade < 1.0) {
        vec3 prev = texture2D(uPrev, cover(uv, uCoverPrev, uZoomPrev)).rgb;
        col = mix(prev, col, uFade);
    }
    col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
    gl_FragColor = vec4(col, 1.0);
}`;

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
        console.warn('Tour hero disabled:', error);
        fail();
        return;
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {};
    ['uRes', 'uPrev', 'uBefore', 'uAfter', 'uMask', 'uCoverCur', 'uCoverPrev', 'uZoomCur', 'uZoomPrev', 'uFade', 'uMode', 'uK', 'uDone', 'uTime', 'uAspect', 'uOrigin', 'uDir', 'uBase', 'uFlake', 'uFlakeScale']
        .forEach((name) => { U[name] = gl.getUniformLocation(program, name); });
    gl.uniform1i(U.uPrev, 0);
    gl.uniform1i(U.uBefore, 1);
    gl.uniform1i(U.uAfter, 2);
    gl.uniform1i(U.uMask, 3);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    // ---------- textures (one set per room, loaded in order; the living room first) ----------
    let mobile = mobileSet();
    const sets = ROOMS.map(() => null);   // { before, after, mask, w, h }
    function texture(img) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
        return t;
    }
    const loadImage = (url) => new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => (img.decode ? img.decode().catch(() => {}).then(() => resolve(img)) : resolve(img));
        img.onerror = () => reject(new Error('image ' + url));
        img.src = url;
    });
    function loadRoom(i) {
        const room = ROOMS[i];
        const m = mobile;
        return Promise.all([loadImage(src(room, '-before', m)), loadImage(src(room, '', m)), loadImage(src(room, '-mask', m))])
            .then(([b, a, k]) => {
                if (m !== mobile) return;   // the layout changed meanwhile
                sets[i] = { before: texture(b), after: texture(a), mask: texture(k), w: a.naturalWidth, h: a.naturalHeight };
                dirty = true;
            });
    }
    function loadAll() {
        let chain = loadRoom(0);
        for (let i = 1; i < ROOMS.length; i++) chain = chain.then(() => loadRoom(i));
        return chain;
    }

    // ---------- size ----------
    let dirty = true;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    function resize() {
        const w = canvas.clientWidth || window.innerWidth;
        const h = canvas.clientHeight || window.innerHeight;
        const budget = coarse ? 1.2e6 : 2.4e6;
        const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt(budget / Math.max(1, w * h)));
        const bw = Math.max(2, Math.round(w * scale));
        const bh = Math.max(2, Math.round(h * scale));
        if (canvas.width !== bw || canvas.height !== bh) {
            canvas.width = bw;
            canvas.height = bh;
            gl.viewport(0, 0, bw, bh);
        }
        dirty = true;
    }
    // CSS "object-fit: cover" for an image of iw x ih, anchored a little below the middle (the floor matters)
    function coverOf(set) {
        const ca = canvas.width / canvas.height;
        const ia = set.w / set.h;
        let sx = 1;
        let sy = 1;
        if (ca > ia) sy = ia / ca; else sx = ca / ia;
        return [sx, sy, (1 - sx) * 0.5, (1 - sy) * 0.42];
    }

    // ---------- UI ----------
    const intro = hero.querySelector('.tour-intro');
    const cards = Array.from(hero.querySelectorAll('.tour-card'));
    const status = hero.querySelector('.tour-status');
    const STATUS = [
        ['Pouring metallic epoxy…'],
        ['Rolling the base coat…', 'Broadcasting flakes…', 'Sealing the topcoat…'],
        ['Rolling polyaspartic…'],
        ['Rolling the base coat…', 'Broadcasting flakes…', 'Sealing the topcoat…'],
    ];
    let lastStatus = '';
    function setStatus(text) {
        if (!status || text === lastStatus) return;
        lastStatus = text;
        status.textContent = text;
        status.classList.toggle('is-on', Boolean(text));
    }

    // ---------- state ----------
    const progress = () => {
        if (FIXED !== null) return FIXED;
        const range = hero.offsetHeight - window.innerHeight;
        if (range <= 0) return 0;
        return clamp01(-hero.getBoundingClientRect().top / range);
    };
    let shown = progress();
    let pourStart = 0;
    let pour = FIXED_POUR !== null ? FIXED_POUR : (FIXED !== null ? 1 : 0);
    const POUR_DELAY = 0.5;
    const POUR_TIME = 4.2;
    let time = 0;
    let last = 0;
    let running = false;
    let raf = 0;
    let started = false;

    function draw(p) {
        // which room, and how far into it
        let i = 0;
        while (i < ROOMS.length - 1 && p >= STARTS[i + 1]) i++;
        if (!sets[i]) { while (i > 0 && !sets[i]) i--; }   // not loaded yet: stay on the last loaded room
        const set = sets[i];
        if (!set) return false;
        const room = ROOMS[i];
        const k = i === 0 ? 1 : clamp01((p - STARTS[i]) / (STARTS[i + 1] - STARTS[i]));
        const fade = i === 0 ? 1 : (k => k * k * (3 - 2 * k))(clamp01(k / 0.16));
        const apply = i === 0 ? pour : clamp01((k - 0.16) / 0.6);
        const done = i === 0 ? clamp01((pour - 0.92) / 0.08) : clamp01((k - 0.78) / 0.08);
        const prev = i > 0 ? sets[i - 1] : set;

        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, prev.after);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, set.before);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, set.after);
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, set.mask);
        gl.uniform2f(U.uRes, canvas.width, canvas.height);
        gl.uniform4fv(U.uCoverCur, coverOf(set));
        gl.uniform4fv(U.uCoverPrev, coverOf(prev));
        gl.uniform1f(U.uZoomCur, 1 + 0.06 * (1 - fade));     // walking in
        gl.uniform1f(U.uZoomPrev, 1 + 0.1 * fade);            // the old room goes past
        gl.uniform1f(U.uFade, fade);
        gl.uniform1f(U.uMode, room.mode);
        gl.uniform1f(U.uK, apply);
        gl.uniform1f(U.uDone, done);
        gl.uniform1f(U.uTime, time);
        gl.uniform1f(U.uAspect, set.w / set.h);
        gl.uniform2fv(U.uOrigin, room.origin);
        gl.uniform2fv(U.uDir, room.dir);
        gl.uniform3fv(U.uBase, hex(room.base || '#888888'));
        gl.uniform3fv(U.uFlake, new Float32Array((room.flakes || ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff']).map(hex).flat()));
        gl.uniform1f(U.uFlakeScale, canvas.width < canvas.height ? 0.62 : 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        // text: the intro on the living room; then each room's card once its floor is done
        if (intro) intro.classList.toggle('is-away', p > STARTS[1] + 0.02);
        cards.forEach((card) => {
            const r = Number(card.dataset.room);
            card.classList.toggle('is-on', r === i && (i === 0 ? pour >= 1 : k > 0.82));
        });
        const steps = STATUS[i];
        let text = '';
        if (i === 0 ? pour > 0 && pour < 1 : apply > 0 && apply < 1 && fade >= 1) {
            text = steps.length === 1 ? steps[0] : steps[apply < 0.34 ? 0 : apply < 0.82 ? 1 : 2];
        }
        setStatus(text);
        hero.dataset.room = String(i);
        return true;
    }

    function frame(now) {
        raf = 0;
        if (!running) return;
        raf = window.requestAnimationFrame(frame);
        const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60);
        last = now;
        time += dt;
        if (!pourStart && sets[0]) pourStart = now;
        if (FIXED_POUR === null && FIXED === null && pourStart && pour < 1) {
            pour = clamp01(((now - pourStart) / 1000 - POUR_DELAY) / POUR_TIME);
        }
        const target = progress();
        shown += (target - shown) * (1 - Math.exp(-dt * 6));
        if (Math.abs(target - shown) < 0.0002) shown = target;
        if (draw(shown) && !started) {
            started = true;
            root.classList.add('tour-ready');
        }
    }
    function play() {
        if (running || document.hidden) return;
        running = true;
        last = 0;
        raf = window.requestAnimationFrame(frame);
    }
    function stop() {
        running = false;
        if (raf) window.cancelAnimationFrame(raf);
        raf = 0;
    }

    canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); stop(); fail(); });
    resize();
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
            resize();
            if (mobileSet() !== mobile) {   // portrait <-> landscape: the other photo set
                mobile = mobileSet();
                sets.fill(null);
                loadAll().catch(() => {});
            }
        }, 150);
    });
    loadAll().catch((error) => {
        console.warn('Tour hero:', error);
        if (!sets[0]) fail();
    });
    new IntersectionObserver(([entry]) => (entry.isIntersecting ? play() : stop())).observe(hero);
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));

    // "Skip the tour" is a plain #after-hero link: js/home.js glides there (Lenis) and moves the focus.
})();
