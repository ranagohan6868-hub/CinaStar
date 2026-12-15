import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LampIntroPhase } from '../utils/lampState';
import { createCinaStarLampBoyRig } from './CinaStarMascot';
import { CinaStarMascotSvg } from './CinaStarMascotSvg';

export type { LampIntroPhase };

interface ThreeLampBoySceneProps {
  activeAnimation: boolean;
  isLit: boolean;
  prefersReducedMotion: boolean;
  onPhaseChange?: (phase: LampIntroPhase) => void;
  onAnimationComplete?: () => void;
}

const _vec3 = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function canCreateWebGLContext(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export const ThreeLampBoyScene: React.FC<ThreeLampBoySceneProps> = ({
  activeAnimation,
  isLit,
  prefersReducedMotion,
  onPhaseChange,
  onAnimationComplete,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglAvailable, setWebglAvailable] = useState<boolean>(() => canCreateWebGLContext());
  const [fallbackElapsed, setFallbackElapsed] = useState(0);
  const wakeRenderRef = useRef<(() => void) | null>(null);

  const stateRef = useRef({
    activeAnimation,
    isLit,
    prefersReducedMotion,
    animStartTime: 0,
    completedNotified: false,
    lastPhase: (isLit ? 'revealed' : 'idle') as LampIntroPhase,
  });

  const callbacksRef = useRef({ onPhaseChange, onAnimationComplete });
  callbacksRef.current = { onPhaseChange, onAnimationComplete };

  useEffect(() => {
    const prev = stateRef.current;
    if (activeAnimation && !prev.activeAnimation) {
      prev.animStartTime = performance.now();
      prev.completedNotified = false;
      prev.lastPhase = 'appear';
      callbacksRef.current.onPhaseChange?.('appear');
    }
    if (!activeAnimation && !isLit) {
      prev.animStartTime = 0;
      prev.completedNotified = false;
      prev.lastPhase = 'idle';
      setFallbackElapsed(0);
    }
    prev.activeAnimation = activeAnimation;
    prev.isLit = isLit;
    prev.prefersReducedMotion = prefersReducedMotion;
    wakeRenderRef.current?.();
  }, [activeAnimation, isLit, prefersReducedMotion]);

  // Lightweight 2D SVG Fallback animation loop when WebGL is unavailable
  useEffect(() => {
    if (webglAvailable || !activeAnimation) return;
    const start = performance.now();
    let raf = 0;
    let finished = false;
    const step = (now: number) => {
      const sec = (now - start) / 1000;
      setFallbackElapsed(sec);
      if (sec >= 2.55 && !finished) {
        finished = true;
        callbacksRef.current.onPhaseChange?.('ignited');
        callbacksRef.current.onAnimationComplete?.();
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [webglAvailable, activeAnimation]);

  // Primary Three.js WebGL Stage with Official Reusable Mascot & Idle Auto-Stop
  useEffect(() => {
    const container = mountRef.current;
    if (!container || !webglAvailable) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglAvailable(false);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 1);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.FogExp2(0x000000, 0.042);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.22;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / Math.max(1, height), 0.1, 40);
    const updateCameraForAspect = (w: number, h: number) => {
      const aspect = w / Math.max(1, h);
      camera.aspect = aspect;
      if (aspect < 0.72) {
        camera.position.set(0, 1.85, 6.2);
        camera.lookAt(0, 1.45, 0);
      } else {
        camera.position.set(0, 1.75, 5.2);
        camera.lookAt(0, 1.42, 0);
      }
      camera.updateProjectionMatrix();
    };
    updateCameraForAspect(width, height);

    const disposables: Array<{ dispose: () => void }> = [envTex];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      disposables.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      disposables.push(m);
      return m;
    };

    // Darkness Lighting before ignition -> ONLY hanging lamp silhouette visible
    const hemiLight = new THREE.HemisphereLight(0x283244, 0x050507, 0.18);
    scene.add(hemiLight);

    const lampSilhouetteRim = new THREE.DirectionalLight(0xc2a355, 0.42);
    lampSilhouetteRim.position.set(1.8, 4.5, 2.2);
    scene.add(lampSilhouetteRim);

    const frontFillLight = new THREE.DirectionalLight(0xffe9a6, 0.08);
    frontFillLight.position.set(-1.5, 2.5, 3.5);
    scene.add(frontFillLight);

    // Primary Lamp Lights (dark before click, golden warmth on ignition)
    const lampSpot = new THREE.SpotLight(0xffcf48, 0, 14, Math.PI / 3.1, 0.65, 1.35);
    lampSpot.position.set(0, 2.68, 0);
    lampSpot.target.position.set(0, 0, 0);
    if (!isSoftwareGl) {
      lampSpot.castShadow = true;
      lampSpot.shadow.mapSize.set(1024, 1024);
      lampSpot.shadow.bias = -0.0005;
      lampSpot.shadow.normalBias = 0.02;
    }
    scene.add(lampSpot);
    scene.add(lampSpot.target);

    const lampBulbPoint = new THREE.PointLight(0xffd761, 0, 10, 1.5);
    lampBulbPoint.position.set(0, 2.65, 0);
    scene.add(lampBulbPoint);

    // Stage Floor
    const floorMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0d0d11,
        roughness: 0.78,
        metalness: 0.08,
      }),
    );
    const floorMesh = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(14, 40)), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = !isSoftwareGl;
    scene.add(floorMesh);

    const floorGlowCanvas = document.createElement('canvas');
    floorGlowCanvas.width = 256;
    floorGlowCanvas.height = 256;
    const fgCtx = floorGlowCanvas.getContext('2d');
    if (fgCtx) {
      const grad = fgCtx.createRadialGradient(128, 128, 6, 128, 128, 124);
      grad.addColorStop(0, 'rgba(245, 197, 24, 0.52)');
      grad.addColorStop(0.45, 'rgba(217, 155, 22, 0.18)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      fgCtx.fillStyle = grad;
      fgCtx.fillRect(0, 0, 256, 256);
    }
    const floorGlowTex = new THREE.CanvasTexture(floorGlowCanvas);
    floorGlowTex.colorSpace = THREE.SRGBColorSpace;
    disposables.push(floorGlowTex);
    const floorGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: floorGlowTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const floorGlowMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(5.6, 5.6)), floorGlowMat);
    floorGlowMesh.rotation.x = -Math.PI / 2;
    floorGlowMesh.position.y = 0.008;
    scene.add(floorGlowMesh);

    // =========================================================================
    // 1. HANGING LAMP ASSEMBLY
    // =========================================================================
    const lampCeilingPivot = new THREE.Group();
    lampCeilingPivot.position.set(0, 4.1, 0);
    scene.add(lampCeilingPivot);

    const brassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xd9a82e,
        metalness: 0.9,
        roughness: 0.24,
        clearcoat: 0.4,
      }),
    );
    const darkMetalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1b1c22,
        metalness: 0.72,
        roughness: 0.38,
      }),
    );
    const innerGoldShadeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9c761b,
        emissive: 0xf5c518,
        emissiveIntensity: 0.04,
        metalness: 0.65,
        roughness: 0.32,
        side: THREE.BackSide,
      }),
    );
    const cordMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2f3038,
        roughness: 0.85,
        metalness: 0.1,
      }),
    );

    const canopy = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.07, 24)), darkMetalMat);
    canopy.position.y = -0.035;
    lampCeilingPivot.add(canopy);

    const baseCordLength = 1.05;
    const cordGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 1, 12));
    cordGeo.translate(0, -0.5, 0);
    const suspensionCord = new THREE.Mesh(cordGeo, cordMat);
    suspensionCord.scale.y = baseCordLength;
    lampCeilingPivot.add(suspensionCord);

    const lampHeadGroup = new THREE.Group();
    lampHeadGroup.position.y = -baseCordLength;
    lampCeilingPivot.add(lampHeadGroup);

    const socketCollar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.058, 0.068, 0.14, 24)), brassMat);
    socketCollar.position.y = -0.07;
    lampHeadGroup.add(socketCollar);

    const brassTrimRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.072, 0.012, 12, 24)), brassMat);
    brassTrimRing.rotation.x = Math.PI / 2;
    brassTrimRing.position.y = -0.14;
    lampHeadGroup.add(brassTrimRing);

    const shadePoints = [
      new THREE.Vector2(0.068, 0.0),
      new THREE.Vector2(0.11, -0.04),
      new THREE.Vector2(0.24, -0.16),
      new THREE.Vector2(0.36, -0.28),
      new THREE.Vector2(0.39, -0.32),
      new THREE.Vector2(0.375, -0.335),
    ];
    const outerShadeGeo = trackGeo(new THREE.LatheGeometry(shadePoints, 32));
    const outerShade = new THREE.Mesh(outerShadeGeo, darkMetalMat);
    outerShade.position.y = -0.13;
    outerShade.castShadow = !isSoftwareGl;
    lampHeadGroup.add(outerShade);

    const innerShade = new THREE.Mesh(outerShadeGeo, innerGoldShadeMat);
    innerShade.position.y = -0.132;
    innerShade.scale.set(0.97, 0.99, 0.97);
    lampHeadGroup.add(innerShade);

    const shadeRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.382, 0.011, 12, 32)), brassMat);
    shadeRim.rotation.x = Math.PI / 2;
    shadeRim.position.y = -0.458;
    lampHeadGroup.add(shadeRim);

    const bulbMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xfff3c4,
        emissive: 0xf5c518,
        emissiveIntensity: 0.08,
        roughness: 0.14,
        metalness: 0.05,
        transparent: true,
        opacity: 0.92,
      }),
    );
    const bulbMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.082, 20, 18)), bulbMat);
    bulbMesh.scale.set(0.92, 1.24, 0.92);
    bulbMesh.position.y = -0.44;
    lampHeadGroup.add(bulbMesh);

    const filamentMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffd54f,
        emissive: 0xffb300,
        emissiveIntensity: 0.25,
        roughness: 0.25,
      }),
    );
    const filament = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.028, 0.006, 8, 18)), filamentMat);
    filament.position.y = -0.44;
    lampHeadGroup.add(filament);

    const beamMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf5c518,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    const beamGeo = trackGeo(new THREE.ConeGeometry(1.72, 2.75, 32, 1, true));
    beamGeo.translate(0, -1.375, 0);
    const beamCone = new THREE.Mesh(beamGeo, beamMat);
    beamCone.position.y = -0.42;
    lampHeadGroup.add(beamCone);

    const chainGroup = new THREE.Group();
    chainGroup.position.set(0.18, -0.44, 0);
    lampHeadGroup.add(chainGroup);

    const chainWireGeo = trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 1, 8));
    chainWireGeo.translate(0, -0.5, 0);
    const chainWire = new THREE.Mesh(chainWireGeo, brassMat);
    const baseChainLength = 0.44;
    chainWire.scale.y = baseChainLength;
    chainGroup.add(chainWire);

    const beadGeo = trackGeo(new THREE.SphereGeometry(0.017, 10, 10));
    const beadCount = 8;
    const beadInstanced = new THREE.InstancedMesh(beadGeo, brassMat, beadCount);
    const beadDummy = new THREE.Object3D();
    for (let i = 0; i < beadCount; i++) {
      beadDummy.position.set(0, -((i + 0.5) / beadCount) * baseChainLength, 0);
      beadDummy.updateMatrix();
      beadInstanced.setMatrixAt(i, beadDummy.matrix);
    }
    beadInstanced.instanceMatrix.needsUpdate = true;
    beadInstanced.frustumCulled = false;
    chainGroup.add(beadInstanced);

    const tasselGroup = new THREE.Group();
    tasselGroup.position.y = -baseChainLength;
    chainGroup.add(tasselGroup);

    const tasselRing = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.026, 12, 12)), brassMat);
    tasselGroup.add(tasselRing);

    const tasselBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.022, 0.044, 0.11, 16)), brassMat);
    tasselBody.position.y = -0.065;
    tasselGroup.add(tasselBody);

    const tasselCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.043, 14, 10)), brassMat);
    tasselCap.scale.y = 0.5;
    tasselCap.position.y = -0.12;
    tasselGroup.add(tasselCap);

    const tasselBeacon = new THREE.PointLight(0xf5c518, 0.25, 1.8, 2);
    tasselBeacon.position.set(0, -0.06, 0.12);
    tasselGroup.add(tasselBeacon);

    // =========================================================================
    // 2. OFFICIAL REUSABLE CINASTAR LAMP BOY MASCOT RIG
    // =========================================================================
    const maxAnisotropy = isSoftwareGl ? 1 : renderer.capabilities.getMaxAnisotropy();
    const boy = createCinaStarLampBoyRig(disposables, isSoftwareGl, maxAnisotropy);
    boy.root.visible = false;
    scene.add(boy.root);

    // =========================================================================
    // 3. PHYSICS & SMART ON-DEMAND / AUTO-STOP RENDER LOOP
    // =========================================================================
    let cordPullStretch = 0;
    let cordPullVel = 0;
    let lampSwingZ = 0;
    let lampSwingVel = 0;
    let currentLightLevel = stateRef.current.isLit ? 1 : 0;
    let prevRigY = 0;
    let prevVelY = 0;

    let frameId = 0;
    let isLoopActive = false;
    let disposed = false;
    let prevNow = performance.now();

    const updateBeads = (chainLen: number) => {
      for (let i = 0; i < beadCount; i++) {
        beadDummy.position.set(0, -((i + 0.5) / beadCount) * chainLen, 0);
        beadDummy.updateMatrix();
        beadInstanced.setMatrixAt(i, beadDummy.matrix);
      }
      beadInstanced.instanceMatrix.needsUpdate = true;
      tasselGroup.position.y = -chainLen;
    };

    const applyLitVisuals = (level: number, nowSec: number, animateBeacon: boolean) => {
      const clamped = clamp01(level);
      lampSpot.intensity = clamped * 42;
      lampBulbPoint.intensity = clamped * 10.5;
      bulbMat.emissiveIntensity = 0.08 + clamped * 2.1;
      filamentMat.emissiveIntensity = 0.25 + clamped * 3.6;
      innerGoldShadeMat.emissiveIntensity = 0.04 + clamped * 0.85;
      beamMat.opacity = clamped * 0.22;
      floorGlowMat.opacity = clamped * 0.85;
      hemiLight.intensity = 0.18 + clamped * 0.65;
      frontFillLight.intensity = 0.08 + clamped * 0.55;
      scene.environmentIntensity = 0.22 + clamped * 0.72;
      tasselBeacon.intensity =
        clamped > 0.2 ? 0.05 : animateBeacon ? 0.24 + Math.sin(nowSec * 3.2) * 0.08 : 0.24;

      const bgVal = clamped * 0.04;
      (scene.background as THREE.Color).setRGB(bgVal * 1.15, bgVal * 0.92, bgVal * 0.35);
    };

    const setPhase = (next: LampIntroPhase) => {
      if (stateRef.current.lastPhase !== next) {
        stateRef.current.lastPhase = next;
        callbacksRef.current.onPhaseChange?.(next);
      }
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 65);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 65);
      }
    };

    const tick = () => {
      if (disposed) return;
      isLoopActive = false;

      if (document.hidden && !stateRef.current.activeAnimation) {
        return;
      }

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - prevNow) / 1000));
      prevNow = now;
      const nowSec = now / 1000;

      const st = stateRef.current;

      let targetCordStretch = 0;
      let targetSwingZ = !st.isLit && !st.activeAnimation && !isSoftwareGl ? Math.sin(nowSec * 1.1) * 0.012 : 0;
      let chainExtraStretch = 0;
      let shouldContinueLoop = true;

      if (st.activeAnimation && st.animStartTime > 0) {
        const elapsed = st.prefersReducedMotion ? 2.8 : (now - st.animStartTime) / 1000;

        boy.root.visible = true;

        if (elapsed < 0.42) {
          // Scene 2: Mascot appears cleanly beneath hanging lamp & looks up politely
          setPhase('appear');
          const p = easeOutCubic(clamp01(elapsed / 0.42));
          boy.root.position.set(0.04, 0, (1 - p) * 0.55);
          boy.bodyRig.position.y = 0;
          boy.pelvisGroup.position.y = 0.56;
          boy.torsoGroup.rotation.x = -0.05 * p;
          boy.headPivot.rotation.set(-0.56 * p, -0.06 * p, 0);
          boy.leftArm.shoulder.rotation.set(0.06, 0, -0.16);
          boy.leftArm.elbow.rotation.set(-0.16, 0, 0);
          boy.rightArm.shoulder.rotation.set(0.06, 0, 0.14);
          boy.rightArm.elbow.rotation.set(-0.18, 0, 0);
          boy.leftLeg.hip.rotation.x = 0;
          boy.leftLeg.knee.rotation.x = 0;
          boy.leftLeg.ankle.rotation.x = 0;
          boy.rightLeg.hip.rotation.x = 0;
          boy.rightLeg.knee.rotation.x = 0;
          boy.rightLeg.ankle.rotation.x = 0;
        } else if (elapsed < 0.82) {
          // Scene 3A: Natural crouch wind-up before jump
          setPhase('crouch');
          const p = easeInOutCubic(clamp01((elapsed - 0.42) / 0.4));
          boy.root.position.set(0.04, 0, 0);
          boy.pelvisGroup.position.y = 0.56 - 0.19 * p;
          boy.torsoGroup.rotation.x = 0.3 * p;
          boy.headPivot.rotation.set(-0.6 - 0.1 * p, 0, 0);
          boy.leftLeg.hip.rotation.x = -0.76 * p;
          boy.leftLeg.knee.rotation.x = 1.4 * p;
          boy.leftLeg.ankle.rotation.x = -0.6 * p;
          boy.rightLeg.hip.rotation.x = -0.76 * p;
          boy.rightLeg.knee.rotation.x = 1.4 * p;
          boy.rightLeg.ankle.rotation.x = -0.6 * p;
          boy.leftArm.shoulder.rotation.set(0.68 * p, 0, -0.24);
          boy.leftArm.elbow.rotation.set(-0.35 * p, 0, 0);
          boy.rightArm.shoulder.rotation.set(0.8 * p, 0, 0.2);
          boy.rightArm.elbow.rotation.set(-0.42 * p, 0, 0);
        } else if (elapsed < 1.38) {
          // Scene 3B: Parabolic Jump Upward & Right Hand Reaches Pull Chain
          setPhase('jump');
          const p = clamp01((elapsed - 0.82) / 0.56);
          const jumpArc = Math.sin(p * Math.PI * 0.52);
          const jumpHeight = 1.12 * easeOutCubic(jumpArc);
          boy.bodyRig.position.y = jumpHeight;
          boy.pelvisGroup.position.y = 0.56 - 0.19 * (1 - clamp01(p * 3));
          boy.torsoGroup.rotation.x = THREE.MathUtils.lerp(0.3, -0.09, easeOutCubic(p));
          boy.headPivot.rotation.set(-0.66, 0, 0);

          const tuck = clamp01((p - 0.35) / 0.65);
          boy.leftLeg.hip.rotation.x = THREE.MathUtils.lerp(0.16, -0.4, tuck);
          boy.leftLeg.knee.rotation.x = THREE.MathUtils.lerp(0.15, 0.8, tuck);
          boy.leftLeg.ankle.rotation.x = 0.24;
          boy.rightLeg.hip.rotation.x = THREE.MathUtils.lerp(0.16, -0.32, tuck);
          boy.rightLeg.knee.rotation.x = THREE.MathUtils.lerp(0.15, 0.64, tuck);
          boy.rightLeg.ankle.rotation.x = 0.24;

          const reach = easeOutCubic(clamp01(p / 0.85));
          boy.rightArm.shoulder.rotation.set(-3.0 * reach, 0, 0.08);
          boy.rightArm.elbow.rotation.set(-0.12, 0, 0);
          // Left arm flares slightly outward (-Z) so briefcase stays cleanly clear of torso/legs
          boy.leftArm.shoulder.rotation.set(-0.75 * reach, 0, -0.38);
          boy.leftArm.elbow.rotation.set(-0.28, 0, 0);
        } else if (elapsed < 1.92) {
          // Scene 4: Grab Tassel & Pull Lamp Downward with Cord Stretch
          setPhase('pull');
          const p = easeInOutCubic(clamp01((elapsed - 1.38) / 0.54));
          const pullDrop = 0.48 * p;
          boy.bodyRig.position.y = 1.12 - pullDrop;
          boy.pelvisGroup.position.y = 0.56;
          boy.torsoGroup.rotation.x = -0.08 + 0.12 * p;
          boy.headPivot.rotation.set(-0.56 + 0.14 * p, 0, 0);

          boy.rightArm.shoulder.rotation.set(-2.92 + 0.26 * p, 0, 0.06);
          boy.rightArm.elbow.rotation.set(-0.22 - 0.38 * p, 0, 0);
          boy.leftArm.shoulder.rotation.set(-0.62 + 0.28 * p, 0, -0.32);
          boy.leftArm.elbow.rotation.set(-0.28, 0, 0);

          boy.leftLeg.hip.rotation.x = -0.24 + 0.14 * p;
          boy.leftLeg.knee.rotation.x = 0.62 - 0.18 * p;
          boy.rightLeg.hip.rotation.x = -0.2 + 0.14 * p;
          boy.rightLeg.knee.rotation.x = 0.54 - 0.18 * p;

          targetCordStretch = pullDrop * 0.85;
          chainExtraStretch = pullDrop * 0.18;
          targetSwingZ = 0.065 * p;
          cordPullStretch = targetCordStretch;
          lampSwingZ = targetSwingZ;

          if (p > 0.72) {
            currentLightLevel = Math.max(currentLightLevel, (p - 0.72) * 1.4);
          }
        } else {
          // Scene 5: Lamp Ignites! Mascot lands smoothly with polite confident posture
          setPhase('ignited');
          const landRaw = clamp01((elapsed - 1.92) / 0.45);
          const landEase = easeOutCubic(landRaw);
          boy.bodyRig.position.y = THREE.MathUtils.lerp(0.64, 0, landEase);

          const impactBend = Math.sin(clamp01((elapsed - 2.18) / 0.42) * Math.PI);
          boy.pelvisGroup.position.y = 0.56 - 0.11 * impactBend;
          boy.leftLeg.hip.rotation.x = -0.42 * impactBend;
          boy.leftLeg.knee.rotation.x = 0.84 * impactBend;
          boy.leftLeg.ankle.rotation.x = -0.38 * impactBend;
          boy.rightLeg.hip.rotation.x = -0.42 * impactBend;
          boy.rightLeg.knee.rotation.x = 0.84 * impactBend;
          boy.rightLeg.ankle.rotation.x = -0.38 * impactBend;

          boy.torsoGroup.rotation.x = 0.1 * impactBend;
          boy.headPivot.rotation.set(
            THREE.MathUtils.lerp(-0.4, -0.14, landEase),
            Math.sin(landEase * Math.PI * 0.5) * 0.06,
            0,
          );
          boy.mouthMesh.scale.set(1.12, 0.72, 1);

          boy.rightArm.shoulder.rotation.set(THREE.MathUtils.lerp(-2.4, 0.06, landEase), 0, 0.14);
          boy.rightArm.elbow.rotation.set(-0.18, 0, 0);
          boy.leftArm.shoulder.rotation.set(THREE.MathUtils.lerp(-0.34, 0.05, landEase), 0, -0.16);
          boy.leftArm.elbow.rotation.set(-0.14, 0, 0);

          const cordForce = -110 * cordPullStretch;
          cordPullVel = (cordPullVel + cordForce * dt) * Math.exp(-9 * dt);
          cordPullStretch = Math.max(0, cordPullStretch + cordPullVel * dt);

          const swingForce = -28 * lampSwingZ;
          lampSwingVel = (lampSwingVel + swingForce * dt) * Math.exp(-3.4 * dt);
          lampSwingZ += lampSwingVel * dt;

          currentLightLevel = THREE.MathUtils.damp(currentLightLevel, 1, 7.5, dt);

          if (elapsed >= 2.72 && !st.completedNotified) {
            st.completedNotified = true;
            setPhase('revealed');
            callbacksRef.current.onAnimationComplete?.();
          }
        }
      } else {
        // Idle (pre-click dark screen) OR Already Revealed static state
        boy.root.visible = st.isLit;
        if (st.isLit) {
          boy.resetPose();
          currentLightLevel = THREE.MathUtils.damp(currentLightLevel, 1, 9, dt);
        } else {
          currentLightLevel = THREE.MathUtils.damp(currentLightLevel, 0, 10, dt);
        }

        const cordForce = -90 * cordPullStretch;
        cordPullVel = (cordPullVel + cordForce * dt) * Math.exp(-8 * dt);
        cordPullStretch = Math.max(0, cordPullStretch + cordPullVel * dt);
        lampSwingZ = THREE.MathUtils.damp(lampSwingZ, targetSwingZ, 5, dt);

        // Stop background RAF completely once revealed & settled (saving CPU/GPU on login screen!)
        const settledAfterReveal =
          st.isLit &&
          Math.abs(cordPullStretch) < 0.0005 &&
          Math.abs(lampSwingZ) < 0.0008 &&
          Math.abs(lampSwingVel) < 0.002 &&
          currentLightLevel > 0.996;
        const settledSoftwareIdle =
          isSoftwareGl &&
          !st.isLit &&
          Math.abs(cordPullStretch) < 0.0005 &&
          currentLightLevel < 0.004;

        if (settledAfterReveal || settledSoftwareIdle) {
          currentLightLevel = st.isLit ? 1 : 0;
          cordPullStretch = 0;
          lampSwingZ = 0;
          shouldContinueLoop = false;
        }
      }

      // Compute instantaneous vertical acceleration for crisp tie & briefcase secondary motion
      const currentRigY = boy.bodyRig.position.y + (boy.pelvisGroup.position.y - 0.56);
      const velY = (currentRigY - prevRigY) / dt;
      const accelY = THREE.MathUtils.clamp((velY - prevVelY) / dt, -26, 26);
      prevRigY = currentRigY;
      prevVelY = velY;

      if (boy.root.visible) {
        boy.updateSecondaryMotion(dt, accelY, boy.torsoGroup.rotation.x);
      }

      const activeCordLen = baseCordLength + cordPullStretch;
      suspensionCord.scale.y = activeCordLen;
      lampHeadGroup.position.y = -activeCordLen;
      lampCeilingPivot.rotation.z = lampSwingZ;

      const activeChainLen = baseChainLength + chainExtraStretch;
      chainWire.scale.y = activeChainLen;
      updateBeads(activeChainLen);

      lampHeadGroup.updateMatrixWorld(true);
      _vec3.set(0, -0.44, 0).applyMatrix4(lampHeadGroup.matrixWorld);
      lampSpot.position.copy(_vec3);
      lampBulbPoint.position.copy(_vec3);

      applyLitVisuals(currentLightLevel, nowSec, !st.isLit && !isSoftwareGl);

      renderer.render(scene, camera);

      if (!shouldContinueLoop) {
        return;
      }

      isLoopActive = true;
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const scheduleFrame = () => {
      if (disposed || isLoopActive) return;
      prevNow = performance.now();
      isLoopActive = true;
      frameId = requestAnimationFrame(tick);
    };

    wakeRenderRef.current = scheduleFrame;

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      updateCameraForAspect(w, h);
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      if (!isLoopActive) {
        renderer.render(scene, camera);
      }
    };

    const handleVisibility = () => {
      if (!document.hidden) {
        scheduleFrame();
      }
    };

    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibility);

    if (!isSoftwareGl) {
      try {
        renderer.compile(scene, camera);
      } catch {
        // ignore shader pre-warm errors
      }
    }
    tick();

    return () => {
      disposed = true;
      wakeRenderRef.current = null;
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      disposables.forEach((d) => {
        try {
          d.dispose();
        } catch {
          // ignore
        }
      });
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [webglAvailable]);

  // Lightweight 2D SVG Fallback if WebGL is unavailable
  if (!webglAvailable) {
    const p = fallbackElapsed;
    const isPulling = activeAnimation && p >= 1.2 && p < 1.85;
    const isJumped = activeAnimation && p >= 0.7 && p < 1.9;
    const lampDrop = isPulling ? 34 : 0;
    const boyY = isJumped ? (isPulling ? -68 : -84) : 0;
    const litNow = isLit || (activeAnimation && p >= 1.85);

    return (
      <div className="absolute inset-0 bg-black flex items-center justify-center overflow-hidden pointer-events-none">
        <div className="relative w-full max-w-md h-full max-h-[82vh]">
          <svg viewBox="0 0 320 460" className="w-full h-full" aria-hidden="true">
            <defs>
              <radialGradient id="fbGlow" cx="50%" cy="35%" r="55%">
                <stop offset="0%" stopColor="#F5C518" stopOpacity={litNow ? 0.55 : 0.08} />
                <stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="320" height="460" fill="url(#fbGlow)" />
            {/* Hanging Lamp */}
            <g transform={`translate(0, ${lampDrop})`}>
              <line x1="160" y1="0" x2="160" y2="115" stroke="#3F3F46" strokeWidth="3" />
              <rect x="150" y="108" width="20" height="14" rx="3" fill="#D4AF37" />
              <path d="M144 122 L176 122 L208 164 L112 164 Z" fill="#18181B" stroke="#F5C518" strokeOpacity="0.45" />
              <circle cx="160" cy="166" r="10" fill={litNow ? '#FFF3B0' : '#3F3F46'} />
              <line x1="184" y1="162" x2="184" y2="215" stroke="#D4AF37" strokeWidth="2" strokeDasharray="3 3" />
              <circle cx="184" cy="220" r="6" fill="#F5C518" />
            </g>
          </svg>
          {(activeAnimation || litNow) && (
            <div
              className="absolute left-1/2 -translate-x-1/2 transition-transform duration-200"
              style={{
                bottom: '12%',
                transform: `translate(-50%, ${boyY}px)`,
              }}
            >
              <CinaStarMascotSvg size={112} pose={isJumped ? 'reach' : 'polite'} />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
};
