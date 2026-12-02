// Ale Floors — home, "Built layer by layer": the 4-layer epoxy flake floor built in 3D while the visitor scrolls.
//   01 surface preparation  the stained top of the slab is ground off (a glowing line sweeps across, dust rises)
//   02 primer               rolled on
//   03 base coat + flakes   rolled on, then the flakes rain down and settle
//   04 top coat             a clear, glossy coat rolled on; then the exploded layers close into the finished floor
// The section is tall and its stage sticks to the screen (css/home.css, .is-layered). Three.js (js/vendor/) is only
// downloaded when the visitor gets near. Without WebGL2, or with reduced motion, the four steps stay a plain list.
// URL option: ?layers=0..1 freezes the scene at that point of the scroll (screenshots).

const section = document.getElementById('process');
const canvas = section && section.querySelector('.layers-canvas');
const params = new URLSearchParams(window.location.search);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const FIXED = params.has('layers') ? clamp01(parseFloat(params.get('layers')) || 0) : null;

function capable() {
    if (!canvas) return false;
    if (FIXED === null && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch (error) {
        return false;
    }
}

if (capable()) {
    section.classList.add('is-layered');
    const near = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        near.disconnect();
        Promise.all([import('./vendor/three.module.min.js'), import('./vendor/RoomEnvironment.js')])
            .then(([THREE, env]) => start(THREE, env.RoomEnvironment))
            .catch((error) => {
                console.warn('Layers 3D disabled:', error);
                section.classList.remove('is-layered', 'is-ready');
            });
    }, { rootMargin: '150% 0px 150% 0px' });
    near.observe(section);
}

