// =========================================
// Water Bottle 3D Animation with Three.js
// =========================================

// Global variables
let scene, camera, renderer, mixer;
let clock = new THREE.Clock();
let currentCameraPosition = new THREE.Vector3();
let currentCameraLookAt = new THREE.Vector3();
let smoothScrollProgress = 0;
let scrollProgress = 0;
let highlightLight, productSpotlight;

// Debugging utilities (enable with ?debug=1 or window.CNVS_DEBUG=true)
let DEBUG = (typeof window !== 'undefined' && (window.CNVS_DEBUG === true || /(?:^|[?&])debug=1(?:&|$)/.test(window.location.search)));
function dlog() { if (DEBUG && typeof console !== 'undefined') console.log('[CNVS]', ...arguments); }
let __lastLoggedProgress = -1;
let __lastUIProgress = -1;
let __stickyState = null;
let __dots = null;
let __fills = null;

// Performance optimizations
let precomputedCameraPath = [];
let spacerHeight = 0;
let isScrolling = false;
let isMobile = /Mobi|Android/i.test(navigator.userAgent);

// === Virtual Scroll (global page scroll hijack) ===
let virtualScrollY = 0;
let targetScrollY = 0;
let maxScrollY = 0;
let lastTouchYGlobal = null;
const VSCROLL_WHEEL_SPEED = 1.0;     // pixels per deltaY unit
const VSCROLL_TOUCH_SPEED = isMobile ? 1.8 : 1.0;     // pixels per touch delta
const VSCROLL_KEY_STEP = 120;        // pixels per key step
const VSCROLL_SMOOTHING = 0.15;      // 0..1 lerp factor per frame

function computeMaxScrollY() {
    const scrollHeight = (document.scrollingElement || document.documentElement).scrollHeight || 0;
    const viewport = window.innerHeight || document.documentElement.clientHeight || 0;
    maxScrollY = Math.max(0, scrollHeight - viewport);
}

function clampScrollY(v) { return Math.max(0, Math.min(maxScrollY, v)); }

function onGlobalWheel(e) {
    if (!e) return;
    if (e.ctrlKey) return; // allow browser zoom gesture
    e.preventDefault();
    computeMaxScrollY();
    targetScrollY = clampScrollY(targetScrollY + e.deltaY * VSCROLL_WHEEL_SPEED);
}

function onGlobalTouchStart(e) {
    if (!e.touches || !e.touches.length) return;
    lastTouchYGlobal = e.touches[0].clientY;
}

function onGlobalTouchMove(e) {
    if (lastTouchYGlobal == null) return;
    const currentY = e.touches[0].clientY;
    const deltaY = lastTouchYGlobal - currentY; // natural direction
    lastTouchYGlobal = currentY;
    e.preventDefault();
    computeMaxScrollY();
    targetScrollY = clampScrollY(targetScrollY + deltaY * VSCROLL_TOUCH_SPEED);
}

function onGlobalTouchEnd() { lastTouchYGlobal = null; }

function onGlobalKeyDown(e) {
    if (!e) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable)) return;
    let delta = 0;
    if (e.key === 'ArrowDown') delta = VSCROLL_KEY_STEP;
    else if (e.key === 'ArrowUp') delta = -VSCROLL_KEY_STEP;
    else if (e.key === 'PageDown') delta = (window.innerHeight || 600) * 0.9;
    else if (e.key === 'PageUp') delta = -(window.innerHeight || 600) * 0.9;
    else if (e.key === ' ') delta = (e.shiftKey ? -1 : 1) * ((window.innerHeight || 600) * 0.9);
    if (delta !== 0) {
        e.preventDefault();
        computeMaxScrollY();
        targetScrollY = clampScrollY(targetScrollY + delta);
    }
}

function initVirtualScroll() {
    // Initialize from current position
    const current = window.pageYOffset || document.documentElement.scrollTop || 0;
    virtualScrollY = current;
    targetScrollY = current;
    computeMaxScrollY();

    window.addEventListener('wheel', onGlobalWheel, { passive: false });
    window.addEventListener('keydown', onGlobalKeyDown, { passive: false });
    window.addEventListener('touchstart', onGlobalTouchStart, { passive: false });
    window.addEventListener('touchmove', onGlobalTouchMove, { passive: false });
    window.addEventListener('touchend', onGlobalTouchEnd, { passive: true });
    window.addEventListener('resize', computeMaxScrollY);
}

function applyVirtualScrollStep() {
    computeMaxScrollY();
    targetScrollY = clampScrollY(targetScrollY);
    // Smooth approach
    virtualScrollY += (targetScrollY - virtualScrollY) * VSCROLL_SMOOTHING;
    // Avoid sub-pixel accumulation stutter
    const y = Math.round(virtualScrollY);
    window.scrollTo(0, y);
}
// === End Virtual Scroll ===

// Scroll length multiplier for bottle section (1 = current, 3 = 3x longer)
const DEFAULT_SECTION_SCROLL_MULTIPLIER = 2.5;

function getSectionScrollMultiplier() {
    const wrapper = document.getElementById('bottle-wrapper');
    const host = wrapper || document.getElementById('bottle-section');
    if (!host) return DEFAULT_SECTION_SCROLL_MULTIPLIER;
    const attr = host.getAttribute('data-scroll-multiplier');
    const parsed = attr ? parseFloat(attr) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_SECTION_SCROLL_MULTIPLIER;
}

