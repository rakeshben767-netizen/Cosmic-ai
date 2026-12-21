import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { CosmicMode, CosmicState } from '../types/cosmic.ts';
import type { MoodVisualProfile } from '../utils/responseMood.ts';

interface CosmicKnightCanvasProps {
  mode: CosmicMode;
  cosmicState: CosmicState;
  moodProfile?: MoodVisualProfile;
  audioLevelRef: React.MutableRefObject<number>;
  resetViewSignal: number;
  isToolActive?: boolean;
}

const TAU = Math.PI * 2;

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createSoftGlowTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    grad.addColorStop(0.18, 'rgba(255,255,255,0.68)');
    grad.addColorStop(0.42, 'rgba(255,255,255,0.22)');
    grad.addColorStop(0.72, 'rgba(255,255,255,0.05)');
    grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const NOISE_GLSL = /* glsl */ `
  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }

  float trigNoise(vec3 p, float t) {
    float n = 0.0;
    n += sin(p.x * 2.1 + t * 0.85) * cos(p.y * 1.9 - t * 0.62) * sin(p.z * 2.3 + t * 0.71);
    n += 0.52 * sin(p.y * 3.7 + p.z * 2.9 - t * 1.15);
    n += 0.34 * cos(p.x * 4.5 - p.z * 3.8 + t * 1.42);
    n += 0.21 * sin(p.x * 6.4 + p.y * 5.9 + p.z * 5.1 - t * 1.95);
    return n * 0.55;
  }

  vec3 deformMembrane(vec3 dir, float t, float amp, float freq, float lobeBoost, float glitch) {
    vec3 p = dir * freq;
    float d1 = trigNoise(p, t);
    float d2 = trigNoise(p * 1.75 + vec3(2.1, -1.7, 3.4), t * 1.35 + 1.9);
    float lobe = sin(dir.x * 4.0 + t * 1.8) * sin(dir.y * 4.0 - t * 1.5) * cos(dir.z * 3.5 + t * 1.3);
    float r = 1.0 + amp * (d1 * 0.68 + d2 * 0.32) + lobeBoost * lobe;
    vec3 outPos = dir * r;
    if (glitch > 0.001) {
      float band = step(0.68, sin(dir.y * 18.0 + t * 24.0));
      outPos.x += glitch * band * sin(t * 53.0 + dir.y * 30.0) * 0.22;
      outPos.z += glitch * cos(t * 37.0 + dir.x * 16.0) * 0.1;
    }
    return outPos;
  }
`;

// Palette uniforms helper: colorMix 0 = Normal BLUE, 1 = Badmash RED
const PALETTE_GLSL = /* glsl */ `
  vec3 paletteDeep(float redMix) {
    return mix(vec3(0.02, 0.19, 0.68), vec3(0.58, 0.025, 0.045), redMix);
  }
  vec3 paletteMid(float redMix) {
    return mix(vec3(0.07, 0.58, 1.0), vec3(0.95, 0.14, 0.08), redMix);
  }
  vec3 paletteHot(float redMix) {
    return mix(vec3(0.36, 0.88, 1.0), vec3(1.0, 0.56, 0.12), redMix);
  }
  vec3 paletteCore(float redMix) {
    return mix(vec3(0.90, 0.99, 1.0), vec3(1.0, 0.94, 0.72), redMix);
  }
`;

function buildMembraneGeometry(count: number): THREE.BufferGeometry {
  const rng = createRng(133791);
  const positions = new Float32Array(count * 3);
  const directions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4); // x: shell offset, y: size, z: phase, w: layer type
  const golden = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    const y = 1 - t * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i + (rng() - 0.5) * 0.18;

    const dx = Math.cos(theta) * radiusAtY;
    const dy = y;
    const dz = Math.sin(theta) * radiusAtY;

    const layerRoll = rng();
    // Cluster densely right around the outer membrane shell (0.93..1.03) with a faint inner haze
    const shell =
      layerRoll < 0.72
        ? 0.94 + Math.pow(rng(), 0.7) * 0.09
        : layerRoll < 0.91
          ? 0.76 + rng() * 0.18
          : 1.02 + Math.pow(rng(), 1.8) * 0.24;

    const pIdx = i * 3;
    directions[pIdx] = dx;
    directions[pIdx + 1] = dy;
    directions[pIdx + 2] = dz;

    positions[pIdx] = dx * shell;
    positions[pIdx + 1] = dy * shell;
    positions[pIdx + 2] = dz * shell;

    const sIdx = i * 4;
    seeds[sIdx] = shell;
    seeds[sIdx + 1] = layerRoll > 0.91 ? 0.55 + rng() * 0.85 : 0.65 + rng() * 1.1;
    seeds[sIdx + 2] = rng() * TAU;
    seeds[sIdx + 3] = layerRoll;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aDir', new THREE.BufferAttribute(directions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  return geo;
}

