// Ale Floors — home hero: a photoreal walk living room -> kitchen -> pool deck -> garage
// (AI video made in Higgsfield, assets/video/). Scrolling through the tall hero scrubs the video;
// js/home.js keeps doing the rest with the same progress (captions, arrow, skip).
//
// It holds on each room (where the floor card shows) and moves between them:
//   p 0.00-0.07 living room | 0.07-0.30 walk to the kitchen | 0.30-0.40 kitchen
//   p 0.40-0.62 out to the pool | 0.62-0.70 pool deck | 0.70-0.93 into the garage | 0.93-1.00 garage
// (js/home.js switches the captions halfway through each walk: keep both in step.)
// The video is encoded with a keyframe every few frames so seeking is instant (see tools/make-hero-video.sh).
// Without it (reduced motion, data saver, error) the still images stay, as before.
// URL options: ?3d brings back the old Three.js tour (js/hero-3d.js); ?novideo shows the stills.
(() => {
    'use strict';

    const hero = document.getElementById('showroom');
    const video = hero && hero.querySelector('.hero-video');
    if (!video) return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('3d') || params.has('novideo')) { video.remove(); return; }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { video.remove(); return; }
    if (navigator.connection && navigator.connection.saveData) { video.remove(); return; }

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

    const V = '?v=20261202';
    const small = window.matchMedia('(max-width: 1023px)').matches;
    const url = (small ? video.dataset.srcMobile : video.dataset.src) + V;

    // iPhone/iPad (and every browser on iOS) only decode a video that is muted + inline, and only
    // after it has played once: until then seeking shows nothing and 'loadeddata' may never fire.
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');

    // Load the whole file and play it from memory: scrubbing needs a seekable video, and a video
    // streamed from a server without Range support (python -m http.server, some CDNs) can't seek.
    // The file is small (2-7 MB) and the hero needs all of it anyway. If fetch fails, stream it.
    // The blob gets an explicit type: Safari refuses a blob video without one.
    fetch(url)
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then((blob) => URL.createObjectURL(new Blob([blob], { type: 'video/mp4' })))
        .catch(() => url)
        .then((src) => {
            video.src = src;
            video.load();
            if (touch) prime();
        });

    // Phones/tablets only: "unlock" the video for scrubbing (iOS draws nothing until it has played once).
    // A muted inline play() is allowed without a tap and is paused at its first frame, while the video is
    // still hidden. In iOS Low Power Mode play() is refused, so it is tried again on the first touch.
    // On a computer the video is never played: it only moves with the scroll.
    const touch = window.matchMedia('(pointer: coarse)').matches;
    let primed = false;
    function prime() {
        if (primed) return;
        let attempt;
        try { attempt = video.play(); } catch (error) { return; }
        if (attempt && typeof attempt.then === 'function') {
            attempt.then(() => { primed = true; video.pause(); onReady(); }).catch(() => {});
        }
    }
    const primeOnTouch = () => { if (!primed && video.src) prime(); };
    window.addEventListener('touchstart', primeOnTouch, { passive: true, once: true });
    window.addEventListener('pointerdown', primeOnTouch, { passive: true, once: true });

    // scroll progress -> video time (in parts of the video: 0 = start, 1 = end)
    // video times (s) where the camera reaches each room; the last one is the end of the video
    const KITCHEN_AT = 10.28;
    const POOL_AT = 15.37;
    const KEYS = [[0, 0], [0.07, 0], [0.30, KITCHEN_AT], [0.40, KITCHEN_AT], [0.62, POOL_AT], [0.70, POOL_AT], [0.93, -1], [1, -1]];
    const ease = (t) => t * t * (3 - 2 * t);
    const at = (t) => (t < 0 ? end() : Math.min(t, end()));
    const timeAt = (p) => {
        for (let i = 1; i < KEYS.length; i++) {
            const [p1, v1] = KEYS[i];
            const [p0, v0] = KEYS[i - 1];
            if (p <= p1) return at(v0) + (at(v1) - at(v0)) * ease((p - p0) / (p1 - p0 || 1));
        }
        return end();
    };
    // the floor card shows while the camera holds on a room (not at the very top: the title is there)
    const HOLDS = [[0.02, 0.065], [0.31, 0.39], [0.63, 0.69], [0.94, 1]];
    const floorCards = Array.from(hero.querySelectorAll('.floor-card'));

    const progress = () => {
        const range = hero.offsetHeight - window.innerHeight;
        if (range <= 0) return 0;
        return Math.min(1, Math.max(0, -hero.getBoundingClientRect().top / range));
    };
    const end = () => Math.max(0, (video.duration || 0) - 0.05);

    let ready = false;
    let shown = 0;          // smoothed time, seconds
    let running = false;
    let raf = 0;
    let onScreen = true;

    const frame = () => {
        raf = 0;
        if (!running) return;
        const p = progress();
        const target = timeAt(p);
        // the video is exactly where the scroll is: it moves only while the page moves
        // (the page scroll itself is already smoothed by Lenis)
        shown = target;
        if (!video.seeking && Math.abs(video.currentTime - shown) > 0.02) video.currentTime = shown;

        let card = -1;
        HOLDS.forEach(([a, b], i) => { if (p >= a && p <= b) card = i; });
        floorCards.forEach((el) => el.classList.toggle('is-on', Number(el.dataset.room) === card));
        hero.classList.toggle('is-floor-moment', card >= 0);

        raf = window.requestAnimationFrame(frame);
    };
    const play = () => {
        if (ready && onScreen && !document.hidden && !running) {
            running = true;
            raf = window.requestAnimationFrame(frame);
        }
    };
    const stop = () => { running = false; if (raf) window.cancelAnimationFrame(raf); raf = 0; };

    // the first frame is ready (desktop browsers: 'loadeddata'; iOS: once the priming play() worked)
    function onReady() {
        if (ready || !video.duration) return;
        ready = true;
        if (!video.paused) video.pause();
        shown = timeAt(progress());
        video.currentTime = shown;
        document.documentElement.classList.add('has-video');
        window.removeEventListener('touchstart', primeOnTouch);
        window.removeEventListener('pointerdown', primeOnTouch);
        play();
    }
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('canplay', onReady);
    // never let it run on its own
    video.addEventListener('playing', () => video.pause());
    video.addEventListener('error', () => {
        stop();
        document.documentElement.classList.remove('has-video');
        video.remove();
    });

    // only work while the hero is on screen
    new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting;
        document.documentElement.classList.toggle('in-hero', onScreen);   // css/base.css: no glass header over the video
        if (onScreen) play(); else stop();
    }).observe(hero);
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));
})();