// Ensure the bottle section has enough height to span the desired scroll duration
function setupSectionScrollLength() {
    const wrapper = document.getElementById('bottle-wrapper');
    const host = wrapper || document.getElementById('bottle-section');
    if (!host) return;

    let spacer = host.querySelector('.spacer');
    if (!spacer) {
        spacer = document.createElement('div');
        spacer.className = 'spacer';
        spacer.style.width = '1px';
        spacer.style.opacity = '0';
        spacer.style.pointerEvents = 'none';
        host.appendChild(spacer);
    }

    // Temporarily measure content height minus current spacer
    spacer.style.height = '0px';

    const rect = host.getBoundingClientRect();
    const viewport = window.innerHeight || document.documentElement.clientHeight;

    // Desired scrollable range inside the section in pixels
    const multiplier = getSectionScrollMultiplier();
    const desiredRange = Math.max(0, viewport * multiplier);

    // Current scrollable range without spacer (if content > viewport)
    const currentRange = Math.max(0, rect.height - viewport);

    // Extra height needed to reach desired scroll range
    const extra = Math.max(0, Math.round(desiredRange - currentRange));
    spacer.style.height = `${extra}px`;

    // Cache spacer height for any legacy usage
    spacerHeight = spacer.offsetHeight;
    dlog('setupSectionScrollLength', { multiplier, viewport, rectHeight: rect.height, desiredRange, currentRange, spacerExtra: extra, spacerHeight });
}

// Allow host page to control when scroll is hijacked
if (typeof window !== 'undefined' && window.CNVS_BOTTLE_ACTIVE === undefined) {
    window.CNVS_BOTTLE_ACTIVE = false;
}
window.enableBottleScroll = () => { window.CNVS_BOTTLE_ACTIVE = true; };
window.disableBottleScroll = () => { window.CNVS_BOTTLE_ACTIVE = false; };

// ------------------------------
// Scroll-hijacking configuration
// ------------------------------
// How fast virtual scroll progresses per pixel of wheel / touch delta
const WHEEL_SCROLL_SPEED = 0.001;
const TOUCH_SCROLL_SPEED = 0.002;

// Maximum virtual scroll value allowed (0 = top, 0.72 = end of animation)
const MAX_SCROLL_PROGRESS = 1.0;

// Track last touch position for touch-move deltas
let lastTouchY = null;

// Helper to clamp values between 0 and 1
function clampProgress(v) {
    return Math.max(0, Math.min(MAX_SCROLL_PROGRESS, v));
}

// Update the global scrollProgress variable and keep UI in sync
function setVirtualScrollProgress(value) {
    const clamped = clampProgress(value);
    if (clamped === scrollProgress) return;
    scrollProgress = clamped;
    // If we reach edges, allow page scroll to continue
    if (typeof window !== 'undefined') {
        if (scrollProgress <= 0.001 || scrollProgress >= (MAX_SCROLL_PROGRESS - 0.001)) {
            window.CNVS_BOTTLE_ACTIVE = false;
            if (window.disableBottleScroll) window.disableBottleScroll();
   
        }
    }
}

// Update background gradient based on current bottle
function updateBackgroundGradient() {
    const gradientMap = {
        'SAGE': 'var(--sage-gradient)',
        'MIMESIS': 'var(--mimesis-gradient)', 
        'RSOL': 'var(--rsol-gradient)'
    };
    
    const newGradient = gradientMap[currentBottle];
    if (newGradient) {
        document.documentElement.style.setProperty('--current-gradient', newGradient);
    }
}

// Wheel handler (desktop)
function onWheel(e) {
    if (!window.CNVS_BOTTLE_ACTIVE) return;
    e.preventDefault();
    setVirtualScrollProgress(scrollProgress + e.deltaY * WHEEL_SCROLL_SPEED);
}

// Touch handlers (mobile)
function onTouchStart(e) {
    if (!window.CNVS_BOTTLE_ACTIVE) return;
    lastTouchY = e.touches[0].clientY;
}

function onTouchMove(e) {
    if (!window.CNVS_BOTTLE_ACTIVE) return;
    if (lastTouchY === null) return;
    const currentY = e.touches[0].clientY;
    const deltaY = lastTouchY - currentY; // same sign as wheel delta
    lastTouchY = currentY;
    setVirtualScrollProgress(scrollProgress + deltaY * TOUCH_SCROLL_SPEED);
    e.preventDefault();
}

function onTouchEnd() {
    if (!window.CNVS_BOTTLE_ACTIVE) return;
    lastTouchY = null;
}

// Progress indicator sync (dots + fills)
function updateUIProgressIndicator(progress) {
    const normalized = progress / MAX_SCROLL_PROGRESS; // Map 0‒MAX to 0‒1 range
    if (Math.abs(normalized - __lastUIProgress) < 0.01) return; // throttle UI work
    __lastUIProgress = normalized;

    const activeIndex = Math.min(Math.floor(normalized * 3), 2);

    // Update CSS custom property for background gradient
    document.documentElement.style.setProperty('--scroll-progress', normalized);
    
    // Update background gradient with scroll position
    updateBackgroundGradient();

    // Lazy cache DOM nodes
    if (!__dots) __dots = document.querySelectorAll('.progress-dot');
    if (!__fills) __fills = document.querySelectorAll('.progress-fill');

    // Update dots
    __dots.forEach((dot, index) => {
        dot.classList.toggle('active', index <= activeIndex);
    });

    // Update fills
    __fills.forEach((fill, i) => {
        if (i < activeIndex) {
            fill.style.height = '100%';
        } else if (i === activeIndex) {
            const segmentProgress = (normalized * 3) - activeIndex;
            fill.style.height = (20 + segmentProgress * 80) + '%';
        } else {
            fill.style.height = '20%';
        }
    });
}

// Path to the single bottle model we want to display (legacy, kept for compatibility)
const bottleModelPath = '/static/models/sagebottle.glb';
// Will hold the loaded GLTF scene for the bottle
let bottleObject = null;

