import { useEffect, useRef } from 'react';
import type { CosmicMode, CosmicState } from '../types/cosmic.ts';
import type { MoodVisualProfile } from '../utils/responseMood.ts';

interface CosmicKnightCanvasProps {
  mode: CosmicMode;
  cosmicState: CosmicState;
  moodProfile?: MoodVisualProfile;
  audioLevelRef: React.MutableRefObject<number>;
  resetViewSignal: number;
}

type Rgb = readonly [number, number, number];

interface EnergyPalette {
  coreCenter: Rgb;
  coreInner: Rgb;
  coreMid: Rgb;
  coreDeep: Rgb;
  wavePrimary: Rgb;
  waveSecondary: Rgb;
  ringPrimary: Rgb;
  ringAccent: Rgb;
  particleBright: Rgb;
  particleDeep: Rgb;
  aura: Rgb;
  backdrop: Rgb;
}

// Mandatory mode color themes:
// Normal Mode = BLUE, Badmash Mode = RED
const BLUE_PALETTE: EnergyPalette = {
  coreCenter: [224, 249, 255],
  coreInner: [56, 189, 248],
  coreMid: [18, 118, 246],
  coreDeep: [8, 36, 108],
  wavePrimary: [103, 232, 249],
  waveSecondary: [59, 130, 246],
  ringPrimary: [125, 211, 252],
  ringAccent: [34, 211, 238],
  particleBright: [190, 238, 255],
  particleDeep: [56, 189, 248],
  aura: [14, 165, 233],
  backdrop: [6, 20, 48],
};

const RED_PALETTE: EnergyPalette = {
  coreCenter: [255, 230, 212],
  coreInner: [255, 68, 44],
  coreMid: [220, 26, 38],
  coreDeep: [96, 8, 18],
  wavePrimary: [255, 118, 52],
  waveSecondary: [239, 32, 56],
  ringPrimary: [255, 86, 82],
  ringAccent: [251, 146, 60],
  particleBright: [255, 152, 132],
  particleDeep: [185, 28, 28],
  aura: [225, 29, 44],
  backdrop: [44, 8, 14],
};

const ERROR_ACCENT: Rgb = [255, 72, 66];
const ERROR_FLASH: Rgb = [255, 178, 72];

interface Particle {
  angle: number;
  baseOrbit: number;
  orbitOffset: number;
  speed: number;
  phase: number;
  size: number;
  brightMix: number;
  layer: 0 | 1; // 0 = inner orbiting spark, 1 = outer floating mote
  driftAmp: number;
  alpha: number;
  pullProgress: number;
}

interface RippleWave {
  active: boolean;
  progress: number;
  speed: number;
  strength: number;
  thickness: number;
}

const TAU = Math.PI * 2;
const WAVE_SEGMENTS = 72;
const MAX_RIPPLES = 6;
const TICK_COUNT = 48;

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rgba(r: number, g: number, b: number, a: number): string {
  return `rgba(${r | 0},${g | 0},${b | 0},${a.toFixed(3)})`;
}

function mixRgb(a: Rgb, b: Rgb, t: number, out: [number, number, number]): void {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
}

function createParticlePool(count: number): Particle[] {
  const pool: Particle[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const seed = (i * 0.61803398875) % 1;
    const seed2 = ((i * 1.32471795724) % 1);
    const seed3 = ((i * 0.75487766625) % 1);
    const isInner = i < Math.floor(count * 0.42);
    pool[i] = {
      angle: seed * TAU,
      baseOrbit: isInner ? 1.08 + seed2 * 0.48 : 1.52 + seed2 * 1.02,
      orbitOffset: 0,
      speed: (isInner ? 0.36 + seed3 * 0.42 : 0.12 + seed3 * 0.22) * (i % 2 === 0 ? 1 : -1),
      phase: seed3 * TAU,
      size: isInner ? 1.6 + seed * 2.1 : 1.2 + seed2 * 2.6,
      brightMix: 0.25 + seed3 * 0.75,
      layer: isInner ? 0 : 1,
      driftAmp: isInner ? 0.08 + seed * 0.1 : 0.14 + seed2 * 0.18,
      alpha: isInner ? 0.55 + seed3 * 0.4 : 0.32 + seed * 0.48,
      pullProgress: seed2,
    };
  }
  return pool;
}

function createRipples(): RippleWave[] {
  const list: RippleWave[] = new Array(MAX_RIPPLES);
  for (let i = 0; i < MAX_RIPPLES; i++) {
    list[i] = {
      active: false,
      progress: 0,
      speed: 0.7,
      strength: 0,
      thickness: 2,
    };
  }
  return list;
}