function start(THREE, RoomEnvironment) {
    const track = section.querySelector('.process-track');
    const visual = canvas.parentElement;
    const steps = Array.from(section.querySelectorAll('.step'));
    const tags = Array.from(section.querySelectorAll('.layer-tags li'));
    const coarse = window.matchMedia('(pointer: coarse)').matches;

    // ---------- timeline (scroll progress of the section, 0..1) ----------
    const STEP_AT = [0, 0.22, 0.44, 0.7];
    const seg = (p, a, b) => clamp01((p - a) / (b - a));
    const smooth = (t) => t * t * (3 - 2 * t);

    // ---------- renderer, scene, camera ----------
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: FIXED !== null });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.85;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);

    const sun = new THREE.DirectionalLight(0xfff3e4, 2.4);
    sun.position.set(-3, 6, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -2.4, right: 2.4, top: 2.4, bottom: -2.4, near: 1, far: 16 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d3c9, 0.5));

    // ---------- textures (concrete from the site's images; the rest drawn here) ----------
    const loader = new THREE.TextureLoader();
    const concreteMap = loader.load('assets/images/hero/concrete.webp', () => { dirty = true; });
    concreteMap.colorSpace = THREE.SRGBColorSpace;
    concreteMap.wrapS = concreteMap.wrapT = THREE.RepeatWrapping;
    concreteMap.repeat.set(3, 3);
    concreteMap.anisotropy = 4;

    function canvasTexture(size, draw) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        draw(c.getContext('2d'), size);
        const texture = new THREE.CanvasTexture(c);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        return texture;
    }
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    // the slab before grinding: stains, oil marks, scratches
    const stainedMap = canvasTexture(512, (g, n) => {
        g.fillStyle = '#86837d';
        g.fillRect(0, 0, n, n);
        for (let i = 0; i < 70; i++) {
            const x = rand() * n; const y = rand() * n; const r = 20 + rand() * 90;
            const grad = g.createRadialGradient(x, y, 0, x, y, r);
            const dark = rand() < 0.5;
            grad.addColorStop(0, dark ? 'rgba(52, 46, 40, 0.35)' : 'rgba(160, 154, 142, 0.3)');
            grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            g.fillStyle = grad;
            g.fillRect(x - r, y - r, r * 2, r * 2);
        }
        g.strokeStyle = 'rgba(40, 36, 32, 0.25)';
        for (let i = 0; i < 40; i++) {
            g.lineWidth = 0.5 + rand();
            g.beginPath();
            const x = rand() * n; const y = rand() * n;
            g.moveTo(x, y);
            g.lineTo(x + (rand() - 0.5) * 140, y + (rand() - 0.5) * 40);
            g.stroke();
        }
        for (let i = 0; i < 2600; i++) {
            g.fillStyle = rand() < 0.5 ? 'rgba(30, 28, 26, 0.35)' : 'rgba(200, 196, 188, 0.3)';
            g.fillRect(rand() * n, rand() * n, 1 + rand() * 2, 1 + rand() * 2);
        }
    });
    // soft shadow under the slab
    const blobMap = canvasTexture(256, (g, n) => {
        const grad = g.createRadialGradient(n / 2, n / 2, n * 0.2, n / 2, n / 2, n / 2);
        grad.addColorStop(0, 'rgba(0, 0, 0, 0.5)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, n, n);
    });

    // ---------- the slab and the layers ----------
    const SIZE = 2.2;
    const HALF = SIZE / 2;
    const SLAB = 0.42;
    const T_PRIMER = 0.03;
    const T_BASE = 0.06;
    const T_TOP = 0.05;
    const GAP = 0.3;              // space between layers in the exploded view

    const root = new THREE.Group();
    scene.add(root);

    const blob = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 2.1, SIZE * 2.1), new THREE.MeshBasicMaterial({ map: blobMap, transparent: true, depthWrite: false, opacity: 0.55 }));
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = -SLAB + 0.002;
    root.add(blob);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.12 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -SLAB;
    ground.receiveShadow = true;
    root.add(ground);

    const concreteMat = new THREE.MeshStandardMaterial({ map: concreteMap, color: 0xc9c4bb, roughness: 0.92 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(SIZE, SLAB, SIZE), concreteMat);
    slab.position.y = -SLAB / 2;
    slab.castShadow = slab.receiveShadow = true;
    root.add(slab);

    // ground (clean) top, and the stained top over it that the grinder takes off
    const groundTopMat = new THREE.MeshStandardMaterial({ map: concreteMap, color: 0xe2ded6, roughness: 0.62 });
    const groundTop = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), groundTopMat);
    groundTop.rotation.x = -Math.PI / 2;
    groundTop.position.y = 0.0015;
    groundTop.receiveShadow = true;
    root.add(groundTop);
    const grindPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), HALF);
    const stainedMat = new THREE.MeshStandardMaterial({ map: stainedMap, roughness: 0.95, clippingPlanes: [grindPlane] });
    const stained = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), stainedMat);
    stained.rotation.x = -Math.PI / 2;
    stained.position.y = 0.003;
    stained.receiveShadow = true;
    root.add(stained);

    // the grinding line: a thin glowing bar sweeping across, with a soft glow under it
    const grindLine = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.012, SIZE + 0.04), new THREE.MeshBasicMaterial({ color: 0xff5a4a, toneMapped: false }));
    const grindGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.4, SIZE + 0.04), new THREE.MeshBasicMaterial({ color: 0xff5a4a, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }));
    grindGlow.rotation.x = -Math.PI / 2;
    root.add(grindLine, grindGlow);

    // dust: points emitted where the line passes, rising and fading
    const DUST = coarse ? 260 : 420;
    const dustGeo = new THREE.BufferGeometry();
    const dustSeed = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) {
        dustSeed[i * 3] = (rand() * 2 - 1) * HALF;
        dustSeed[i * 3 + 1] = (rand() * 2 - 1) * HALF;
        dustSeed[i * 3 + 2] = rand();
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
    dustGeo.setAttribute('seed', new THREE.BufferAttribute(dustSeed, 3));
    const dustMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uSweep: { value: -10 }, uScale: { value: 1 } },
        vertexShader: `
            attribute vec3 seed;
            uniform float uSweep;
            uniform float uScale;
            varying float vAlpha;
            void main() {
                float life = (uSweep - seed.x) / (0.5 + seed.z * 0.4);
                vAlpha = (life > 0.0 && life < 1.0) ? (1.0 - life) * 0.4 : 0.0;
                float l = clamp(life, 0.0, 1.0);
                vec3 p = vec3(seed.x - 0.12 * l, 0.01 + l * (0.18 + seed.z * 0.4), seed.y + (seed.z - 0.5) * 0.3 * l);
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = uScale * (1.5 + seed.z * 3.0) * (0.6 + l) / -mv.z;
            }`,
        fragmentShader: `
            varying float vAlpha;
            void main() {
                float d = length(gl_PointCoord - 0.5);
                if (d > 0.5) discard;
                gl_FragColor = vec4(0.78, 0.76, 0.72, vAlpha * smoothstep(0.5, 0.15, d));
            }`,
    });
    const dust = new THREE.Points(dustGeo, dustMat);
    dust.frustumCulled = false;
    root.add(dust);

    // the three coats: each in a group (so the exploded view can move it), rolled on behind a clipping plane
    function makeCoat(thickness, material, plane) {
        material.clippingPlanes = [plane];
        material.clipShadows = true;
        const group = new THREE.Group();
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(SIZE, thickness, SIZE), material);
        mesh.position.y = thickness / 2;
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
        root.add(group);
        return { group, mesh, plane, thickness };
    }
    const primer = makeCoat(T_PRIMER, new THREE.MeshPhysicalMaterial({ color: 0xc9b48a, roughness: 0.32, clearcoat: 0.6, transparent: true, opacity: 0.82 }), new THREE.Plane(new THREE.Vector3(0, 0, -1), -HALF - 0.2));
    const base = makeCoat(T_BASE, new THREE.MeshStandardMaterial({ color: 0x64676b, roughness: 0.5 }), new THREE.Plane(new THREE.Vector3(-1, 0, 0), -HALF - 0.2));
    // the clear top coat: only its reflections are added (black + additive), so the flakes show through it.
    // The blend leaves the canvas alpha alone, otherwise it would paint black over the page where nothing is behind it.
    const top = makeCoat(T_TOP, new THREE.MeshPhysicalMaterial({
        color: 0x000000, roughness: 0.05, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.04, envMapIntensity: 0.9,
        transparent: true, depthWrite: false,
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }), new THREE.Plane(new THREE.Vector3(0, 0, -1), -HALF - 0.2));
    top.mesh.castShadow = false;
    // a faint tint so the clear coat reads as a layer while it floats
    const topTint = new THREE.Mesh(top.mesh.geometry, new THREE.MeshStandardMaterial({ color: 0xc4d0d6, roughness: 0.1, transparent: true, opacity: 0.22, depthWrite: false, clippingPlanes: [top.plane] }));
    topTint.position.copy(top.mesh.position);
    top.group.add(topTint);

    // flakes: a "Domino" blend (black, white and grays), falling onto the base coat
    const BLEND = [['#c8c8c2', 0.31], ['#141514', 0.29], ['#e3e3e0', 0.17], ['#ebebe8', 0.14], ['#8d8c87', 0.09]];
    const FLAKES = coarse ? 1100 : 1900;
    const flakeMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.55 }), FLAKES);
    flakeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    flakeMesh.frustumCulled = false;
    const flakeData = [];
    const color = new THREE.Color();
    for (let i = 0; i < FLAKES; i++) {
        let pick = rand();
        let hex = BLEND[0][0];
        for (const [c, share] of BLEND) { if (pick < share) { hex = c; break; } pick -= share; }
        flakeMesh.setColorAt(i, color.set(hex));
        flakeData.push({
            x: (rand() * 2 - 1) * (HALF - 0.03),
            z: (rand() * 2 - 1) * (HALF - 0.03),
            w: 0.028 + rand() * 0.04,
            d: 0.02 + rand() * 0.035,
            ry: rand() * Math.PI,
            rx0: (rand() - 0.5) * 6,
            rz0: (rand() - 0.5) * 6,
            h0: 1.2 + rand() * 0.9,
            delay: rand() * 0.72,
            lift: rand() * 0.004,
        });
    }
    base.group.add(flakeMesh);
    const dummy = new THREE.Object3D();
    let lastFlakes = -1;
    function updateFlakes(k) {
        if (Math.abs(k - lastFlakes) < 1e-5) return;
        lastFlakes = k;
        flakeData.forEach((f, i) => {
            const t = clamp01((k - f.delay) / 0.28);
            if (t <= 0) {
                dummy.scale.setScalar(0);
            } else {
                const fall = t * t;                       // gravity
                dummy.position.set(f.x, T_BASE + 0.003 + f.lift + (1 - fall) * f.h0, f.z);
                dummy.rotation.set(f.rx0 * (1 - t), f.ry + (1 - t) * 2, f.rz0 * (1 - t));
                dummy.scale.set(f.w, 0.004, f.d);
            }
            dummy.updateMatrix();
            flakeMesh.setMatrixAt(i, dummy.matrix);
        });
        flakeMesh.instanceMatrix.needsUpdate = true;
    }

    // paint roller: the cover is tinted like the coat it applies; the handle points back
    const roller = new THREE.Group();
    const coverMat = new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 1 });
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, SIZE + 0.1, 28), coverMat);
    cover.castShadow = true;
    const metal = new THREE.MeshStandardMaterial({ color: 0x3a3c40, metalness: 0.8, roughness: 0.35 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.5, 10), metal);
    pole.castShadow = true;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 12), new THREE.MeshStandardMaterial({ color: 0xcf3434, roughness: 0.6 }));
    roller.add(cover, pole, grip);
    root.add(roller);
    function placeRoller(axis, s, y, k, tint) {
        roller.visible = k > 0 && k < 1;
        if (!roller.visible) return;
        coverMat.color.set(tint);
        const back = axis === 'z' ? new THREE.Vector3(0, 0.62, -0.78) : new THREE.Vector3(-0.78, 0.62, 0);
        if (axis === 'z') {
            roller.position.set(0, y + 0.075, s);
            cover.rotation.set(0, 0, Math.PI / 2);
            cover.rotation.x = s / 0.075;
        } else {
            roller.position.set(s, y + 0.075, 0);
            cover.rotation.set(Math.PI / 2, 0, 0);
            cover.rotation.y = s / 0.075;
        }
        pole.position.copy(back).multiplyScalar(0.75);
        pole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), back);
        grip.position.copy(back).multiplyScalar(1.5);
        grip.quaternion.copy(pole.quaternion);
    }

    // ---------- labels ----------
    const v = new THREE.Vector3();
    function placeTag(el, on, x, y, z) {
        el.classList.toggle('is-on', on);
        if (!on) return;
        v.set(x, y, z).project(camera);
        const px = (v.x * 0.5 + 0.5) * visual.clientWidth;
        const py = (-v.y * 0.5 + 0.5) * visual.clientHeight;
        el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translateY(-50%)`;
    }

    // ---------- size ----------
    let aspect = 1;
    let narrow = false;
    function resize() {
        const w = visual.clientWidth;
        const h = visual.clientHeight;
        if (!w || !h) return;
        narrow = w < 600;
        renderer.setSize(w, h, false);
        aspect = w / h;
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        dustMat.uniforms.uScale.value = h * renderer.getPixelRatio() * 0.06;
        dirty = true;
    }

    // ---------- one frame of the scene at progress p ----------
    const sweep = (k) => -HALF - 0.12 + (SIZE + 0.24) * smooth(k);
    function update(p) {
        const grind = seg(p, 0.03, 0.18);
        const kPrimer = seg(p, 0.25, 0.4);
        const kBase = seg(p, 0.46, 0.56);
        const kFlakes = seg(p, 0.55, 0.69);
        const kTop = seg(p, 0.72, 0.84);
        const merge = smooth(seg(p, 0.86, 0.95));
        const shine = seg(p, 0.86, 1);

        // the exploded view closes at the end
        const gap = GAP * (1 - merge);
        primer.group.position.y = gap;
        base.group.position.y = primer.group.position.y + T_PRIMER + gap;
        top.group.position.y = base.group.position.y + T_BASE + 0.008 + gap;

        // 01 grinding
        const gx = sweep(grind);
        grindPlane.constant = -gx;
        stained.visible = grind < 1;
        grindLine.visible = grindGlow.visible = grind > 0 && grind < 1;
        grindLine.position.set(gx, 0.008, 0);
        grindGlow.position.set(gx - 0.12, 0.004, 0);
        dustMat.uniforms.uSweep.value = grind > 0 && grind < 1 ? gx : (grind >= 1 ? 10 : -10);

        // 02-04 coats
        primer.plane.constant = sweep(kPrimer);
        base.plane.constant = sweep(kBase);
        top.plane.constant = sweep(kTop);
        primer.group.visible = kPrimer > 0;
        base.group.visible = kBase > 0;
        top.group.visible = kTop > 0;
        updateFlakes(kFlakes);

        if (kPrimer > 0 && kPrimer < 1) placeRoller('z', sweep(kPrimer), primer.group.position.y + T_PRIMER, kPrimer, 0xd8c39a);
        else if (kBase > 0 && kBase < 1) placeRoller('x', sweep(kBase), base.group.position.y + T_BASE, kBase, 0x76797d);
        else if (kTop > 0 && kTop < 1) placeRoller('z', sweep(kTop), top.group.position.y + T_TOP, kTop, 0xf4f6f7);
        else roller.visible = false;

        // the light sweeps over the finished gloss
        scene.environmentRotation.y = -1.0 + shine * 1.4;   // ends where the room's bright panels don't wash out the flakes
        top.mesh.material.envMapIntensity = 0.9 - 0.45 * merge + 0.8 * Math.sin(shine * Math.PI);
        topTint.material.opacity = 0.04 + 0.18 * (1 - merge);   // the tint only shows the coat while it floats

        // camera: a slow turn around the slice, lower and closer at the end
        const stackTop = top.group.position.y + T_TOP;
        const center = (stackTop - SLAB) / 2 - 0.05;
        const az = 0.62 + 0.32 * p;
        const el = 0.5 + 0.1 * merge;
        const fit = (aspect < 1 ? 1.35 / Math.max(0.55, aspect) : 1.25) * (narrow ? 1.12 : 1);   // narrow screens: step back
        const radius = (6.3 - 0.3 * merge) * fit;
        camera.position.set(Math.sin(az) * Math.cos(el) * radius, center + Math.sin(el) * radius, Math.cos(az) * Math.cos(el) * radius);
        camera.lookAt(0, center - 0.05, 0);
        camera.updateMatrixWorld();

        // labels on the right edge of each layer, while the view is exploded
        // (narrow screens: only the newest layer's, they would overlap)
        const exploded = merge < 0.5;
        const edge = HALF + 0.02;
        const newest = kTop > 0.4 ? 3 : kBase > 0.4 ? 2 : kPrimer > 0.4 ? 1 : 0;
        const show = (i) => exploded && i <= newest && (!narrow || i === newest);
        placeTag(tags[0], show(0), edge, -SLAB / 2, edge);
        placeTag(tags[1], show(1), edge, primer.group.position.y + T_PRIMER / 2, edge);
        placeTag(tags[2], show(2), edge, base.group.position.y + T_BASE / 2, edge);
        placeTag(tags[3], show(3), edge, top.group.position.y + T_TOP / 2, edge);
        placeTag(tags[4], merge > 0.85, edge, stackTop, edge);

        // the step being built
        let active = 0;
        STEP_AT.forEach((at, i) => { if (p >= at) active = i; });
        steps.forEach((step, i) => {
            step.classList.toggle('is-active', i === active);
            step.classList.toggle('is-done', i < active || merge > 0.5);
        });
    }

    // ---------- loop: follows the scroll smoothly; draws only when something changed ----------
    const progress = () => {
        if (FIXED !== null) return FIXED;
        const range = track.offsetHeight - window.innerHeight;
        if (range <= 0) return 0;
        return clamp01(-track.getBoundingClientRect().top / range);
    };
    let shown = progress();
    let drawn = -1;
    let dirty = true;
    let running = false;
    let raf = 0;
    let last = 0;
    function frame(now) {
        raf = 0;
        if (!running) return;
        raf = window.requestAnimationFrame(frame);
        if (!compiled) return;
        const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60);
        last = now;
        const target = progress();
        shown += (target - shown) * (1 - Math.exp(-dt * 7));
        if (Math.abs(target - shown) < 0.0004) shown = target;
        if (!dirty && Math.abs(shown - drawn) < 0.00005) return;
        dirty = false;
        drawn = shown;
        update(shown);
        renderer.render(scene, camera);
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

    new ResizeObserver(resize).observe(visual);
    resize();
    update(shown);
    // compile the shaders in the background (where the browser can), so the page doesn't hitch
    // while the visitor scrolls toward the section; then the first frame
    let compiled = false;
    const firstFrame = () => {
        compiled = true;
        dirty = true;
        renderer.render(scene, camera);
        section.classList.add('is-ready');
    };
    if (renderer.compileAsync && renderer.extensions.has('KHR_parallel_shader_compile')) renderer.compileAsync(scene, camera).then(firstFrame, firstFrame);
    else firstFrame();

    new IntersectionObserver(([entry]) => (entry.isIntersecting ? play() : stop())).observe(section);
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));
}