// Bottle models configuration
const bottleModels = {
    'SAGE': {
      path: '/static/models/sagebottle.glb',
      object: null,
      visible: true,
      opacity: 1.0,
      targetOpacity: 1.0,
      backgroundGradient: 'linear-gradient(to top, #0d1b2a 0%, #1b263b 30%, #415a77 60%, #778da9 100%)'
      // Theme: Cool, clean, oceanic — evokes nature and tranquility
    },
    'MIMESIS': {
      path: '/static/models/mimesisbottle.glb',
      object: null,
      visible: false,
      opacity: 0.0,
      targetOpacity: 0.0,
      backgroundGradient: 'linear-gradient(to top, #2b1000 0%, #5c1a00 30%, #a1440f 60%, #ff9b50 100%)'
      // Theme: Warm, earthy, dramatic — for bold, artisan energy
    },
    'RSOL': {
      path: '/static/models/rsolbottle.glb',
      object: null,
      visible: false,
      opacity: 0.0,
      targetOpacity: 0.0,
      backgroundGradient: 'linear-gradient(to top,rgb(55, 13, 38) 0%,rgb(106, 28, 74) 30%,rgb(141, 37, 100) 65%,rgb(180, 46, 129) 100%)'
      // Theme: Mysterious, moody, elegant — a premium luxurious tone
    }
};

let currentBottle = 'SAGE';
let transitionInProgress = false;
const transitionDuration = 0.5;

// Particle systems for each bottle
let particleSystems = {};
let particleGeometry, particleMaterial;

// Camera positions for a more dynamic camera path
const cameraPath = [
    { position: new THREE.Vector3(0, 5, 0), lookAt: new THREE.Vector3(0, 0, 0), progress: 0 },
    { position: new THREE.Vector3(2, 4.5, 2), lookAt: new THREE.Vector3(0, 0.2, 0), progress: 0.15 },
    { position: new THREE.Vector3(4, 3, 3), lookAt: new THREE.Vector3(0, 0.5, 0), progress: 0.3 },
    { position: new THREE.Vector3(5, 2, 4.5), lookAt: new THREE.Vector3(0, 0.3, 0), progress: 0.45 },
    { position: new THREE.Vector3(5, 2.5, 6), lookAt: new THREE.Vector3(0, 0, 0), progress: 0.6 },
    { position: new THREE.Vector3(3, 1, 5), lookAt: new THREE.Vector3(0, 0.5, 0), progress: 0.75 },
    { position: new THREE.Vector3(0, 0.5, 3), lookAt: new THREE.Vector3(0, 1, 0), progress: 0.9 },
    { position: new THREE.Vector3(-2, 3, 4), lookAt: new THREE.Vector3(0, 0.5, 0), progress: 1 }
];

// Precompute camera path for performance
function precomputeCameraPath() {
    const steps = 101; // 0 to 100 for 0.0 to 1.0 progress
    precomputedCameraPath = [];
    
    for (let i = 0; i < steps; i++) {
        const progress = i / (steps - 1);
        const easedProgress = easeInOutCubic(progress);
        const { start, end, segmentProgress } = findCameraPathPoints(easedProgress);
        
        const position = new THREE.Vector3().lerpVectors(start.position, end.position, segmentProgress);
        const lookAt = new THREE.Vector3().lerpVectors(start.lookAt, end.lookAt, segmentProgress);
        
        precomputedCameraPath.push({
            position: position.clone(),
            lookAt: lookAt.clone(),
            rotationZ: Math.sin(easedProgress * Math.PI * 0.5) * 0.05,
            bottleRotationY: easedProgress * Math.PI * 2.7,
            bottleRotationX: Math.sin(easedProgress * Math.PI) * 0.1,
            bottlePositionY: 0.5 + Math.sin(easedProgress * Math.PI * 3) * 0.1
        });
    }
}

// Force scroll to top on page load/reload
window.onload = () => {
    window.scrollTo(0, 0);
    setTimeout(() => window.scrollTo(0, 0), 10);
    if (history.scrollRestoration) history.scrollRestoration = 'manual';
    
    // Setup extended scroll length for bottle section (run multiple times to avoid layout races)
    const prepareBottleScroll = () => {
        setupSectionScrollLength();
        const section = document.getElementById('bottle-section');
        if (section) section.classList.add('sticky');
        // Reset progress to the start after layout settles
        scrollProgress = 0;
        smoothScrollProgress = 0;
    };
    // Immediate and delayed attempts to handle late fonts/images/layout
    prepareBottleScroll();
    requestAnimationFrame(prepareBottleScroll);
    setTimeout(prepareBottleScroll, 150);
    setTimeout(prepareBottleScroll, 400);

    // Cache spacer height for performance
    setTimeout(() => {
        const spacerElement = document.querySelector('.spacer');
        if (spacerElement) {
            spacerHeight = spacerElement.offsetHeight;
        }
    }, 100);
};

// Also force scroll to top immediately when script loads
window.scrollTo(0, 0);
document.readyState === "loading" 
    ? document.addEventListener("DOMContentLoaded", () => window.scrollTo(0, 0))
    : window.scrollTo(0, 0);

// Swipe detection variables
let touchStartX = 0;
let touchEndX = 0;
let mouseStartX = 0;
let mouseEndX = 0;
let isDragging = false;
const swipeThreshold = 50; // Minimum distance to trigger swipe

// Initialize swipe detection
function initSwipeDetection() {
    // Touch events for mobile
    document.addEventListener('touchstart', e => {
        touchStartX = e.changedTouches[0].screenX;
    }, { passive: true });
    
    document.addEventListener('touchend', e => {
        touchEndX = e.changedTouches[0].screenX;
        handleSwipe(touchEndX - touchStartX);
    }, { passive: true });
    
    // Mouse events for desktop
    document.addEventListener('mousedown', e => {
        mouseStartX = e.clientX;
        isDragging = true;
    });
    
    document.addEventListener('mouseup', e => {
        if (isDragging) {
            mouseEndX = e.clientX;
            handleSwipe(mouseEndX - mouseStartX);
            isDragging = false;
        }
    });
    
    // Prevent dragging issues
    document.addEventListener('mouseleave', () => {
        isDragging = false;
    });
}

