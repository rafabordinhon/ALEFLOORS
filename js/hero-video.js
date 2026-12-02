// Ale Floors — home hero: a photoreal walk living room -> kitchen -> pool deck -> garage, driven by the scroll.
// The walk (an AI video made in Higgsfield) is played as a sequence of still frames drawn on a canvas
// (assets/tour/d = computers, assets/tour/m = phones, a vertical crop): every scroll step just draws a picture
// that is already loaded, so the background always moves with the page. (Scrubbing a <video> instead
// stalls in many browsers: each jump to a new time can take 100-200 ms, and the picture freezes meanwhile.)
// 12 frames per second of the walk; between two frames the next one fades in, so the motion stays fluid.
// js/home.js keeps doing the rest with the same progress (room cards, skip).
//
// It holds on each room (where the floor card shows) and moves between them:
//   p 0.00-0.07 living room | 0.07-0.30 walk to the kitchen | 0.30-0.40 kitchen
//   p 0.40-0.62 out to the pool | 0.62-0.70 pool deck | 0.70-0.93 into the garage | 0.93-1.00 garage
// Without it (reduced motion, data saver, no canvas) the still images of the rooms stay, as before.
// URL option: ?novideo shows the stills.
(() => {
    'use strict';

    const hero = document.getElementById('showroom');
    const canvas = hero && hero.querySelector('.hero-seq');
    if (!canvas) return;
    const params = new URLSearchParams(window.location.search);
    const off = () => canvas.remove();
    if (params.has('novideo')) { off(); return; }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { off(); return; }
    if (navigator.connection && navigator.connection.saveData) { off(); return; }
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) { off(); return; }

    // a reload starts at the top of the page (not halfway through the walk)
    if ('scrollRestoration' in history && !window.location.hash) {
        history.scrollRestoration = 'manual';
        // ScrollTrigger keeps its own scroll memory and would put "auto" back: tell it too
        if (window.ScrollTrigger && window.ScrollTrigger.clearScrollMemory) window.ScrollTrigger.clearScrollMemory('manual');
        const toTop = () => {
            if (window.aleLenis) window.aleLenis.scrollTo(0, { immediate: true, force: true });
            window.scrollTo(0, 0);
        };
        toTop();
        window.addEventListener('load', toTop, { once: true });
    }

    // ---------- the frames ----------
    const COUNT = 256;            // assets/tour/{d,m}/000.webp ... 255.webp
    const FPS = 12;               // frames per second of the walk
    const V = '?v=20261202';
    const portrait = () => window.innerWidth / window.innerHeight < 0.75;
    let set = portrait() ? 'm' : 'd';
    let frames = [];              // Image or null, per frame
    let loaded = [];              // true once decoded
    let dirty = true;

    // order: first frame, then coarse to fine (every 32nd, 16th, ... 1st), so the whole walk is soon
    // available in rough steps and fills in; meanwhile the nearest loaded frame is drawn
    function loadOrder() {
        const order = [0];
        const seen = new Set(order);
        for (let step = 32; step >= 1; step /= 2) {
            for (let i = 0; i < COUNT; i += step) if (!seen.has(i)) { seen.add(i); order.push(i); }
        }
        return order;
    }
    let generation = 0;
    function loadSet() {
        const gen = ++generation;
        frames = new Array(COUNT).fill(null);
        loaded = new Array(COUNT).fill(false);
        const queue = loadOrder();
        const next = () => {
            if (gen !== generation || !queue.length) return;
            const i = queue.shift();
            const img = new Image();
            img.decoding = 'async';
            img.src = `assets/tour/${set}/${String(i).padStart(3, '0')}.webp${V}`;
            frames[i] = img;
            const done = () => {
                if (gen !== generation) return;
                loaded[i] = true;
                if (i === 0) onReady();
                dirty = true;
                next();
            };
            if (img.decode) img.decode().then(done, () => (img.complete && img.naturalWidth ? done() : next()));
            else { img.onload = done; img.onerror = next; }
        };
        for (let k = 0; k < 6; k++) next();     // six downloads at a time
    }

    // nearest loaded frame at or below / above i
    const below = (i) => { for (let k = i; k >= 0; k--) if (loaded[k]) return k; return -1; };
    const above = (i) => { for (let k = i; k < COUNT; k++) if (loaded[k]) return k; return -1; };

    // ---------- scroll progress -> walk time (seconds) ----------
    const KITCHEN_AT = 10.28;     // where the camera reaches each room
    const POOL_AT = 15.37;
    const END = (COUNT - 1) / FPS;
    const KEYS = [[0, 0], [0.07, 0], [0.30, KITCHEN_AT], [0.40, KITCHEN_AT], [0.62, POOL_AT], [0.70, POOL_AT], [0.93, END], [1, END]];
    const ease = (t) => t * t * (3 - 2 * t);
    const timeAt = (p) => {
        for (let i = 1; i < KEYS.length; i++) {
            const [p1, v1] = KEYS[i];
            const [p0, v0] = KEYS[i - 1];
            if (p <= p1) return v0 + (v1 - v0) * ease((p - p0) / (p1 - p0 || 1));
        }
        return END;
    };
    // the floor card shows while the camera holds on a room (not at the very top: the title is there)
    const HOLDS = [[0.02, 0.065], [0.31, 0.39], [0.63, 0.69], [0.94, 1]];
    const floorCards = Array.from(hero.querySelectorAll('.floor-card'));

    const progress = () => {
        const range = hero.offsetHeight - window.innerHeight;
        if (range <= 0) return 0;
        return Math.min(1, Math.max(0, -hero.getBoundingClientRect().top / range));
    };

    // ---------- drawing ----------
    let cw = 0;
    let ch = 0;
    function resize() {
        const w = canvas.clientWidth || hero.clientWidth;
        const h = canvas.clientHeight || window.innerHeight;
        const scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4.2e6 / Math.max(1, w * h)));
        const bw = Math.max(2, Math.round(w * scale));
        const bh = Math.max(2, Math.round(h * scale));
        if (bw !== cw || bh !== ch) {
            canvas.width = cw = bw;
            canvas.height = ch = bh;
            ctx.imageSmoothingQuality = 'high';
            dirty = true;
        }
    }
    // CSS object-fit: cover, anchored a little below the middle (the floor matters)
    function drawCover(img, alpha) {
        const iw = img.naturalWidth;
        const ih = img.naturalHeight;
        const s = Math.max(cw / iw, ch / ih);
        const sw = cw / s;
        const sh = ch / s;
        ctx.globalAlpha = alpha;
        ctx.drawImage(img, (iw - sw) * 0.5, (ih - sh) * 0.6, sw, sh, 0, 0, cw, ch);
    }
    let drawnAt = -1;
    function draw(f) {
        const i = Math.floor(f);
        const a = f - i;
        let lo = below(i);
        const hi = a > 0.001 && i + 1 < COUNT ? above(i + 1) : -1;
        if (lo < 0) lo = above(i);
        if (lo < 0) return;
        // blend toward the next frame only when both are the true neighbours (no long jumps while loading)
        const blend = hi === i + 1 && lo === i ? Math.round(a * 20) / 20 : 0;
        const key = lo + blend;
        if (!dirty && key === drawnAt) return;
        drawnAt = key;
        dirty = false;
        drawCover(frames[lo], 1);
        if (blend > 0) drawCover(frames[hi], blend);
        ctx.globalAlpha = 1;
    }

    // ---------- loop: only while the hero is on screen ----------
    let ready = false;
    let running = false;
    let raf = 0;
    let onScreen = true;
    let lastCard = -2;
    function frame() {
        raf = 0;
        if (!running) return;
        const p = progress();
        draw(Math.min(COUNT - 1, timeAt(p) * FPS));

        let card = -1;
        HOLDS.forEach(([a, b], i) => { if (p >= a && p <= b) card = i; });
        if (card !== lastCard) {
            lastCard = card;
            floorCards.forEach((el) => el.classList.toggle('is-on', Number(el.dataset.room) === card));
            hero.classList.toggle('is-floor-moment', card >= 0);
        }
        raf = window.requestAnimationFrame(frame);
    }
    const play = () => {
        if (ready && onScreen && !document.hidden && !running) {
            running = true;
            raf = window.requestAnimationFrame(frame);
        }
    };
    const stop = () => { running = false; if (raf) window.cancelAnimationFrame(raf); raf = 0; };

    // the first frame is in: show the canvas over the still image
    function onReady() {
        if (ready) return;
        ready = true;
        resize();
        draw(Math.min(COUNT - 1, timeAt(progress()) * FPS));
        document.documentElement.classList.add('has-video');
        play();
    }

    let resizeTimer = 0;
    window.addEventListener('resize', () => {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
            resize();
            const next = portrait() ? 'm' : 'd';
            if (next !== set) { set = next; drawnAt = -1; loadSet(); }   // phone turned: the other crop
        }, 150);
    });

    new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting;
        document.documentElement.classList.toggle('in-hero', onScreen);   // css/base.css: no glass header over the walk
        if (onScreen) play(); else stop();
    }).observe(hero);
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));

    loadSet();
})();