function buildNeuralGraph(nodeCount: number): {
  nodeGeo: THREE.BufferGeometry;
  lineGeo: THREE.BufferGeometry;
} {
  const rng = createRng(902107);
  const nodes: THREE.Vector3[] = [];
  const nodeSeeds: number[] = [];

  for (let i = 0; i < nodeCount; i++) {
    // Organic dense clustering inside membrane so veins/capillaries look alive
    const u = rng();
    const v = rng();
    const theta = u * TAU;
    const phi = Math.acos(2 * v - 1);
    const radialBias = i < nodeCount * 0.28 ? 0.14 + rng() * 0.34 : 0.36 + Math.pow(rng(), 0.72) * 0.5;
    const x = radialBias * Math.sin(phi) * Math.cos(theta);
    const y = radialBias * Math.cos(phi);
    const z = radialBias * Math.sin(phi) * Math.sin(theta);
    nodes.push(new THREE.Vector3(x, y, z));
    nodeSeeds.push(rng());
  }

  // Node points geometry
  const nodePos = new Float32Array(nodeCount * 3);
  const nodeAttr = new Float32Array(nodeCount * 3); // phase, size, radialFactor
  for (let i = 0; i < nodeCount; i++) {
    const p = nodes[i];
    nodePos[i * 3] = p.x;
    nodePos[i * 3 + 1] = p.y;
    nodePos[i * 3 + 2] = p.z;
    nodeAttr[i * 3] = nodeSeeds[i] * TAU;
    nodeAttr[i * 3 + 1] = 0.7 + rng() * 1.45;
    nodeAttr[i * 3 + 2] = p.length();
  }

  const nodeGeo = new THREE.BufferGeometry();
  nodeGeo.setAttribute('position', new THREE.BufferAttribute(nodePos, 3));
  nodeGeo.setAttribute('aNode', new THREE.BufferAttribute(nodeAttr, 3));

  // Connect nearest neighbors with subtle curved mid-segments for vein/synapse look
  const lineVerts: number[] = [];
  const lineMeta: number[] = []; // progress 0..1, edgeSeed, radialBias
  const seen = new Set<string>();
  const subdivisions = 3;

  for (let i = 0; i < nodeCount; i++) {
    const dists: Array<{ j: number; d: number }> = [];
    for (let j = 0; j < nodeCount; j++) {
      if (i === j) continue;
      const d = nodes[i].distanceTo(nodes[j]);
      if (d < 0.48) dists.push({ j, d });
    }
    dists.sort((a, b) => a.d - b.d);
    const maxLinks = i < nodeCount * 0.25 ? 4 : 3;
    for (let k = 0; k < Math.min(maxLinks, dists.length); k++) {
      const j = dists[k].j;
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const a = nodes[i];
      const b = nodes[j];
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      // Bend slightly outward/sideways like organic neural capillaries
      const offset = new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5)
        .normalize()
        .multiplyScalar(0.03 + rng() * 0.06);
      mid.add(offset);

      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const pts = curve.getPoints(subdivisions);
      const edgeSeed = rng();

      for (let s = 0; s < subdivisions; s++) {
        const p0 = pts[s];
        const p1 = pts[s + 1];
        const t0 = s / subdivisions;
        const t1 = (s + 1) / subdivisions;
        lineVerts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
        lineMeta.push(t0, edgeSeed, p0.length(), t1, edgeSeed, p1.length());
      }
    }
  }

  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lineVerts, 3));
  lineGeo.setAttribute('aMeta', new THREE.Float32BufferAttribute(lineMeta, 3));

  return { nodeGeo, lineGeo };
}