// Handle swipe gesture
function handleSwipe(deltaX) {
    // Only process significant swipes
    if (Math.abs(deltaX) < swipeThreshold) return;
    
    const modelKeys = Object.keys(bottleModels);
    const currentIndex = modelKeys.indexOf(currentBottle);
    
    if (deltaX > 0) {
        // Swipe right - previous model
        const prevIndex = (currentIndex - 1 + modelKeys.length) % modelKeys.length;
        switchBottleModel(modelKeys[prevIndex]);
        showModelIndicator(modelKeys[prevIndex], 'right');
    } else {
        // Swipe left - next model
        const nextIndex = (currentIndex + 1) % modelKeys.length;
        switchBottleModel(modelKeys[nextIndex]);
        showModelIndicator(modelKeys[nextIndex], 'left');
    }
}

// Show temporary indicator of model change
function showModelIndicator(modelName, direction) {
    // Create or reuse indicator element
    let indicator = document.getElementById('model-indicator');
    if (!indicator) {
        indicator = document.createElement('div');
        indicator.id = 'model-indicator';
        document.body.appendChild(indicator);
    }
    
    // Set position based on swipe direction
    if (direction === 'left') {
        indicator.style.right = '20px';
        indicator.style.left = 'auto';
        indicator.style.transform = 'translateY(-50%) translateX(50px)';
    } else {
        indicator.style.left = '20px';
        indicator.style.right = 'auto';
        indicator.style.transform = 'translateY(-50%) translateX(-50px)';
    }
    
    // Update text and show
    indicator.textContent = modelName;
    
    // Animate in
    setTimeout(() => {
        indicator.style.opacity = '1';
        indicator.style.transform = 'translateY(-50%) translateX(0)';
    }, 10);
    
    // Animate out
    setTimeout(() => {
        indicator.style.opacity = '0';
    }, 1500);
}

// Ensure required DOM exists for the bottle experience
function ensureBottleDOM() {
    // Wrapper (keeps scroll length and sticky section)
    let wrapper = document.getElementById('bottle-wrapper');
    if (!wrapper) {
        wrapper = document.createElement('div');
        wrapper.id = 'bottle-wrapper';
        wrapper.setAttribute('data-scroll-multiplier', String(getSectionScrollMultiplier() || 2.5));
        const hero = document.getElementById('hero');
        if (hero && hero.parentNode) {
            hero.parentNode.insertBefore(wrapper, hero.nextSibling);
        } else {
            const main = document.querySelector('main.page') || document.body;
            main.appendChild(wrapper);
        }
    }

    // Section host
    let section = document.getElementById('bottle-section');
    if (!section) {
        section = document.createElement('section');
        section.id = 'bottle-section';
        section.className = 'section bottle-section';
        section.setAttribute('aria-label', '3D bottle showcase');
        wrapper.appendChild(section);
    }

    // Three container
    let container = document.getElementById('container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'container';
        container.className = 'three-container';
        container.setAttribute('aria-label', '3D water bottle');
        section.appendChild(container);
    }

    // UI layer
    let ui = section.querySelector('.bottle-ui');
    if (!ui) {
        ui = document.createElement('div');
        ui.className = 'bottle-ui';
        section.appendChild(ui);
    }

    // Controls (no hint/progress UI)
    let controls = section.querySelector('.bottle-controls');
    if (!controls) {
        controls = document.createElement('div');
        controls.className = 'bottle-controls';
        controls.setAttribute('role', 'group');
        controls.setAttribute('aria-label', 'Select bottle');
        controls.innerHTML = [
            '<button class="pill" data-bottle="SAGE" aria-pressed="false">Sage</button>',
            '<button class="pill" data-bottle="MIMESIS" aria-pressed="false">Mimesis</button>',
            '<button class="pill" data-bottle="RSOL" aria-pressed="false">Rsol</button>'
        ].join('');
        ui.appendChild(controls);
    }
}