export function CosmicKnightCanvas({
  mode,
  cosmicState,
  audioLevelRef,
  resetViewSignal,
}: CosmicKnightCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<CosmicMode>(mode);
  const stateRef = useRef<CosmicState>(cosmicState);
  const parallaxTargetRef = useRef({ x: 0, y: 0 });
  const spinBiasRef = useRef(0);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    stateRef.current = cosmicState;
  }, [cosmicState]);

  useEffect(() => {
    if (resetViewSignal > 0) {
      parallaxTargetRef.current.x = 0;
      parallaxTargetRef.current.y = 0;
      spinBiasRef.current = 0;
    }
  }, [resetViewSignal]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    if (!ctx) return;

    const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let prefersReducedMotion = reducedMotionQuery?.matches ?? false;
    const onMotionChange = (ev: MediaQueryListEvent) => {
      prefersReducedMotion = ev.matches;
    };
    reducedMotionQuery?.addEventListener?.('change', onMotionChange);

    let width = Math.max(1, container.clientWidth || window.innerWidth);
    let height = Math.max(1, container.clientHeight || window.innerHeight);
    let dpr = 1;

    const resizeCanvas = () => {
      width = Math.max(1, container.clientWidth || window.innerWidth);
      height = Math.max(1, container.clientHeight || window.innerHeight);
      const rawDpr = window.devicePixelRatio || 1;
      // Cap DPR on smaller/mobile viewports to keep low-end Android devices smooth
      const maxDpr = width < 768 ? 1.5 : 2.0;
      dpr = Math.min(rawDpr, maxDpr);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resizeCanvas();

    const resizeObserver = new ResizeObserver(resizeCanvas);
    resizeObserver.observe(container);

    // Subtle pointer parallax interaction (preserves interactive feel without 3D overhead)
    let isDragging = false;
    let lastPtrX = 0;
    let lastPtrY = 0;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastPtrX = e.clientX;
      lastPtrY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastPtrX;
      const dy = e.clientY - lastPtrY;
      lastPtrX = e.clientX;
      lastPtrY = e.clientY;
      parallaxTargetRef.current.x = Math.max(
        -28,
        Math.min(28, parallaxTargetRef.current.x + dx * 0.25),
      );
      parallaxTargetRef.current.y = Math.max(
        -22,
        Math.min(22, parallaxTargetRef.current.y + dy * 0.22),
      );
      spinBiasRef.current += dx * 0.008;
    };

    const onPointerUp = (e: PointerEvent) => {
      isDragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    // Pre-allocated animation resources (zero per-frame allocations)
    const particleCount = width < 480 ? 50 : 72;
    const particles = createParticlePool(particleCount);
    const ripples = createRipples();
    const waveX = new Float32Array(WAVE_SEGMENTS + 1);
    const waveY = new Float32Array(WAVE_SEGMENTS + 1);

    // Reusable RGB buffers for smooth color switching
    const colCoreCenter: [number, number, number] = [0, 0, 0];
    const colCoreInner: [number, number, number] = [0, 0, 0];
    const colCoreMid: [number, number, number] = [0, 0, 0];
    const colCoreDeep: [number, number, number] = [0, 0, 0];
    const colWavePrimary: [number, number, number] = [0, 0, 0];
    const colWaveSecondary: [number, number, number] = [0, 0, 0];
    const colRingPrimary: [number, number, number] = [0, 0, 0];
    const colRingAccent: [number, number, number] = [0, 0, 0];
    const colPartBright: [number, number, number] = [0, 0, 0];
    const colPartDeep: [number, number, number] = [0, 0, 0];
    const colAura: [number, number, number] = [0, 0, 0];
    const colBackdrop: [number, number, number] = [0, 0, 0];

    // Smoothly damped state weights
    let modeMix = modeRef.current === 'badmash' ? 1 : 0; // 0 = BLUE, 1 = RED
    let listenMix = 0;
    let thinkMix = 0;
    let speakMix = 0;
    let errorMix = 0;
    let smoothAudio = 0;
    let curParallaxX = 0;
    let curParallaxY = 0;

    let simTime = 0;
    let ring1Angle = 0;
    let ring2Angle = 0;
    let ring3Angle = 0;
    let ribbonPhase = 0;
    let rippleCooldown = 0;

    const spawnRipple = (strength: number, speed: number, thickness: number) => {
      for (let i = 0; i < MAX_RIPPLES; i++) {
        const r = ripples[i];
        if (!r.active) {
          r.active = true;
          r.progress = 0;
          r.speed = speed;
          r.strength = strength;
          r.thickness = thickness;
          return;
        }
      }
    };

    const drawSmoothWave = (
      cx: number,
      cy: number,
      baseRadius: number,
      amp: number,
      phase: number,
      freqA: number,
      freqB: number,
      phaseB: number,
      audioBoost: number,
      strokeStyle: string,
      lineWidth: number,
    ) => {
      for (let i = 0; i <= WAVE_SEGMENTS; i++) {
        const theta = (i / WAVE_SEGMENTS) * TAU;
        const n1 = Math.sin(theta * freqA + phase);
        const n2 = Math.cos(theta * freqB - phaseB) * 0.58;
        const n3 = Math.sin(theta * (freqA + 2) + phase * 1.35) * 0.32;
        const disp = (n1 + n2 + n3) * (amp + audioBoost);
        const rad = baseRadius + disp;
        waveX[i] = cx + Math.cos(theta) * rad;
        waveY[i] = cy + Math.sin(theta) * rad;
      }

      ctx.beginPath();
      const firstMidX = (waveX[WAVE_SEGMENTS - 1] + waveX[0]) * 0.5;
      const firstMidY = (waveY[WAVE_SEGMENTS - 1] + waveY[0]) * 0.5;
      ctx.moveTo(firstMidX, firstMidY);
      for (let i = 0; i < WAVE_SEGMENTS; i++) {
        const nx = (waveX[i] + waveX[i + 1]) * 0.5;
        const ny = (waveY[i] + waveY[i + 1]) * 0.5;
        ctx.quadraticCurveTo(waveX[i], waveY[i], nx, ny);
      }
      ctx.closePath();
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    };

    const drawOrbitArcs = (
      cx: number,
      cy: number,
      radius: number,
      rotation: number,
      segments: ReadonlyArray<{ start: number; sweep: number; width: number; alpha: number }>,
      color: [number, number, number],
      headColor: [number, number, number],
      glowScale: number,
    ) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rotation);
      ctx.lineCap = 'round';

      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const s = seg.start;
        const e = s + seg.sweep;

        // Soft outer glow pass
        ctx.beginPath();
        ctx.arc(0, 0, radius, s, e);
        ctx.strokeStyle = rgba(color[0], color[1], color[2], Math.min(0.42, seg.alpha * 0.34 * glowScale));
        ctx.lineWidth = seg.width * 3.1;
        ctx.stroke();

        // Crisp core arc pass
        ctx.beginPath();
        ctx.arc(0, 0, radius, s, e);
        ctx.strokeStyle = rgba(headColor[0], headColor[1], headColor[2], Math.min(0.95, seg.alpha * glowScale));
        ctx.lineWidth = seg.width;
        ctx.stroke();

        // Bright comet node at leading end
        const ex = Math.cos(e) * radius;
        const ey = Math.sin(e) * radius;
        const nodeR = seg.width * 1.9 + 1.5;
        const nodeGrad = ctx.createRadialGradient(ex, ey, 0, ex, ey, nodeR * 2.2);
        nodeGrad.addColorStop(0, rgba(255, 255, 255, Math.min(0.95, seg.alpha * glowScale)));
        nodeGrad.addColorStop(0.45, rgba(headColor[0], headColor[1], headColor[2], Math.min(0.7, seg.alpha * 0.7 * glowScale)));
        nodeGrad.addColorStop(1, rgba(color[0], color[1], color[2], 0));
        ctx.fillStyle = nodeGrad;
        ctx.beginPath();
        ctx.arc(ex, ey, nodeR * 2.2, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawTiltedRing = (
      cx: number,
      cy: number,
      rx: number,
      ry: number,
      tilt: number,
      startAngle: number,
      endAngle: number,
      color: [number, number, number],
      headColor: [number, number, number],
      widthPx: number,
      alpha: number,
    ) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tilt);
      ctx.lineCap = 'round';

      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, startAngle, endAngle);
      ctx.strokeStyle = rgba(color[0], color[1], color[2], alpha * 0.34);
      ctx.lineWidth = widthPx * 3.0;
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, startAngle, endAngle);
      ctx.strokeStyle = rgba(headColor[0], headColor[1], headColor[2], alpha);
      ctx.lineWidth = widthPx;
      ctx.stroke();
      ctx.restore();
    };

    const OUTER_ARCS = [
      { start: 0.15, sweep: 1.45, width: 2.1, alpha: 0.85 },
      { start: 2.35, sweep: 0.92, width: 1.7, alpha: 0.65 },
      { start: 3.85, sweep: 1.38, width: 2.0, alpha: 0.82 },
    ] as const;

    const INNER_ARCS = [
      { start: 0.6, sweep: 1.1, width: 1.8, alpha: 0.78 },
      { start: 2.8, sweep: 1.35, width: 1.6, alpha: 0.68 },
      { start: 5.05, sweep: 0.72, width: 1.9, alpha: 0.72 },
    ] as const;

    let disposed = false;
    let frameId = 0;
    let prevTime = performance.now();
    let isHidden = document.hidden;

    const renderFrame = (now: number) => {
      if (disposed || isHidden) return;

      const rawDt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const motionScale = prefersReducedMotion ? 0.35 : 1.0;
      const dt = rawDt * motionScale;
      simTime += dt;

      const state = stateRef.current;
      const isBadmash = modeRef.current === 'badmash';
      const isListening = state === 'LISTENING';
      const isThinking = state === 'CONNECTING' || state === 'RECONNECTING';
      const isSpeaking = state === 'SPEAKING';
      const isError = state === 'ERROR';

      // Smoothly transition mode color theme (Normal = BLUE, Badmash = RED)
      modeMix = damp(modeMix, isBadmash ? 1 : 0, 5.2, rawDt);
      listenMix = damp(listenMix, isListening ? 1 : 0, 6.0, rawDt);
      thinkMix = damp(thinkMix, isThinking ? 1 : 0, 6.5, rawDt);
      speakMix = damp(speakMix, isSpeaking ? 1 : 0, 7.0, rawDt);
      errorMix = damp(errorMix, isError ? 1 : 0, 8.0, rawDt);

      const rawAudio = Math.max(0, Math.min(1, audioLevelRef.current || 0));
      const audioLambda = rawAudio > smoothAudio ? 18.0 : 7.5;
      smoothAudio = damp(smoothAudio, rawAudio, audioLambda, rawDt);

      // Gentle drag parallax damping
      curParallaxX = damp(curParallaxX, parallaxTargetRef.current.x, 7.5, rawDt);
      curParallaxY = damp(curParallaxY, parallaxTargetRef.current.y, 7.5, rawDt);
      if (!isDragging) {
        parallaxTargetRef.current.x = damp(parallaxTargetRef.current.x, 0, 1.8, rawDt);
        parallaxTargetRef.current.y = damp(parallaxTargetRef.current.y, 0, 1.8, rawDt);
      }
      spinBiasRef.current = damp(spinBiasRef.current, 0, 2.5, rawDt);

      // Interpolate palette strictly between BLUE (Normal) and RED (Badmash)
      mixRgb(BLUE_PALETTE.coreCenter, RED_PALETTE.coreCenter, modeMix, colCoreCenter);
      mixRgb(BLUE_PALETTE.coreInner, RED_PALETTE.coreInner, modeMix, colCoreInner);
      mixRgb(BLUE_PALETTE.coreMid, RED_PALETTE.coreMid, modeMix, colCoreMid);
      mixRgb(BLUE_PALETTE.coreDeep, RED_PALETTE.coreDeep, modeMix, colCoreDeep);
      mixRgb(BLUE_PALETTE.wavePrimary, RED_PALETTE.wavePrimary, modeMix, colWavePrimary);
      mixRgb(BLUE_PALETTE.waveSecondary, RED_PALETTE.waveSecondary, modeMix, colWaveSecondary);
      mixRgb(BLUE_PALETTE.ringPrimary, RED_PALETTE.ringPrimary, modeMix, colRingPrimary);
      mixRgb(BLUE_PALETTE.ringAccent, RED_PALETTE.ringAccent, modeMix, colRingAccent);
      mixRgb(BLUE_PALETTE.particleBright, RED_PALETTE.particleBright, modeMix, colPartBright);
      mixRgb(BLUE_PALETTE.particleDeep, RED_PALETTE.particleDeep, modeMix, colPartDeep);
      mixRgb(BLUE_PALETTE.aura, RED_PALETTE.aura, modeMix, colAura);
      mixRgb(BLUE_PALETTE.backdrop, RED_PALETTE.backdrop, modeMix, colBackdrop);

      // Controlled flicker factor for ERROR state (alive & unmistakable, never harsh/broken)
      let errorFlicker = 1;
      if (errorMix > 0.01) {
        const wave = Math.sin(simTime * 19.0) * 0.5 + Math.sin(simTime * 31.7) * 0.35 + Math.cos(simTime * 11.3) * 0.25;
        const dip = wave < -0.55 ? 0.58 : wave > 0.65 ? 1.18 : 0.94;
        errorFlicker = lerpNum(1, dip, errorMix);
        mixRgb(colRingAccent, ERROR_FLASH, errorMix * (0.45 + Math.abs(Math.sin(simTime * 7.5)) * 0.35), colRingAccent);
        mixRgb(colWavePrimary, ERROR_ACCENT, errorMix * 0.65, colWavePrimary);
      }

      // Compute layout center so orb sits beautifully between header bar and bottom control dock
      const cx = width * 0.5 + curParallaxX * 0.65;
      const isPortrait = height > width;
      const cy = height * (isPortrait ? 0.445 : 0.455) + curParallaxY * 0.55;
      const minDim = Math.min(width, height);
      const baseR = Math.max(54, Math.min(isPortrait ? 132 : 148, minDim * (isPortrait ? 0.21 : 0.195)));

      // Badmash mode gets slightly bolder, more aggressive pulse cadence
      const breathSpeed = lerpNum(1.55, 2.35, modeMix);
      const breathAmp = lerpNum(0.032, 0.052, modeMix);
      const idleBreath = Math.sin(simTime * breathSpeed) * breathAmp;
      const thinkPulse = Math.sin(simTime * 5.2) * 0.055 * thinkMix;
      const listenPulse = Math.sin(simTime * 3.4) * 0.025 * listenMix;
      const audioScale = smoothAudio * (0.14 * speakMix + 0.1 * listenMix + 0.05);
      const speakWave = Math.sin(simTime * 6.8) * (0.022 + smoothAudio * 0.035) * speakMix;
      const orbFloatY = Math.sin(simTime * (1.2 + modeMix * 0.35 + speakMix * 0.8)) * (4 + smoothAudio * 6 + speakMix * 3);

      const coreY = cy + orbFloatY;
      const coreR = baseR * (1 + idleBreath + thinkPulse + listenPulse + speakWave + audioScale);

      // Speed multipliers per assistant state
      const stateSpeed =
        1.0 +
        modeMix * 0.28 +
        listenMix * 0.42 +
        thinkMix * 1.45 +
        speakMix * (0.75 + smoothAudio * 1.35) +
        errorMix * 0.35;

      ring1Angle += dt * (0.34 * stateSpeed) + spinBiasRef.current * rawDt * 2.2;
      ring2Angle -= dt * (0.48 * stateSpeed) - spinBiasRef.current * rawDt * 1.5;
      ring3Angle += dt * (0.24 * stateSpeed);
      ribbonPhase += dt * (0.95 * stateSpeed);

      // Spawn expanding energy ripple rings on audio peaks or thinking cadence
      rippleCooldown -= rawDt;
      if (rippleCooldown <= 0 && !prefersReducedMotion) {
        if (speakMix > 0.35 && smoothAudio > 0.12) {
          spawnRipple(0.45 + smoothAudio * 0.55, 0.72 + smoothAudio * 0.48, 1.8 + smoothAudio * 1.8);
          rippleCooldown = Math.max(0.24, 0.52 - smoothAudio * 0.28);
        } else if (listenMix > 0.4 && smoothAudio > 0.16) {
          spawnRipple(0.32 + smoothAudio * 0.42, 0.58 + smoothAudio * 0.3, 1.5 + smoothAudio * 1.0);
          rippleCooldown = 0.58;
        } else if (thinkMix > 0.5) {
          spawnRipple(0.36, 0.65, 1.5);
          rippleCooldown = 0.85;
        } else if (idleBreath > breathAmp * 0.88) {
          spawnRipple(0.18 + modeMix * 0.08, 0.32 + modeMix * 0.1, 1.2);
          rippleCooldown = 2.6;
        }
      }

      // Reset transform & clear canvas
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // 1. Atmospheric Ambient Mode Backdrop Glow (guarantees crisp Blue vs Red theme)
      const bgRadius = Math.max(width, height) * 0.72;
      const bgGrad = ctx.createRadialGradient(cx, coreY, baseR * 0.25, cx, coreY, bgRadius);
      bgGrad.addColorStop(0, rgba(colAura[0], colAura[1], colAura[2], (0.24 + smoothAudio * 0.14 + modeMix * 0.05) * errorFlicker));
      bgGrad.addColorStop(0.36, rgba(colBackdrop[0], colBackdrop[1], colBackdrop[2], 0.52));
      bgGrad.addColorStop(0.75, rgba(colBackdrop[0], colBackdrop[1], colBackdrop[2], 0.18));
      bgGrad.addColorStop(1, 'rgba(6,9,19,0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Switch to additive blending for luminous futuristic energy layers
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // 2. Wide Soft Outer Light Aura
      const auraR = coreR * (2.65 + smoothAudio * 0.55 + thinkMix * 0.18 + modeMix * 0.15);
      const auraGrad = ctx.createRadialGradient(cx, coreY, coreR * 0.35, cx, coreY, auraR);
      const auraStrength = (0.34 + smoothAudio * 0.24 + listenMix * 0.08 + speakMix * 0.1 + modeMix * 0.06) * errorFlicker;
      auraGrad.addColorStop(0, rgba(colCoreInner[0], colCoreInner[1], colCoreInner[2], auraStrength * 0.72));
      auraGrad.addColorStop(0.34, rgba(colAura[0], colAura[1], colAura[2], auraStrength * 0.44));
      auraGrad.addColorStop(0.68, rgba(colCoreDeep[0], colCoreDeep[1], colCoreDeep[2], auraStrength * 0.18));
      auraGrad.addColorStop(1, rgba(colCoreDeep[0], colCoreDeep[1], colCoreDeep[2], 0));
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(cx, coreY, auraR, 0, TAU);
      ctx.fill();

      // 3. Expanding Energy Ripple Pulses
      for (let i = 0; i < MAX_RIPPLES; i++) {
        const rip = ripples[i];
        if (!rip.active) continue;
        rip.progress += dt * rip.speed;
        if (rip.progress >= 1) {
          rip.active = false;
          continue;
        }
        const eased = 1 - (1 - rip.progress) * (1 - rip.progress);
        const rad = coreR * (1.02 + eased * 1.48);
        const alpha = (1 - rip.progress) * (1 - rip.progress) * rip.strength * 0.46 * errorFlicker;
        ctx.beginPath();
        ctx.arc(cx, coreY, rad, 0, TAU);
        ctx.strokeStyle = rgba(colWavePrimary[0], colWavePrimary[1], colWavePrimary[2], alpha);
        ctx.lineWidth = rip.thickness * (1 - rip.progress * 0.45);
        ctx.stroke();
      }

      // 4. Back half of tilted elliptical energy ring (gives depth while pure 2D)
      const tiltA = -0.36 + Math.sin(simTime * 0.55) * 0.08 + curParallaxY * 0.004;
      const tiltRx = coreR * (1.58 + smoothAudio * 0.12 + listenMix * 0.06);
      const tiltRy = coreR * (0.44 + Math.cos(simTime * 0.65) * 0.05);
      drawTiltedRing(
        cx,
        coreY,
        tiltRx,
        tiltRy,
        tiltA,
        Math.PI,
        TAU,
        colRingPrimary,
        colRingAccent,
        1.8,
        (0.45 + smoothAudio * 0.25) * errorFlicker,
      );

      // 5. Outer Rotating Telemetry Tick Ring
      const tickRingR = baseR * (1.84 + smoothAudio * 0.08 + listenMix * 0.04);
      ctx.save();
      ctx.translate(cx, coreY);
      ctx.rotate(-ring3Angle * 0.45);
      ctx.lineCap = 'round';
      for (let i = 0; i < TICK_COUNT; i++) {
        const ang = (i / TICK_COUNT) * TAU;
        const isMajor = i % 6 === 0;
        const audioKick = (listenMix + speakMix) * smoothAudio * (Math.sin(ang * 4 + simTime * 8) * 0.5 + 0.5) * 8;
        const inner = tickRingR - (isMajor ? 6 : 2.5);
        const outer = tickRingR + (isMajor ? 4 : 2) + audioKick;
        const pulse = 0.2 + 0.2 * Math.sin(simTime * 2.5 + i * 0.5);
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
        ctx.lineTo(Math.cos(ang) * outer, Math.sin(ang) * outer);
        ctx.strokeStyle = rgba(
          colRingPrimary[0],
          colRingPrimary[1],
          colRingPrimary[2],
          (isMajor ? 0.52 : pulse * 0.65) * errorFlicker,
        );
        ctx.lineWidth = isMajor ? 1.8 : 1.05;
        ctx.stroke();
      }
      ctx.restore();

      // 6. Glowing Circular Outer Rings with Comet Energy Nodes
      const outerRingGlow = (0.78 + smoothAudio * 0.42 + thinkMix * 0.24 + listenMix * 0.14) * errorFlicker;
      drawOrbitArcs(
        cx,
        coreY,
        baseR * (1.66 + smoothAudio * 0.1 + listenMix * 0.05),
        ring1Angle,
        OUTER_ARCS,
        colAura,
        colRingPrimary,
        outerRingGlow,
      );
      drawOrbitArcs(
        cx,
        coreY,
        baseR * (1.38 + smoothAudio * 0.08 + thinkMix * -0.05),
        ring2Angle,
        INNER_ARCS,
        colWaveSecondary,
        colRingAccent,
        outerRingGlow * 0.95,
      );

      // Faint full continuous orbital halo rings
      ctx.beginPath();
      ctx.arc(cx, coreY, baseR * (1.52 + smoothAudio * 0.06), 0, TAU);
      ctx.strokeStyle = rgba(colRingPrimary[0], colRingPrimary[1], colRingPrimary[2], (0.14 + smoothAudio * 0.12) * errorFlicker);
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // 7. Dynamic Harmonic Energy Waves Surrounding Core
      const waveBaseAmp = baseR * (0.042 + listenMix * 0.045 + speakMix * 0.068 + thinkMix * 0.032 + modeMix * 0.018);
      const waveAudioAmp = baseR * smoothAudio * (0.16 * speakMix + 0.14 * listenMix + 0.06);
      const waveGlowAlpha = (0.42 + smoothAudio * 0.35 + listenMix * 0.2 + speakMix * 0.24) * errorFlicker;

      drawSmoothWave(
        cx,
        coreY,
        coreR * 1.17,
        waveBaseAmp * 1.1,
        simTime * (1.9 + speakMix * 1.8),
        5,
        3,
        simTime * 1.4,
        waveAudioAmp * 1.05,
        rgba(colWavePrimary[0], colWavePrimary[1], colWavePrimary[2], Math.min(0.85, waveGlowAlpha)),
        2.1 + smoothAudio * 1.6,
      );
      drawSmoothWave(
        cx,
        coreY,
        coreR * 1.24,
        waveBaseAmp * 0.9,
        -simTime * (1.5 + listenMix * 1.4 + speakMix * 1.6),
        4,
        6,
        simTime * 2.1,
        waveAudioAmp * 0.85,
        rgba(colWaveSecondary[0], colWaveSecondary[1], colWaveSecondary[2], Math.min(0.75, waveGlowAlpha * 0.78)),
        1.7 + smoothAudio * 1.1,
      );
      drawSmoothWave(
        cx,
        coreY,
        coreR * 1.11,
        waveBaseAmp * 0.65,
        simTime * (2.6 + thinkMix * 2.2),
        6,
        5,
        -simTime * 1.8,
        waveAudioAmp * 0.65,
        rgba(colCoreCenter[0], colCoreCenter[1], colCoreCenter[2], Math.min(0.65, waveGlowAlpha * 0.56)),
        1.3 + smoothAudio * 0.8,
      );

      // 8. Core Energy Sphere (Clipped Swirled Plasma + Deep Gradient + Incandescent Heart)
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.beginPath();
      ctx.arc(cx, coreY, coreR, 0, TAU);
      ctx.clip();

      // Base volumetric sphere gradient
      const coreGrad = ctx.createRadialGradient(
        cx - coreR * 0.22,
        coreY - coreR * 0.24,
        coreR * 0.08,
        cx,
        coreY,
        coreR * 1.06,
      );
      coreGrad.addColorStop(0, rgba(colCoreCenter[0], colCoreCenter[1], colCoreCenter[2], 0.96 * errorFlicker));
      coreGrad.addColorStop(0.28, rgba(colCoreInner[0], colCoreInner[1], colCoreInner[2], 0.92 * errorFlicker));
      coreGrad.addColorStop(0.64, rgba(colCoreMid[0], colCoreMid[1], colCoreMid[2], 0.92));
      coreGrad.addColorStop(1, rgba(colCoreDeep[0], colCoreDeep[1], colCoreDeep[2], 0.96));
      ctx.fillStyle = coreGrad;
      ctx.fillRect(cx - coreR - 2, coreY - coreR - 2, coreR * 2 + 4, coreR * 2 + 4);

      // Swirling plasma energy ribbons inside the ball
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        const ang = ribbonPhase * (0.72 + i * 0.18) * (i % 2 === 0 ? 1 : -1) + i * 1.57;
        const offsetX = Math.cos(ang) * coreR * 0.28;
        const offsetY = Math.sin(ang * 1.2) * coreR * 0.22;
        const blobR = coreR * (0.58 + Math.sin(simTime * 2.2 + i) * 0.08 + smoothAudio * 0.12);
        const ribGrad = ctx.createRadialGradient(
          cx + offsetX,
          coreY + offsetY,
          0,
          cx + offsetX,
          coreY + offsetY,
          blobR,
        );
        ribGrad.addColorStop(0, rgba(colWavePrimary[0], colWavePrimary[1], colWavePrimary[2], (0.34 + smoothAudio * 0.22) * errorFlicker));
        ribGrad.addColorStop(0.55, rgba(colCoreInner[0], colCoreInner[1], colCoreInner[2], 0.14));
        ribGrad.addColorStop(1, rgba(colCoreDeep[0], colCoreDeep[1], colCoreDeep[2], 0));
        ctx.fillStyle = ribGrad;
        ctx.beginPath();
        ctx.arc(cx + offsetX, coreY + offsetY, blobR, 0, TAU);
        ctx.fill();
      }

      // Dynamic internal energy arcs inside sphere
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const rot = ribbonPhase * (0.9 + i * 0.25) + i * 2.1;
        const wavePull = Math.sin(simTime * 2.6 + i * 1.9) * coreR * (0.28 + smoothAudio * 0.18);
        const sx = cx + Math.cos(rot) * coreR * 0.85;
        const sy = coreY + Math.sin(rot) * coreR * 0.85;
        const ex = cx + Math.cos(rot + Math.PI * 0.92) * coreR * 0.82;
        const ey = coreY + Math.sin(rot + Math.PI * 0.92) * coreR * 0.82;
        const ctrlX = cx + Math.cos(rot + Math.PI * 0.45) * wavePull;
        const ctrlY = coreY + Math.sin(rot + Math.PI * 0.45) * wavePull;

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(ctrlX, ctrlY, ex, ey);
        ctx.strokeStyle = rgba(colCoreCenter[0], colCoreCenter[1], colCoreCenter[2], (0.18 + smoothAudio * 0.26 + modeMix * 0.08) * errorFlicker);
        ctx.lineWidth = 4.2 + smoothAudio * 2.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(ctrlX, ctrlY, ex, ey);
        ctx.strokeStyle = rgba(255, 255, 255, (0.38 + smoothAudio * 0.34) * errorFlicker);
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Bright incandescent inner energy nucleus
      const nucR = coreR * (0.42 + smoothAudio * 0.14 + thinkMix * 0.08 + Math.sin(simTime * (3.2 + modeMix * 1.4)) * 0.03);
      const nucGrad = ctx.createRadialGradient(cx, coreY, 0, cx, coreY, nucR);
      nucGrad.addColorStop(0, rgba(255, 255, 255, (0.88 + smoothAudio * 0.12) * errorFlicker));
      nucGrad.addColorStop(0.35, rgba(colCoreCenter[0], colCoreCenter[1], colCoreCenter[2], 0.56 * errorFlicker));
      nucGrad.addColorStop(1, rgba(colCoreInner[0], colCoreInner[1], colCoreInner[2], 0));
      ctx.fillStyle = nucGrad;
      ctx.beginPath();
      ctx.arc(cx, coreY, nucR, 0, TAU);
      ctx.fill();

      // Subtle glossy specular crescent on upper-left of energy ball
      const specGrad = ctx.createRadialGradient(
        cx - coreR * 0.34,
        coreY - coreR * 0.38,
        coreR * 0.02,
        cx - coreR * 0.3,
        coreY - coreR * 0.32,
        coreR * 0.52,
      );
      specGrad.addColorStop(0, 'rgba(255,255,255,0.42)');
      specGrad.addColorStop(0.45, 'rgba(255,255,255,0.10)');
      specGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = specGrad;
      ctx.beginPath();
      ctx.arc(cx - coreR * 0.28, coreY - coreR * 0.32, coreR * 0.54, 0, TAU);
      ctx.fill();

      ctx.restore();

      // 9. Crisp Fresnel Glowing Rim Around Core Sphere
      ctx.beginPath();
      ctx.arc(cx, coreY, coreR, 0, TAU);
      ctx.strokeStyle = rgba(colCoreInner[0], colCoreInner[1], colCoreInner[2], (0.48 + smoothAudio * 0.28) * errorFlicker);
      ctx.lineWidth = 6.5 + smoothAudio * 3.0;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, coreY, coreR, 0, TAU);
      ctx.strokeStyle = rgba(colCoreCenter[0], colCoreCenter[1], colCoreCenter[2], (0.85 + smoothAudio * 0.15) * errorFlicker);
      ctx.lineWidth = 1.9 + smoothAudio * 0.9;
      ctx.stroke();

      // 10. Front half of tilted elliptical energy ring
      drawTiltedRing(
        cx,
        coreY,
        tiltRx,
        tiltRy,
        tiltA,
        0,
        Math.PI,
        colRingPrimary,
        colCoreCenter,
        2.1,
        (0.76 + smoothAudio * 0.24) * errorFlicker,
      );

      // 11. Floating & Reacting 2D Energy Particles
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const stateSpeedMult =
          1.0 +
          modeMix * 0.24 +
          listenMix * 0.55 +
          thinkMix * 2.1 +
          speakMix * (0.95 + smoothAudio * 1.45);
        p.angle += p.speed * dt * stateSpeedMult;

        let orbitScale = p.baseOrbit;

        // THINKING (CONNECTING / RECONNECTING): particles gather inward toward the core
        if (thinkMix > 0.02) {
          p.pullProgress = (p.pullProgress + dt * (0.48 + p.layer * 0.12)) % 1;
          const gatheredOrbit = lerpNum(p.baseOrbit * 1.25, 0.88, p.pullProgress);
          orbitScale = lerpNum(orbitScale, gatheredOrbit, thinkMix);
        }

        // LISTENING & SPEAKING: particles pulse radially with voice/mic amplitude
        const radialWave = Math.sin(simTime * (2.2 + listenMix * 2.4 + speakMix * 3.4) + p.phase) * p.driftAmp;
        const audioPush = smoothAudio * (0.38 * speakMix + 0.34 * listenMix) * (p.layer === 0 ? 1.15 : 0.72);
        const targetOffset = radialWave + audioPush;
        p.orbitOffset = damp(p.orbitOffset, targetOffset, 8.5, rawDt);

        const rDist = baseR * (orbitScale + p.orbitOffset);
        const jitter = errorMix > 0.05 ? Math.sin(simTime * 42 + i * 3.1) * 4.5 * errorMix : 0;
        const px = cx + Math.cos(p.angle) * rDist + jitter;
        const py = coreY + Math.sin(p.angle) * rDist * (p.layer === 0 ? 0.94 : 0.98) + jitter * 0.6;

        // Smooth particle color mixing (Cyan/Light-Blue for Normal, Crimson/Dark-Red for Badmash)
        const pr = lerpNum(colPartDeep[0], colPartBright[0], p.brightMix);
        const pg = lerpNum(colPartDeep[1], colPartBright[1], p.brightMix);
        const pb = lerpNum(colPartDeep[2], colPartBright[2], p.brightMix);

        const twinkle = 0.72 + 0.28 * Math.sin(simTime * (2.6 + p.phase) + i);
        const pAlpha = Math.min(1, p.alpha * twinkle * (0.85 + smoothAudio * 0.45) * errorFlicker);
        const pSize = p.size * (1 + smoothAudio * (0.45 * speakMix + 0.35 * listenMix) + modeMix * 0.08);

        // Soft glow halo around particle (much faster than canvas shadowBlur)
        const haloR = pSize * (p.layer === 0 ? 3.2 : 2.6);
        const pGrad = ctx.createRadialGradient(px, py, 0, px, py, haloR);
        pGrad.addColorStop(0, rgba(255, 255, 255, pAlpha * 0.85));
        pGrad.addColorStop(0.32, rgba(pr, pg, pb, pAlpha * 0.68));
        pGrad.addColorStop(1, rgba(pr, pg, pb, 0));
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(px, py, haloR, 0, TAU);
        ctx.fill();
      }

      ctx.restore();

      frameId = requestAnimationFrame(renderFrame);
    };

    const onVisibilityChange = () => {
      isHidden = document.hidden;
      if (isHidden) {
        cancelAnimationFrame(frameId);
      } else if (!disposed) {
        prevTime = performance.now();
        frameId = requestAnimationFrame(renderFrame);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    frameId = requestAnimationFrame(renderFrame);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reducedMotionQuery?.removeEventListener?.('change', onMotionChange);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
    };
  }, [audioLevelRef]);

  return (
    <div
      ref={containerRef}
      data-testid="cosmic-knight-canvas"
      className="absolute inset-0 h-full w-full overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        data-testid="cosmic-ball-2d-canvas"
        aria-label={mode === 'badmash' ? 'Badmash Mode Red Cosmic Ball' : 'Normal Mode Blue Cosmic Ball'}
        className="block h-full w-full touch-none"
      />
    </div>
  );
}