function buildOrbitalRingGeometry(
  count: number,
  radius: number,
  tubeSpread: number,
  seed: number,
): THREE.BufferGeometry {
  const rng = createRng(seed);
  const positions = new Float32Array(count * 3);
  const meta = new Float32Array(count * 3); // angle, spread, size

  for (let i = 0; i < count; i++) {
    const angle = rng() * TAU;
    const radialJitter = (rng() + rng() - 1) * tubeSpread;
    const yJitter = (rng() + rng() - 1) * tubeSpread * 0.65;
    const r = radius + radialJitter;

    positions[i * 3] = Math.cos(angle) * r;
    positions[i * 3 + 1] = yJitter;
    positions[i * 3 + 2] = Math.sin(angle) * r;

    meta[i * 3] = angle;
    meta[i * 3 + 1] = rng();
    meta[i * 3 + 2] = 0.6 + rng() * 1.4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aRing', new THREE.BufferAttribute(meta, 3));
  return geo;
}

function buildAmbientSporesGeometry(count: number): THREE.BufferGeometry {
  const rng = createRng(554433);
  const positions = new Float32Array(count * 3);
  const meta = new Float32Array(count * 4); // dirX/phase, speed, radius, size

  for (let i = 0; i < count; i++) {
    const u = rng();
    const v = rng();
    const theta = u * TAU;
    const phi = Math.acos(2 * v - 1);
    const radius = 0.96 + Math.pow(rng(), 0.7) * 0.95;

    positions[i * 3] = Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = Math.cos(phi);
    positions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta);

    meta[i * 4] = rng() * TAU;
    meta[i * 4 + 1] = 0.35 + rng() * 0.9;
    meta[i * 4 + 2] = radius;
    meta[i * 4 + 3] = 0.55 + rng() * 1.25;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSpore', new THREE.BufferAttribute(meta, 4));
  return geo;
}

export function CosmicKnightCanvas({
  mode,
  cosmicState,
  audioLevelRef,
  resetViewSignal,
  isToolActive = false,
}: CosmicKnightCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<CosmicMode>(mode);
  const stateRef = useRef<CosmicState>(cosmicState);
  const toolActiveRef = useRef<boolean>(isToolActive);
  const prevStateRef = useRef<CosmicState>(cosmicState);
  const wakeFlashRef = useRef<number>(0);
  const doneFlashRef = useRef<number>(0);
  const connectElapsedRef = useRef<number>(0);
  const targetRotRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef({ active: false, lastX: 0, lastY: 0 });

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = cosmicState;
    stateRef.current = cosmicState;

    if (prev === 'IDLE' && (cosmicState === 'LISTENING' || cosmicState === 'CONNECTING')) {
      wakeFlashRef.current = 1.0;
    }
    if (prev === 'SPEAKING' && (cosmicState === 'LISTENING' || cosmicState === 'IDLE')) {
      doneFlashRef.current = 1.0;
    }
    if (cosmicState === 'CONNECTING' || cosmicState === 'RECONNECTING') {
      connectElapsedRef.current = 0;
    }
  }, [cosmicState]);

  useEffect(() => {
    toolActiveRef.current = isToolActive;
  }, [isToolActive]);

  useEffect(() => {
    if (resetViewSignal > 0) {
      targetRotRef.current.x = 0;
      targetRotRef.current.y = 0;
    }
  }, [resetViewSignal]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const isCompact = window.innerWidth < 768;
    const dpr = Math.min(window.devicePixelRatio || 1, isCompact ? 1.75 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('data-testid', 'cosmic-plasma-orb-3d');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 40);
    camera.position.set(0, 0, 4.15);

    const orbRoot = new THREE.Group();
    scene.add(orbRoot);

    const glowTexture = createSoftGlowTexture(128);

    // 1. Soft radial background halo sprite
    const haloMat = new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color(0x0d74ff),
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloSprite = new THREE.Sprite(haloMat);
    haloSprite.scale.set(4.1, 4.1, 1);
    orbRoot.add(haloSprite);

    // Inner bright atmospheric haze sprite
    const coreGlowMat = new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color(0x38bdf8),
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreGlowSprite = new THREE.Sprite(coreGlowMat);
    coreGlowSprite.scale.set(2.35, 2.35, 1);
    orbRoot.add(coreGlowSprite);

    // Shared animation uniforms
    const sharedUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: dpr },
      uRedMix: { value: modeRef.current === 'badmash' ? 1.0 : 0.0 },
      uAmp: { value: 0.14 },
      uFreq: { value: 1.55 },
      uLobeBoost: { value: 0.0 },
      uSpeed: { value: 0.5 },
      uShellScale: { value: 1.0 },
      uIntensity: { value: 0.85 },
      uHotMix: { value: 0.15 },
      uGlitch: { value: 0.0 },
      uAudio: { value: 0.0 },
      uToolMix: { value: 0.0 },
      uFlareUp: { value: 0.0 },
      uOpacity: { value: 1.0 },
      uPulseSpeed: { value: 1.1 },
    };

    // 2. Organic 3D Particle Membrane Shell
    const membraneCount = isCompact ? 6800 : 10800;
    const membraneGeo = buildMembraneGeometry(membraneCount);
    const membraneMat = new THREE.ShaderMaterial({
      uniforms: sharedUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aDir;
        attribute vec4 aSeed;

        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uAmp;
        uniform float uFreq;
        uniform float uLobeBoost;
        uniform float uSpeed;
        uniform float uShellScale;
        uniform float uGlitch;
        uniform float uAudio;
        uniform float uToolMix;
        uniform float uFlareUp;
        uniform float uHotMix;

        varying float vRim;
        varying float vHeat;
        varying float vAlpha;

        ${NOISE_GLSL}

        void main() {
          float shell = aSeed.x;
          float pSize = aSeed.y;
          float phase = aSeed.z;
          float layer = aSeed.w;

          float t = uTime * uSpeed;
          vec3 displacedDir = deformMembrane(aDir, t, uAmp, uFreq, uLobeBoost, uGlitch);
          vec3 pos = displacedDir * shell * uShellScale;

          // Subtle voice-driven micro shimmer on outer shell
          float ripple = sin(aDir.y * 8.0 - uTime * 7.5 + phase) * uAudio * 0.045;
          pos += aDir * ripple;

          // Hard-thinking upward plasma flare eruption (matches video 00:09-00:12)
          if (uFlareUp > 0.01) {
            float upMask = smoothstep(-0.1, 0.95, aDir.y);
            float plume = trigNoise(aDir * 3.2 + vec3(0.0, -uTime * 2.4, 0.0), uTime * 2.1);
            pos.y += upMask * uFlareUp * (0.28 + max(0.0, plume) * 0.65);
            pos.xz *= 1.0 + upMask * uFlareUp * plume * 0.25;
          }

          // When tool rings activate, condense membrane gently inward into energy haze
          float condense = mix(1.0, 0.62, uToolMix);
          pos *= condense;

          vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
          vec3 viewNormal = normalize(normalMatrix * normalize(displacedDir));
          vec3 viewDir = normalize(-mvPos.xyz);

          // Fresnel-like rim thickening gives hollow organic plasma cell look
          float fresnel = 1.0 - abs(dot(viewNormal, viewDir));
          float rim = pow(clamp(fresnel, 0.0, 1.0), 1.55);

          float twinkle = 0.72 + 0.28 * sin(uTime * 3.2 + phase * 3.0);
          vRim = rim;
          vHeat = clamp(
            uHotMix * 0.85 +
            pow(rim, 1.2) * (0.35 + uHotMix * 0.65) +
            uFlareUp * smoothstep(-0.1, 0.85, aDir.y) * 0.8 +
            uAudio * 0.35 +
            (layer > 0.91 ? 0.35 : 0.0),
            0.0,
            1.4
          );

          // Outer edge very bright & powdery, inner face soft translucent
          float shellFade = mix(0.24, 1.0, rim);
          if (layer > 0.91) shellFade *= 0.68; // airy outer dust rim
          vAlpha = shellFade * twinkle * mix(1.0, 0.28, uToolMix);

          float basePt = (10.5 + rim * 14.0 + uAudio * 4.5 + uHotMix * 3.5) * pSize * uPixelRatio;
          gl_PointSize = clamp(basePt / max(1.0, -mvPos.z), 1.0, 26.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uRedMix;
        uniform float uIntensity;
        uniform float uOpacity;
        uniform float uGlitch;

        varying float vRim;
        varying float vHeat;
        varying float vAlpha;

        ${PALETTE_GLSL}

        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d2 = dot(c, c);
          if (d2 > 0.25) discard;

          float soft = exp(-d2 * 19.0);
          vec3 deep = paletteDeep(uRedMix);
          vec3 mid = paletteMid(uRedMix);
          vec3 hot = paletteHot(uRedMix);
          vec3 core = paletteCore(uRedMix);

          vec3 col = mix(deep, mid, smoothstep(0.05, 0.55, vHeat));
          col = mix(col, hot, smoothstep(0.45, 0.92, vHeat));
          col = mix(col, core, smoothstep(0.9, 1.38, vHeat));

          // Dim slightly during error wisp glitch
          col *= mix(1.0, 0.58, uGlitch);

          float alpha = soft * vAlpha * uIntensity * uOpacity * 0.42;
          gl_FragColor = vec4(col * (1.0 + vRim * 0.45), alpha);
        }
      `,
    });
    const membranePoints = new THREE.Points(membraneGeo, membraneMat);
    orbRoot.add(membranePoints);

    // 3. Internal 3D Neural Synapse Graph (Edges + Firing Hubs)
    const { nodeGeo, lineGeo } = buildNeuralGraph(isCompact ? 115 : 155);

    const lineMat = new THREE.ShaderMaterial({
      uniforms: sharedUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aMeta; // progress, edgeSeed, radialBias

        uniform float uTime;
        uniform float uAmp;
        uniform float uFreq;
        uniform float uLobeBoost;
        uniform float uSpeed;
        uniform float uShellScale;
        uniform float uGlitch;
        uniform float uToolMix;
        uniform float uFlareUp;
        uniform float uPulseSpeed;
        uniform float uHotMix;
        uniform float uAudio;

        varying float vPulse;
        varying float vEdgeFade;

        ${NOISE_GLSL}

        void main() {
          float len = length(position);
          vec3 dir = len > 0.0001 ? position / len : vec3(0.0, 1.0, 0.0);
          vec3 warped = deformMembrane(dir, uTime * uSpeed, uAmp * 0.85, uFreq * 0.9, uLobeBoost * 0.5, uGlitch);
          vec3 pos = warped * len * uShellScale * mix(0.98, 0.72, uToolMix);

          if (uFlareUp > 0.01) {
            float upMask = smoothstep(-0.2, 0.9, dir.y);
            pos.y += upMask * uFlareUp * 0.22;
          }

          float progress = aMeta.x;
          float seed = aMeta.y;
          float wave = fract(progress - uTime * uPulseSpeed * (0.45 + seed * 0.75) + seed * 6.0);
          float spike = pow(max(0.0, 1.0 - abs(wave - 0.5) * 4.5), 2.5);

          vPulse = clamp(spike * (0.55 + uHotMix * 1.15 + uAudio * 0.85 + uToolMix * 0.9) + uHotMix * 0.25, 0.0, 1.5);
          vEdgeFade = (1.0 - smoothstep(0.62, 0.96, aMeta.z)) * mix(0.55, 1.0, vPulse);

          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uRedMix;
        uniform float uIntensity;
        uniform float uOpacity;
        uniform float uGlitch;

        varying float vPulse;
        varying float vEdgeFade;

        ${PALETTE_GLSL}

        void main() {
          vec3 mid = paletteMid(uRedMix);
          vec3 hot = paletteHot(uRedMix);
          vec3 core = paletteCore(uRedMix);

          vec3 col = mix(mid * 0.7, hot, smoothstep(0.25, 0.75, vPulse));
          col = mix(col, core, smoothstep(0.75, 1.25, vPulse));
          col *= mix(1.0, 0.45, uGlitch);

          float alpha = (0.14 + vPulse * 0.34) * max(0.25, vEdgeFade) * uIntensity * uOpacity;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const neuralLines = new THREE.LineSegments(lineGeo, lineMat);
    orbRoot.add(neuralLines);

    const nodeMat = new THREE.ShaderMaterial({
      uniforms: sharedUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aNode; // phase, size, radial

        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uAmp;
        uniform float uFreq;
        uniform float uLobeBoost;
        uniform float uSpeed;
        uniform float uShellScale;
        uniform float uGlitch;
        uniform float uToolMix;
        uniform float uFlareUp;
        uniform float uPulseSpeed;
        uniform float uHotMix;
        uniform float uAudio;

        varying float vEnergy;

        ${NOISE_GLSL}

        void main() {
          float len = length(position);
          vec3 dir = len > 0.0001 ? position / len : vec3(0.0, 1.0, 0.0);
          vec3 warped = deformMembrane(dir, uTime * uSpeed, uAmp * 0.85, uFreq * 0.9, uLobeBoost * 0.5, uGlitch);
          vec3 pos = warped * len * uShellScale * mix(0.98, 0.72, uToolMix);

          if (uFlareUp > 0.01) {
            float upMask = smoothstep(-0.2, 0.9, dir.y);
            pos.y += upMask * uFlareUp * 0.22;
          }

          float phase = aNode.x;
          float nSize = aNode.y;
          float blink = pow(0.5 + 0.5 * sin(uTime * (1.8 + uPulseSpeed * 1.4) + phase * 3.0), 3.0);
          vEnergy = clamp(blink * (0.65 + uHotMix * 1.1 + uAudio * 0.9 + uToolMix * 1.0) + uHotMix * 0.2, 0.0, 1.5);

          vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
          float pt = (18.0 + vEnergy * 28.0) * nSize * uPixelRatio;
          gl_PointSize = clamp(pt / max(1.0, -mvPos.z), 2.0, 38.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uRedMix;
        uniform float uIntensity;
        uniform float uOpacity;
        uniform float uGlitch;

        varying float vEnergy;

        ${PALETTE_GLSL}

        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d2 = dot(c, c);
          if (d2 > 0.25) discard;

          float glow = exp(-d2 * 18.0);
          float star = exp(-d2 * 64.0);
          vec3 mid = paletteMid(uRedMix);
          vec3 hot = paletteHot(uRedMix);
          vec3 core = paletteCore(uRedMix);

          vec3 col = mix(mid, hot, smoothstep(0.15, 0.65, vEnergy));
          col = mix(col, core, smoothstep(0.55, 1.15, vEnergy) + star * 0.6);
          col *= mix(1.0, 0.48, uGlitch);

          float alpha = (glow * 0.55 + star * 0.7) * (0.28 + vEnergy * 0.6) * uIntensity * uOpacity;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const neuralNodes = new THREE.Points(nodeGeo, nodeMat);
    orbRoot.add(neuralNodes);

    // 4. Two Counter-Rotating Gyroscopic Particle Rings (Using-a-tool state, video 00:13-00:15)
    const ringCount = isCompact ? 1800 : 2800;
    const ring1Geo = buildOrbitalRingGeometry(ringCount, 1.18, 0.085, 7001);
    const ring2Geo = buildOrbitalRingGeometry(ringCount, 1.05, 0.075, 7002);

    const makeRingMaterial = (dirSign: number) =>
      new THREE.ShaderMaterial({
        uniforms: {
          ...sharedUniforms,
          uDirSign: { value: dirSign },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec3 aRing; // angle, rand, size

          uniform float uTime;
          uniform float uPixelRatio;
          uniform float uToolMix;
          uniform float uDirSign;

          varying float vGlow;

          void main() {
            float angle = aRing.x;
            float r = aRing.y;
            float sz = aRing.z;

            // Slight organic breathing wobble along ring
            vec3 pos = position;
            float swell = 1.0 + 0.05 * sin(angle * 4.0 + uTime * 3.0 * uDirSign);
            pos.xz *= swell;
            pos.y += sin(angle * 6.0 - uTime * 2.5 * uDirSign) * 0.025;

            // Scale outward smoothly as rings appear
            pos *= mix(0.6, 1.0, uToolMix);

            float wave = 0.55 + 0.45 * sin(angle * 3.0 - uTime * 4.2 * uDirSign + r * 6.0);
            vGlow = wave;

            vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
            float pt = (14.0 + wave * 12.0) * sz * uPixelRatio;
            gl_PointSize = clamp(pt / max(1.0, -mvPos.z), 1.5, 22.0);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uRedMix;
          uniform float uToolMix;
          uniform float uOpacity;

          varying float vGlow;

          ${PALETTE_GLSL}

          void main() {
            if (uToolMix < 0.01) discard;
            vec2 c = gl_PointCoord - 0.5;
            float d2 = dot(c, c);
            if (d2 > 0.25) discard;

            float soft = exp(-d2 * 18.0);
            vec3 mid = paletteMid(uRedMix);
            vec3 hot = paletteHot(uRedMix);
            vec3 core = paletteCore(uRedMix);

            vec3 col = mix(mid, hot, smoothstep(0.25, 0.78, vGlow));
            col = mix(col, core, smoothstep(0.78, 1.0, vGlow) * 0.75);

            float alpha = soft * (0.28 + vGlow * 0.52) * uToolMix * uOpacity;
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

    const ring1Mat = makeRingMaterial(1.0);
    const ring2Mat = makeRingMaterial(-1.0);
    const ring1 = new THREE.Points(ring1Geo, ring1Mat);
    const ring2 = new THREE.Points(ring2Geo, ring2Mat);
    ring1.rotation.set(0.42, 0.0, 0.34);
    ring2.rotation.set(-0.62, 0.25, -0.45);
    orbRoot.add(ring1);
    orbRoot.add(ring2);

    // 5. Ambient Drifting Plasma Spores & Solar Flare Sparks
    const sporeCount = isCompact ? 380 : 620;
    const sporeGeo = buildAmbientSporesGeometry(sporeCount);
    const sporeMat = new THREE.ShaderMaterial({
      uniforms: sharedUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aSpore; // phase, speed, baseRadius, size

        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uFlareUp;
        uniform float uAudio;
        uniform float uGlitch;

        varying float vAlpha;
        varying float vHeat;

        void main() {
          float phase = aSpore.x;
          float spd = aSpore.y;
          float baseR = aSpore.z;
          float sz = aSpore.w;

          float cycle = fract(phase / 6.28318 + uTime * 0.09 * spd * (1.0 + uFlareUp * 2.2));
          float r = mix(baseR * 0.78, baseR * (1.35 + uFlareUp * 0.55 + uAudio * 0.22), cycle);

          vec3 dir = normalize(position);
          vec3 pos = dir * r;
          pos.y += cycle * (0.18 + uFlareUp * 0.65);
          pos.x += sin(uTime * 1.1 + phase) * 0.08 * (1.0 + uGlitch * 2.5);

          float fade = sin(cycle * 3.14159);
          vAlpha = fade * (0.35 + uFlareUp * 0.55 + uAudio * 0.25);
          vHeat = clamp(0.25 + uFlareUp * 0.9 + (1.0 - cycle) * 0.5, 0.0, 1.3);

          vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
          float pt = (8.0 + sz * 9.0 + uFlareUp * 6.0) * uPixelRatio;
          gl_PointSize = clamp(pt / max(1.0, -mvPos.z), 1.0, 18.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uRedMix;
        uniform float uIntensity;
        uniform float uOpacity;

        varying float vAlpha;
        varying float vHeat;

        ${PALETTE_GLSL}

        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d2 = dot(c, c);
          if (d2 > 0.25) discard;
          float soft = exp(-d2 * 22.0);
          vec3 col = mix(paletteMid(uRedMix), paletteHot(uRedMix), smoothstep(0.25, 0.85, vHeat));
          col = mix(col, paletteCore(uRedMix), smoothstep(0.85, 1.3, vHeat));
          gl_FragColor = vec4(col, soft * vAlpha * uIntensity * uOpacity * 0.65);
        }
      `,
    });
    const spores = new THREE.Points(sporeGeo, sporeMat);
    orbRoot.add(spores);

    // Resize observer
    const handleResize = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      // Scale orb nicely on narrow mobile portraits vs wide desktop
      const dist = w < h ? 4.85 : 3.95;
      camera.position.z = dist;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    handleResize();
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // Gentle interactive pointer orbit/tilt
    const onPointerDown = (e: PointerEvent) => {
      dragRef.current.active = true;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (dragRef.current.active) {
        const dx = e.clientX - dragRef.current.lastX;
        const dy = e.clientY - dragRef.current.lastY;
        dragRef.current.lastX = e.clientX;
        dragRef.current.lastY = e.clientY;
        targetRotRef.current.y += dx * 0.005;
        targetRotRef.current.x = THREE.MathUtils.clamp(
          targetRotRef.current.x + dy * 0.004,
          -0.65,
          0.65,
        );
      } else {
        const rect = container.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
        targetRotRef.current.y = THREE.MathUtils.lerp(targetRotRef.current.y, nx * 0.18, 0.08);
        targetRotRef.current.x = THREE.MathUtils.lerp(targetRotRef.current.x, ny * 0.14, 0.08);
      }
    };
    const onPointerUp = () => {
      dragRef.current.active = false;
    };

    const el = renderer.domElement;
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);

    // Color helpers for sprite halos
    const blueHalo = new THREE.Color(0x0d74ff);
    const redHalo = new THREE.Color(0xe11d22);
    const blueCoreGlow = new THREE.Color(0x38bdf8);
    const redCoreGlow = new THREE.Color(0xff6b2b);
    const tempHaloColor = new THREE.Color();
    const tempCoreColor = new THREE.Color();

    let rafId = 0;
    let lastNow = performance.now();
    let elapsed = 0;
    let smoothAudio = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      elapsed += dt;

      const activeState = stateRef.current;
      const isBadmash = modeRef.current === 'badmash';
      const rawAudio = THREE.MathUtils.clamp(audioLevelRef.current || 0, 0, 1);
      smoothAudio = damp(smoothAudio, rawAudio, 12, dt);

      if (wakeFlashRef.current > 0) {
        wakeFlashRef.current = Math.max(0, wakeFlashRef.current - dt * 0.85);
      }
      if (doneFlashRef.current > 0) {
        doneFlashRef.current = Math.max(0, doneFlashRef.current - dt * 0.72);
      }
      if (activeState === 'CONNECTING' || activeState === 'RECONNECTING') {
        connectElapsedRef.current += dt;
      }

      const wake = wakeFlashRef.current;
      const done = doneFlashRef.current;

      // Decide state-specific target shader parameters matching the video frames
      let tAmp = 0.14;
      let tFreq = 1.5;
      let tLobe = 0.0;
      let tSpeed = 0.45;
      let tScale = 0.96;
      let tIntensity = 0.92;
      let tHot = 0.12;
      let tGlitch = 0.0;
      let tTool = 0.0;
      let tFlare = 0.0;
      let tPulseSpeed = 0.9;
      let tHaloOpacity = 0.24;
      let tCoreOpacity = 0.14;

      if (activeState === 'LISTENING') {
        // Video 00:03-00:04: billowing membrane rippling with voice
        tAmp = 0.17 + smoothAudio * 0.22;
        tFreq = 1.75 + smoothAudio * 0.5;
        tLobe = smoothAudio * 0.08 + wake * 0.22;
        tSpeed = 0.72 + smoothAudio * 0.5;
        tScale = 0.98 + smoothAudio * 0.1 + wake * 0.12;
        tIntensity = 1.05 + wake * 0.35;
        tHot = 0.22 + smoothAudio * 0.55 + wake * 0.65;
        tPulseSpeed = 1.45 + smoothAudio * 1.4;
        tHaloOpacity = 0.3 + smoothAudio * 0.18 + wake * 0.22;
        tCoreOpacity = 0.2 + smoothAudio * 0.22 + wake * 0.35;
      } else if (activeState === 'CONNECTING' || activeState === 'RECONNECTING') {
        // Video 00:05-00:15: Thinking (hard supernova flare) <-> Using a tool (two counter-rotating rings)
        const cycle = connectElapsedRef.current;
        const showRings = toolActiveRef.current || Math.sin(cycle * 0.95 - 0.6) > 0.15;
        if (showRings) {
          tAmp = 0.14;
          tFreq = 2.0;
          tSpeed = 1.1;
          tScale = 0.94;
          tIntensity = 1.12;
          tHot = 0.82;
          tTool = 1.0;
          tPulseSpeed = 2.2;
          tHaloOpacity = 0.34;
          tCoreOpacity = 0.3;
        } else {
          // Hard effort thinking supernova flare
          tAmp = 0.22;
          tFreq = 2.15;
          tLobe = 0.09;
          tSpeed = 1.25;
          tScale = 1.0;
          tIntensity = 1.25;
          tHot = 0.92;
          tFlare = 0.85;
          tPulseSpeed = 2.4;
          tHaloOpacity = 0.44;
          tCoreOpacity = 0.38;
        }
      } else if (activeState === 'SPEAKING') {
        // Video 00:16-00:18: full membrane with intensely pulsing white-hot neural synapses
        tAmp = 0.16 + smoothAudio * 0.2;
        tFreq = 1.65 + smoothAudio * 0.45;
        tLobe = smoothAudio * 0.07;
        tSpeed = 0.85 + smoothAudio * 0.65;
        tScale = 1.0 + smoothAudio * 0.09;
        tIntensity = 1.18 + smoothAudio * 0.25;
        tHot = 0.58 + smoothAudio * 0.52;
        tPulseSpeed = 2.1 + smoothAudio * 1.8;
        tHaloOpacity = 0.38 + smoothAudio * 0.22;
        tCoreOpacity = 0.32 + smoothAudio * 0.24;
      } else if (activeState === 'ERROR') {
        // Video 00:21-00:22: dimming glitching wisps
        tAmp = 0.24;
        tFreq = 2.3;
        tSpeed = 0.35;
        tScale = 0.94;
        tIntensity = 0.58;
        tHot = 0.04;
        tGlitch = 1.0;
        tPulseSpeed = 0.4;
        tHaloOpacity = 0.12;
        tCoreOpacity = 0.05;
      } else {
        // IDLE (video 00:00 kneading quietly + optional done glow)
        tAmp = 0.14;
        tFreq = 1.48;
        tLobe = 0.0;
        tSpeed = 0.44;
        tScale = 0.96 + Math.sin(elapsed * 0.8) * 0.02 + done * 0.08;
        tIntensity = 0.92 + done * 0.38;
        tHot = 0.1 + done * 0.85;
        tPulseSpeed = 0.88 + done * 0.6;
        tHaloOpacity = 0.24 + done * 0.26;
        tCoreOpacity = 0.14 + done * 0.34;
      }

      // Override to dual counter-rotating rings anytime a real tool call / live search runs
      if (toolActiveRef.current) {
        tTool = 1.0;
        tHot = Math.max(tHot, 0.8);
      }

      // Smoothly damp all uniforms
      sharedUniforms.uTime.value = elapsed;
      sharedUniforms.uRedMix.value = damp(sharedUniforms.uRedMix.value, isBadmash ? 1.0 : 0.0, 5.5, dt);
      sharedUniforms.uAmp.value = damp(sharedUniforms.uAmp.value, tAmp, 5.0, dt);
      sharedUniforms.uFreq.value = damp(sharedUniforms.uFreq.value, tFreq, 4.5, dt);
      sharedUniforms.uLobeBoost.value = damp(sharedUniforms.uLobeBoost.value, tLobe, 6.0, dt);
      sharedUniforms.uSpeed.value = damp(sharedUniforms.uSpeed.value, tSpeed, 4.0, dt);
      sharedUniforms.uShellScale.value = damp(sharedUniforms.uShellScale.value, tScale, 5.0, dt);
      sharedUniforms.uIntensity.value = damp(sharedUniforms.uIntensity.value, tIntensity, 5.0, dt);
      sharedUniforms.uHotMix.value = damp(sharedUniforms.uHotMix.value, tHot, 5.5, dt);
      sharedUniforms.uGlitch.value = damp(sharedUniforms.uGlitch.value, tGlitch, 6.0, dt);
      sharedUniforms.uAudio.value = smoothAudio;
      sharedUniforms.uToolMix.value = damp(sharedUniforms.uToolMix.value, tTool, 4.2, dt);
      sharedUniforms.uFlareUp.value = damp(sharedUniforms.uFlareUp.value, tFlare, 3.8, dt);
      sharedUniforms.uPulseSpeed.value = damp(sharedUniforms.uPulseSpeed.value, tPulseSpeed, 4.0, dt);

      // Update halo sprite colors & opacity
      const redMix = sharedUniforms.uRedMix.value;
      tempHaloColor.lerpColors(blueHalo, redHalo, redMix);
      tempCoreColor.lerpColors(blueCoreGlow, redCoreGlow, redMix);
      haloMat.color.copy(tempHaloColor);
      coreGlowMat.color.copy(tempCoreColor);
      haloMat.opacity = damp(haloMat.opacity, tHaloOpacity, 5.0, dt);
      coreGlowMat.opacity = damp(coreGlowMat.opacity, tCoreOpacity, 5.0, dt);
      const glowScale = 3.8 + sharedUniforms.uHotMix.value * 0.65 + smoothAudio * 0.55;
      haloSprite.scale.set(glowScale, glowScale, 1);

      // Rotate orb gently + counter-rotating tool rings
      orbRoot.rotation.x = damp(orbRoot.rotation.x, targetRotRef.current.x, 4.5, dt);
      orbRoot.rotation.y = damp(
        orbRoot.rotation.y,
        targetRotRef.current.y + Math.sin(elapsed * 0.22) * 0.14,
        4.5,
        dt,
      );
      neuralLines.rotation.y += dt * (0.08 + sharedUniforms.uHotMix.value * 0.24);
      neuralNodes.rotation.y = neuralLines.rotation.y;
      membranePoints.rotation.y += dt * 0.045;

      // Counter-rotating gyroscopic rings
      ring1.rotation.y += dt * 1.15;
      ring1.rotation.z = 0.34 + Math.sin(elapsed * 0.65) * 0.08;
      ring2.rotation.y -= dt * 1.35;
      ring2.rotation.x = -0.62 + Math.cos(elapsed * 0.55) * 0.08;

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);

      membraneGeo.dispose();
      membraneMat.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      lineGeo.dispose();
      lineMat.dispose();
      ring1Geo.dispose();
      ring1Mat.dispose();
      ring2Geo.dispose();
      ring2Mat.dispose();
      sporeGeo.dispose();
      sporeMat.dispose();
      glowTexture.dispose();
      haloMat.dispose();
      coreGlowMat.dispose();
      renderer.dispose();

      if (el.parentNode === container) {
        container.removeChild(el);
      }
    };
  }, [audioLevelRef]);

  return (
    <div
      ref={containerRef}
      data-testid="cosmic-knight-canvas"
      className="relative h-full w-full select-none overflow-hidden"
      aria-label={
        mode === 'badmash'
          ? 'Cosmic AI Badmash Mode Red Neural Plasma Orb'
          : 'Cosmic AI Normal Mode Blue Neural Plasma Orb'
      }
    />
  );
}