function bindBottleControls() {
    const buttons = document.querySelectorAll('.bottle-controls .pill');
    if (!buttons.length) return;

    const setActive = (model) => {
        buttons.forEach((btn) => {
            const isActive = btn.getAttribute('data-bottle') === model;
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
    };

    // Initial state
    setActive(typeof currentBottle === 'string' ? currentBottle : 'SAGE');

    buttons.forEach((btn) => {
        if (btn.__cnvsBound) return;
        btn.__cnvsBound = true;
        btn.addEventListener('click', () => {
            const model = btn.getAttribute('data-bottle');
            if (typeof switchBottleModel === 'function') switchBottleModel(model);
            setActive(model);
        });
    });

    document.addEventListener('cnvs:bottleChange', (e) => {
        if (e && e.detail && e.detail.model) setActive(e.detail.model);
    });
}

// Page 3: reveal cards on enter, hide in reverse on scroll-up exit
function initPuzzleReveal() {
    if (typeof gsap === 'undefined') return;
    const section = document.getElementById('puzzle');
    if (!section) return;
    const cards = section.querySelectorAll('.puzzle-grid .card');
    if (!cards.length) return;

    gsap.set(cards, { autoAlpha: 0, y: 16, filter: 'blur(8px)' });

    const tl = gsap.timeline({ paused: true });
    tl.to(cards, {
        autoAlpha: 1,
        y: 0,
        filter: 'blur(0px)',
        duration: 0.6,
        ease: 'power2.out',
        stagger: 0.18,
        delay: 0.4
    });

    let shown = false;
    let lastY = window.pageYOffset || document.documentElement.scrollTop || 0;

    function tick() {
        const rect = section.getBoundingClientRect();
        const viewport = window.innerHeight || document.documentElement.clientHeight;
        const visible = Math.max(0, Math.min(rect.bottom, viewport) - Math.max(rect.top, 0));
        const ratio = visible / Math.min(viewport, Math.max(1, rect.height));

        const currentY = window.pageYOffset || document.documentElement.scrollTop || 0;
        const dir = currentY > lastY ? 'down' : (currentY < lastY ? 'up' : 'none');
        lastY = currentY;

        if (!shown && ratio >= 0.35 && dir === 'down') {
            tl.play(0);
            shown = true;
        }
        if (shown && ratio <= 0.12 && dir === 'up') {
            tl.reverse();
            shown = false;
        }

        requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
}



// Initialize everything
function init() {
    ensureBottleDOM();
    initScene();
    initCamera();
    initRenderer();
    loadModels();
    precomputeCameraPath(); // Precompute for performance
    
    window.addEventListener('resize', onWindowResize, false);

    // Enable global virtual scrolling
    initVirtualScroll();
    
    // Initialize swipe detection for model switching (disabled; use buttons instead)
    if (window.CNVS_ENABLE_SWIPE === true) initSwipeDetection();
    
    // Use renderer.setAnimationLoop for better performance
    renderer.setAnimationLoop(animate);

    // Bind controls and page-3 behaviors
    bindBottleControls();
    initPuzzleReveal();
}

// Scene setup
function initScene() {
    scene = new THREE.Scene();
    // Make background transparent
    scene.background = null;
    
    // Lighting setup - enhanced brightness
    scene.add(new THREE.AmbientLight(0xffffff, 0.8)); // Increased ambient light
    
    const keyLight = new THREE.SpotLight(0xffffff, 2.0); // Increased intensity
    keyLight.position.set(4, 6, 3);
    keyLight.angle = Math.PI / 6;
    keyLight.penumbra = 0.2;
    keyLight.castShadow = !isMobile; // Disable shadows on mobile
    keyLight.shadow.bias = -0.0001;
    keyLight.shadow.mapSize.set(2048, 2048);
    scene.add(keyLight);
    
    const fillLight = new THREE.SpotLight(0xffffff, 1.2); // Increased intensity
    fillLight.position.set(-3, 3, 5);
    fillLight.angle = Math.PI / 5;
    fillLight.penumbra = 0.8;
    fillLight.intensity = 1.0; // Increased intensity
    fillLight.castShadow = !isMobile; // Disable shadows on mobile
    scene.add(fillLight);
    
    const rimLight = new THREE.SpotLight(0xffffff, 1.4); // Increased intensity
    rimLight.position.set(0, 5, -5);
    rimLight.angle = Math.PI / 6;
    rimLight.penumbra = 0.3;
    rimLight.intensity = 0.8; // Increased intensity
    rimLight.castShadow = !isMobile; // Disable shadows on mobile
    scene.add(rimLight);
    
    const bottomLight = new THREE.PointLight(0xffffff, 0.6); // Increased intensity
    bottomLight.position.set(0, -2, 2);
    scene.add(bottomLight);

    // Product highlight spotlight
    productSpotlight = new THREE.SpotLight(0xffffff, 0);
    productSpotlight.position.set(0, 8, 0);
    productSpotlight.angle = Math.PI / 8;
    productSpotlight.penumbra = 0.1;
    productSpotlight.decay = 1;
    productSpotlight.distance = 20;
    scene.add(productSpotlight);
    
    // Highlight light for dramatic effect
    highlightLight = new THREE.PointLight(0x0088ff, 0);
    highlightLight.position.set(0, 0, 0);
    highlightLight.decay = 2;
    highlightLight.distance = 8;
    scene.add(highlightLight);

    // Environment map
    scene.environment = new THREE.CubeTextureLoader().load([
        '/static/textures/env/px.jpg',
        '/static/textures/env/nx.jpg',
        '/static/textures/env/py.jpg',
        '/static/textures/env/ny.jpg',
        '/static/textures/env/pz.jpg',
        '/static/textures/env/nz.jpg'
    ]);
    
    // Initialize particle systems
    initParticleSystems();
}

// Initialize particle systems for each bottle
function initParticleSystems() {
    // SAGE: Water bubbles
    particleSystems.SAGE = createWaterBubbles();
    scene.add(particleSystems.SAGE);
    
    // MIMESIS: Desert particles
    particleSystems.MIMESIS = createDesertParticles();
    scene.add(particleSystems.MIMESIS);
    
    // RSOL: Falling blossoms
    particleSystems.RSOL = createFallingBlossoms();
    scene.add(particleSystems.RSOL);
    
    // Initially show only SAGE particles
    updateParticleVisibility();
}

// Create water bubble particles for SAGE
function createWaterBubbles() {
    const particleCount = 100;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);
    const velocities = new Float32Array(particleCount * 3);
    const sizes = new Float32Array(particleCount);
    
    for (let i = 0; i < particleCount; i++) {
        const i3 = i * 3;
        positions[i3] = (Math.random() - 0.5) * 10;
        positions[i3 + 1] = Math.random() * -5;
        positions[i3 + 2] = (Math.random() - 0.5) * 10;
        
        velocities[i3] = (Math.random() - 0.5) * 0.02;
        velocities[i3 + 1] = Math.random() * 0.02 + 0.01;
        velocities[i3 + 2] = (Math.random() - 0.5) * 0.02;
        
        sizes[i] = Math.random() * 0.5 + 0.1;
    }
    
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    
    const bubbleTexture = createBubbleTexture();
    const material = new THREE.PointsMaterial({
        map: bubbleTexture,
        size: 0.15,
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
        alphaTest: 0.1,
        sizeAttenuation: true
    });
    
    const particles = new THREE.Points(geometry, material);
    particles.userData = { type: 'waterBubbles' };
    return particles;
}

// Create desert particles for MIMESIS
function createDesertParticles() {
    const particleCount = 300;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);
    const velocities = new Float32Array(particleCount * 3);
    const sizes = new Float32Array(particleCount);
    
    for (let i = 0; i < particleCount; i++) {
        const i3 = i * 3;
        positions[i3] = (Math.random() - 0.5) * 15;
        positions[i3 + 1] = Math.random() * 8;
        positions[i3 + 2] = (Math.random() - 0.5) * 15;
        
        velocities[i3] = Math.random() * 0.03 + 0.01;
        velocities[i3 + 1] = (Math.random() - 0.5) * 0.01;
        velocities[i3 + 2] = (Math.random() - 0.5) * 0.01;
        
        sizes[i] = Math.random() * 0.3 + 0.05;
    }
    
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    
    const sandTexture = createSandTexture();
    const material = new THREE.PointsMaterial({
        map: sandTexture,
        color: 0xD2B48C,
        size: 0.08,
        transparent: true,
        opacity: 0.7,
        alphaTest: 0.1,
        sizeAttenuation: true
    });
    
    const particles = new THREE.Points(geometry, material);
    particles.userData = { type: 'desertParticles' };
    return particles;
}

// Create falling blossom particles for RSOL
function createFallingBlossoms() {
    const particleCount = 80;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);
    const velocities = new Float32Array(particleCount * 3);
    const sizes = new Float32Array(particleCount);
    const rotations = new Float32Array(particleCount);
    
    for (let i = 0; i < particleCount; i++) {
        const i3 = i * 3;
        positions[i3] = (Math.random() - 0.5) * 12;
        positions[i3 + 1] = Math.random() * 8 + 2;
        positions[i3 + 2] = (Math.random() - 0.5) * 12;
        
        velocities[i3] = (Math.random() - 0.5) * 0.02;
        velocities[i3 + 1] = -Math.random() * 0.02 - 0.005;
        velocities[i3 + 2] = (Math.random() - 0.5) * 0.02;
        
        sizes[i] = Math.random() * 0.4 + 0.2;
        rotations[i] = Math.random() * Math.PI * 2;
    }
    
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('rotation', new THREE.BufferAttribute(rotations, 1));
    
    const blossomTexture = createBlossomTexture();
    const material = new THREE.PointsMaterial({
        map: blossomTexture,
        size: 0.25,
        transparent: true,
        opacity: 0.9,
        alphaTest: 0.1,
        sizeAttenuation: true
    });
    
    const particles = new THREE.Points(geometry, material);
    particles.userData = { type: 'fallingBlossoms' };
    return particles;
}

// Update particle visibility based on current bottle
function updateParticleVisibility() {
    Object.keys(particleSystems).forEach(key => {
        particleSystems[key].visible = (key === currentBottle);
    });
}

// Animate particles
function animateParticles(deltaTime) {
    Object.keys(particleSystems).forEach(key => {
        const system = particleSystems[key];
        if (!system.visible) return;
        
        const positions = system.geometry.attributes.position.array;
        const velocities = system.geometry.attributes.velocity.array;
        const particleCount = positions.length / 3;
        
        for (let i = 0; i < particleCount; i++) {
            const i3 = i * 3;
            
            // Update positions
            positions[i3] += velocities[i3];
            positions[i3 + 1] += velocities[i3 + 1];
            positions[i3 + 2] += velocities[i3 + 2];
            
            // Reset particles based on type
            if (system.userData.type === 'waterBubbles') {
                if (positions[i3 + 1] > 8) {
                    positions[i3] = (Math.random() - 0.5) * 10;
                    positions[i3 + 1] = -5;
                    positions[i3 + 2] = (Math.random() - 0.5) * 10;
                }
            } else if (system.userData.type === 'desertParticles') {
                if (positions[i3] > 8) {
                    positions[i3] = -8;
                    positions[i3 + 1] = Math.random() * 8;
                    positions[i3 + 2] = (Math.random() - 0.5) * 15;
                }
            } else if (system.userData.type === 'fallingBlossoms') {
                if (positions[i3 + 1] < -2) {
                    positions[i3] = (Math.random() - 0.5) * 12;
                    positions[i3 + 1] = 8 + Math.random() * 2;
                    positions[i3 + 2] = (Math.random() - 0.5) * 12;
                }
            }
        }
        
        system.geometry.attributes.position.needsUpdate = true;
    });
}

// Camera setup
function initCamera() {
    camera = new THREE.PerspectiveCamera(
        75, window.innerWidth / window.innerHeight, 0.1, 1000
    );
    
    // Set initial camera position
    camera.position.copy(cameraPath[0].position);
    camera.lookAt(cameraPath[0].lookAt);
    
    currentCameraPosition.copy(cameraPath[0].position);
    currentCameraLookAt.copy(cameraPath[0].lookAt);
}

// Renderer setup
function initRenderer() {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });

    // On mobile we cap at 1.5 for performance, otherwise use full DPR (or 2 as a safety cap)
    const maxDPR = isMobile ? 1.5 : Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(maxDPR);
    
    // Disable shadows on mobile for performance
    renderer.shadowMap.enabled = !isMobile;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.physicallyCorrectLights = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.setClearColor(0x000000, 0); // Transparent background
    
    document.getElementById('container').appendChild(renderer.domElement);
}

// Load all bottle models
function loadModels() {
    const loader = new THREE.GLTFLoader();
    const dracoLoader = new THREE.DRACOLoader();
    dracoLoader.setDecoderPath('https://www.gstatic.com/draco/v1/decoders/');
    loader.setDRACOLoader(dracoLoader);
    
    // Load all bottle models
    Object.keys(bottleModels).forEach(modelKey => {
        const model = bottleModels[modelKey];
        
        loader.load(
            model.path,
            (gltf) => {
                const bottleObject = gltf.scene;
                
                // Process materials and enhance appearance
                bottleObject.traverse((child) => {
                    if (child.isMesh) {
                        child.castShadow = !isMobile;
                        child.receiveShadow = !isMobile;
                        if (child.material) {
                            child.material = child.material.clone();
                            child.material.envMap = scene.environment;
                            child.material.envMapIntensity = 2.0;
                            child.material.transparent = true;
                            child.material.opacity = model.opacity;
                            child.material.needsUpdate = true;
                            if (child.material.metalness !== undefined) child.material.metalness = 0.1;
                            if (child.material.roughness !== undefined) child.material.roughness = 0.01;
                        }
                    }
                });
                
                // Center the model
                const boundingBox = new THREE.Box3().setFromObject(bottleObject);
                const center = boundingBox.getCenter(new THREE.Vector3());
                bottleObject.position.sub(center);
                bottleObject.position.y += 0.5;
                
                bottleObject.matrixAutoUpdate = false;
                bottleObject.updateMatrix();
                
                // Store the model
                model.object = bottleObject;
                scene.add(bottleObject);
                
                // Set initial visibility
                bottleObject.visible = model.visible;
                
                // Play any included animations
                if (gltf.animations && gltf.animations.length) {
                    if (!mixer) mixer = new THREE.AnimationMixer(bottleObject);
                    gltf.animations.forEach(clip => mixer.clipAction(clip).play());
                }
                
                renderer.render(scene, camera);
            },
            (xhr) => console.log(`${modelKey} model: ${(xhr.loaded / xhr.total * 100)}% loaded`),
            (error) => console.error(`An error happened while loading the ${modelKey} model:`, error)
        );
    });
}

// Switch to a specific bottle model with smooth transition
function switchBottleModel(modelKey) {
    if (!bottleModels[modelKey] || modelKey === currentBottle || transitionInProgress) return;
    
    transitionInProgress = true;
    
    // Set target opacities for transition
    Object.keys(bottleModels).forEach(key => {
        const model = bottleModels[key];
        // Target opacity: 1 for selected model, 0 for others
        model.targetOpacity = (key === modelKey) ? 1.0 : 0.0;
        
        // Make sure all models involved in transition are visible
        if (model.object && (key === currentBottle || key === modelKey)) {
            model.object.visible = true;
        }
    });
    
    // Update the current bottle reference
    currentBottle = modelKey;

    // Notify UI about bottle change
    try { document.dispatchEvent(new CustomEvent('cnvs:bottleChange', { detail: { model: modelKey } })); } catch(e) {}
    
    // Update background gradient for the new bottle
    updateBackgroundGradient();
    // Force repaint for mobile background overlay
    const before = document.body && getComputedStyle(document.body, '::before').content; // read to trigger
    document.body && (document.body.style.webkitTransform = 'translateZ(0)');
    setTimeout(() => { if (document.body) document.body.style.webkitTransform = ''; }, 0);
    
    // Update particle system visibility
    updateParticleVisibility();
}

// Optimized opacity updates using cached mesh references
function updateModelOpacities(deltaTime) {
    let stillTransitioning = false;
    const transitionSpeed = 1.0 / transitionDuration;
    
    Object.keys(bottleModels).forEach(key => {
        const model = bottleModels[key];
        if (!model.object) return;
        
        // If opacity needs to change
        if (model.opacity !== model.targetOpacity) {
            stillTransitioning = true;
            
            // Smoothly interpolate opacity
            if (model.opacity < model.targetOpacity) {
                model.opacity = Math.min(model.opacity + transitionSpeed * deltaTime, model.targetOpacity);
            } else {
                model.opacity = Math.max(model.opacity - transitionSpeed * deltaTime, model.targetOpacity);
            }
            
            // Apply opacity to all meshes
            model.object.traverse((child) => {
                if (child.isMesh && child.material) {
                    child.material.opacity = model.opacity;
                }
            });
            
            // Hide model when fully transparent
            if (model.opacity <= 0) {
                model.object.visible = false;
            }
        }
    });
    
    // Update transition status
    transitionInProgress = stillTransitioning;
}

// Handle window resizing
function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    // Recompute bottle section scroll length on resize
    setupSectionScrollLength();
    dlog('onWindowResize', { width: window.innerWidth, height: window.innerHeight });
}

// Find points on the camera path to interpolate between
function findCameraPathPoints(progress) {
    let startIndex = 0;
    let endIndex = 1;
    
    for (let i = 0; i < cameraPath.length - 1; i++) {
        if (progress >= cameraPath[i].progress && progress <= cameraPath[i + 1].progress) {
            startIndex = i;
            endIndex = i + 1;
            break;
        }
    }
    
    const startPoint = cameraPath[startIndex];
    const endPoint = cameraPath[endIndex];
    const segmentProgress = (progress - startPoint.progress) / 
                           (endPoint.progress - startPoint.progress);
    
    return { start: startPoint, end: endPoint, segmentProgress };
}

// Apply easing to make movement more professional
function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// Optimized animation loop
function animate() {
    const deltaTime = clock.getDelta();

    // Drive window scroll from virtual target
    applyVirtualScrollStep();

    if (mixer) mixer.update(deltaTime);
    
    // DOM reads first (one layout read per frame)
    const sectionEl = document.getElementById('bottle-section');
    const wrapperEl = document.getElementById('bottle-wrapper');
    const rect = wrapperEl ? wrapperEl.getBoundingClientRect() : null;
    const viewport = window.innerHeight || document.documentElement.clientHeight;

    // Drive progress using the same rect to avoid extra reflow
    scrollProgress = computeSectionProgressWithRect(rect);

    // Keep section sticky while wrapper is in view to avoid showing spacer as blank
    if (sectionEl && rect) {
        const inView = rect.bottom > 0 && rect.top < viewport;
        if (__stickyState !== inView) {
            __stickyState = inView;
            if (inView) sectionEl.classList.add('sticky'); else sectionEl.classList.remove('sticky');
        }
        const rounded = Math.round(scrollProgress * 100) / 100;
        if (DEBUG && Math.abs(rounded - __lastLoggedProgress) >= 0.02) {
            __lastLoggedProgress = rounded;
            dlog('progress', { progress: rounded, wrapperRect: { top: rect ? Math.round(rect.top) : null, bottom: rect ? Math.round(rect.bottom) : null }, viewport });
        }
    }
    
    smoothScrollProgress += (scrollProgress - smoothScrollProgress) * 0.05;
    
    // Update model opacities for smooth transitions
    updateModelOpacities(deltaTime);
    
    // Animate particles
    animateParticles(deltaTime);
    
    // Update camera and bottles using precomputed values
    updateCameraAndBottles(smoothScrollProgress);
    
    // Sync UI progress indicator (removed visuals, but still updates gradient)
    updateUIProgressIndicator(smoothScrollProgress);
    
    renderer.render(scene, camera);
}

// Optimized camera and bottle updates using precomputed path with smooth interpolation
function updateCameraAndBottles(progress) {
    if (camera && precomputedCameraPath.length > 0) {
        // Calculate exact position in precomputed array
        const exactIndex = progress * (precomputedCameraPath.length - 1);
        const lowerIndex = Math.floor(exactIndex);
        const upperIndex = Math.min(lowerIndex + 1, precomputedCameraPath.length - 1);
        const t = exactIndex - lowerIndex; // Interpolation factor (0-1)
        
        // Get the two adjacent precomputed points
        const lowerData = precomputedCameraPath[lowerIndex];
        const upperData = precomputedCameraPath[upperIndex];
        
        // Smoothly interpolate camera position and lookAt
        camera.position.lerpVectors(lowerData.position, upperData.position, t);
        
        // For lookAt, we need to interpolate and then apply
        const interpolatedLookAt = new THREE.Vector3().lerpVectors(lowerData.lookAt, upperData.lookAt, t);
        camera.lookAt(interpolatedLookAt);
        
        // Interpolate camera rotation
        camera.rotation.z = lowerData.rotationZ + (upperData.rotationZ - lowerData.rotationZ) * t;
        
        // Update all visible bottle rotations with interpolated values
        Object.keys(bottleModels).forEach(key => {
            const model = bottleModels[key];
            if (model.object && model.object.visible) {
                // Interpolate bottle rotations and position
                model.object.rotation.y = lowerData.bottleRotationY + (upperData.bottleRotationY - lowerData.bottleRotationY) * t;
                model.object.rotation.x = lowerData.bottleRotationX + (upperData.bottleRotationX - lowerData.bottleRotationX) * t;
                model.object.position.y = lowerData.bottlePositionY + (upperData.bottlePositionY - lowerData.bottlePositionY) * t;
                
                // Update matrix since matrixAutoUpdate is disabled
                model.object.updateMatrix();
            }
        });
        
        // Update highlight effects
        updateHighlights(progress);
    }
}

// Update highlight effects based on scroll progress
function updateHighlights(progress) {
    // Precompute math expressions for better performance
    const piProgress = progress * Math.PI;
    const pi2Progress = progress * Math.PI * 2;
    const pi3Progress = progress * Math.PI * 3;
    const pi4Progress = progress * Math.PI * 4;
    
    // Spotlight intensity peaks at middle of animation
    const spotlightIntensity = Math.sin(piProgress) * 3.0; // Increased intensity
    productSpotlight.intensity = Math.max(0, spotlightIntensity);
    productSpotlight.position.x = Math.sin(pi2Progress) * 3;
    
    // Blue highlight light follows a path around the bottle
    highlightLight.intensity = 1.0 + Math.sin(pi3Progress) * 1.0; // Increased intensity
    highlightLight.position.set(
        Math.sin(pi4Progress) * 3,
        1 + Math.sin(pi2Progress) * 1.5,
        Math.cos(pi4Progress) * 3
    );
    
    // Change highlight color based on progress
    const hue = progress * 0.2 + 0.6; // Range from blue to purple
    const color = new THREE.Color().setHSL(hue, 1, 0.7); // Increased brightness
    highlightLight.color = color;
}

// Throttled scroll event handler using requestAnimationFrame
function onScroll() {
    if (!isScrolling) {
        requestAnimationFrame(() => {
            // progress now computed in animate() via computeSectionProgress()
            isScrolling = false;
        });
        isScrolling = true;
    }
}

// Compute progress based on bottle section's position within viewport
function computeSectionProgressWithRect(providedRect) {
    const wrapper = document.getElementById('bottle-wrapper');
    const host = wrapper || document.getElementById('bottle-section');
    if (!host) return 0;
    const rect = providedRect || host.getBoundingClientRect();
    const viewport = window.innerHeight || document.documentElement.clientHeight;
    const sectionHeight = rect.height;
    if (sectionHeight <= 0) return 0;
    // Map 0 when section top hits viewport top, to 1 when bottom hits viewport bottom
    const scrollRange = Math.max(1, sectionHeight - viewport);
    const raw = (-rect.top) / scrollRange;
    return Math.max(0, Math.min(1, raw));
}

// Start the app
init(); 

// Create canvas textures for different particle types
function createBubbleTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    
    // Create bubble with gradient and highlight
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(135, 206, 235, 0.8)');
    gradient.addColorStop(0.7, 'rgba(135, 206, 235, 0.4)');
    gradient.addColorStop(1, 'rgba(135, 206, 235, 0.1)');
    
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(32, 32, 30, 0, Math.PI * 2);
    context.fill();
    
    // Add highlight
    context.fillStyle = 'rgba(255, 255, 255, 0.6)';
    context.beginPath();
    context.arc(24, 24, 8, 0, Math.PI * 2);
    context.fill();
    
    return new THREE.CanvasTexture(canvas);
}

function createBlossomTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    
    // Create 5-petal blossom
    context.translate(32, 32);
    context.fillStyle = 'rgba(255, 182, 193, 0.9)';
    
    for (let i = 0; i < 5; i++) {
        context.rotate(Math.PI * 2 / 5);
        context.beginPath();
        context.ellipse(0, -15, 8, 15, 0, 0, Math.PI * 2);
        context.fill();
    }
    
    // Add center
    context.fillStyle = 'rgba(255, 255, 255, 0.8)';
    context.beginPath();
    context.arc(0, 0, 4, 0, Math.PI * 2);
    context.fill();
    
    return new THREE.CanvasTexture(canvas);
}

function createSandTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext('2d');
    
    // Create irregular sand grain
    const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, 'rgba(210, 180, 140, 1)');
    gradient.addColorStop(0.8, 'rgba(210, 180, 140, 0.8)');
    gradient.addColorStop(1, 'rgba(210, 180, 140, 0.3)');
    
    context.fillStyle = gradient;
    context.beginPath();
    // Irregular shape for sand grain
    context.arc(16, 16, 12 + Math.random() * 4, 0, Math.PI * 2);
    context.fill();
    
    return new THREE.CanvasTexture(canvas);
} 
