import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type LampIntroPhase =
  | 'idle'
  | 'appear'
  | 'crouch'
  | 'jump'
  | 'pull'
  | 'ignited'
  | 'revealed';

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

  const stateRef = useRef({
    activeAnimation,
    isLit,
    prefersReducedMotion,
    animStartTime: 0,
    completedNotified: false,
    lastPhase: 'idle' as LampIntroPhase,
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
  }, [activeAnimation, isLit, prefersReducedMotion]);

  // 2D Lightweight Canvas/SVG Fallback loop if WebGL is unavailable
  useEffect(() => {
    if (webglAvailable) return;
    if (!activeAnimation) return;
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

  // Primary Three.js WebGL Scene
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
    renderer.toneMappingExposure = 1.15;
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
    scene.fog = new THREE.FogExp2(0x000000, 0.045);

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

    // Subtle Darkness Lighting so ONLY the hanging lamp silhouette is visible before ignition
    const hemiLight = new THREE.HemisphereLight(0x283244, 0x050507, 0.18);
    scene.add(hemiLight);

    const lampSilhouetteRim = new THREE.DirectionalLight(0xc2a355, 0.42);
    lampSilhouetteRim.position.set(1.8, 4.5, 2.2);
    scene.add(lampSilhouetteRim);

    const frontFillLight = new THREE.DirectionalLight(0xffe9a6, 0.08);
    frontFillLight.position.set(-1.5, 2.5, 3.5);
    scene.add(frontFillLight);

    // Primary Lamp Lights (dark before ignition, blazing warm gold after pull)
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

    // Ground Stage Floor (pure black until illuminated)
    const floorMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0d0d11,
        roughness: 0.78,
        metalness: 0.08,
      }),
    );
    const floorMesh = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(14, 48)), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = !isSoftwareGl;
    scene.add(floorMesh);

    // Soft radial golden floor glow disc (revealed when lit)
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
    // 1. REALISTIC HANGING LAMP ASSEMBLY (10+ composite parts, ceiling pivot)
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

    // Ceiling mount canopy
    const canopy = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.07, 24)), darkMetalMat);
    canopy.position.y = -0.035;
    lampCeilingPivot.add(canopy);

    // Suspension cord (pivoted at top so y-scale stretches smoothly during pull)
    const baseCordLength = 1.05;
    const cordGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 1, 12));
    cordGeo.translate(0, -0.5, 0);
    const suspensionCord = new THREE.Mesh(cordGeo, cordMat);
    suspensionCord.scale.y = baseCordLength;
    lampCeilingPivot.add(suspensionCord);

    // Moving Lamp Head Group (hangs from bottom of cord)
    const lampHeadGroup = new THREE.Group();
    lampHeadGroup.position.y = -baseCordLength;
    lampCeilingPivot.add(lampHeadGroup);

    // Knurled brass socket collar + ring
    const socketCollar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.058, 0.068, 0.14, 24)), brassMat);
    socketCollar.position.y = -0.07;
    lampHeadGroup.add(socketCollar);

    const brassTrimRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.072, 0.012, 12, 24)), brassMat);
    brassTrimRing.rotation.x = Math.PI / 2;
    brassTrimRing.position.y = -0.14;
    lampHeadGroup.add(brassTrimRing);

    // Sculpted Lathe Pendant Lampshade (outer shell + warm reflective inner shell)
    const shadePoints = [
      new THREE.Vector2(0.068, 0.0),
      new THREE.Vector2(0.11, -0.04),
      new THREE.Vector2(0.24, -0.16),
      new THREE.Vector2(0.36, -0.28),
      new THREE.Vector2(0.39, -0.32),
      new THREE.Vector2(0.375, -0.335),
    ];
    const outerShadeGeo = trackGeo(new THREE.LatheGeometry(shadePoints, 36));
    const outerShade = new THREE.Mesh(outerShadeGeo, darkMetalMat);
    outerShade.position.y = -0.13;
    outerShade.castShadow = !isSoftwareGl;
    lampHeadGroup.add(outerShade);

    const innerShade = new THREE.Mesh(outerShadeGeo, innerGoldShadeMat);
    innerShade.position.y = -0.132;
    innerShade.scale.set(0.97, 0.99, 0.97);
    lampHeadGroup.add(innerShade);

    // Gold shade rim accent
    const shadeRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.382, 0.011, 12, 36)), brassMat);
    shadeRim.rotation.x = Math.PI / 2;
    shadeRim.position.y = -0.458;
    lampHeadGroup.add(shadeRim);

    // Edison Bulb & Filament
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
    const bulbMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.082, 24, 20)), bulbMat);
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
    const filament = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.028, 0.006, 8, 20)), filamentMat);
    filament.position.y = -0.44;
    lampHeadGroup.add(filament);

    // Volumetric Cone Beam under shade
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
    const beamGeo = trackGeo(new THREE.ConeGeometry(1.72, 2.75, 36, 1, true));
    beamGeo.translate(0, -1.375, 0);
    const beamCone = new THREE.Mesh(beamGeo, beamMat);
    beamCone.position.y = -0.42;
    lampHeadGroup.add(beamCone);

    // Pull-chain assembly hanging slightly right of bulb (x = 0.2)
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

    // Weighted brass tassel at bottom of chain
    const tasselGroup = new THREE.Group();
    tasselGroup.position.y = -baseChainLength;
    chainGroup.add(tasselGroup);

    const tasselRing = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.026, 14, 14)), brassMat);
    tasselGroup.add(tasselRing);

    const tasselBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.022, 0.044, 0.11, 18)), brassMat);
    tasselBody.position.y = -0.065;
    tasselGroup.add(tasselBody);

    const tasselCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.043, 16, 12)), brassMat);
    tasselCap.scale.y = 0.5;
    tasselCap.position.y = -0.12;
    tasselGroup.add(tasselCap);

    // Subtle idle halo around tassel so user sees the pull mechanism in the dark
    const tasselBeacon = new THREE.PointLight(0xf5c518, 0.25, 1.8, 2);
    tasselBeacon.position.set(0, -0.06, 0.12);
    tasselGroup.add(tasselBeacon);

    // =========================================================================
    // 2. ARTICULATED 3D HUMAN BOY CHARACTER (16+ composite parts, bottom-center y=0)
    // =========================================================================
    const boyRoot = new THREE.Group();
    boyRoot.position.set(0.05, 0, 0);
    boyRoot.visible = false;
    scene.add(boyRoot);

    const skinMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf1bfa0,
        roughness: 0.62,
        metalness: 0.02,
      }),
    );
    const hairMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e1612,
        roughness: 0.78,
        metalness: 0.04,
      }),
    );
    const jacketMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd99b1e,
        roughness: 0.64,
        metalness: 0.06,
      }),
    );
    const innerShirtMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e2430,
        roughness: 0.72,
      }),
    );
    const pantsMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x222d42,
        roughness: 0.76,
      }),
    );
    const shoeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4f4f6,
        roughness: 0.48,
        metalness: 0.05,
      }),
    );
    const shoeAccentMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf5c518,
        roughness: 0.45,
      }),
    );
    const eyeWhiteMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 }),
    );
    const eyeIrisMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1b1510, roughness: 0.15 }),
    );

    // Soft contact shadow under the boy's shoes
    const contactShadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );
    const contactShadow = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.26, 24)), contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.012;
    boyRoot.add(contactShadow);

    // Pelvis / Hips Pivot (at standing hip height y = 0.58)
    const boyBodyRig = new THREE.Group();
    boyRoot.add(boyBodyRig);

    const pelvisGroup = new THREE.Group();
    pelvisGroup.position.set(0, 0.56, 0);
    boyBodyRig.add(pelvisGroup);

    const pelvisMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.145, 0.135, 0.13, 18)), pantsMat);
    pelvisMesh.scale.set(1.05, 1, 0.78);
    pelvisMesh.castShadow = !isSoftwareGl;
    pelvisGroup.add(pelvisMesh);

    // Torso / Jacket Pivot
    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 0.06, 0);
    pelvisGroup.add(torsoGroup);

    const torsoMesh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.145, 0.24, 8, 18)), jacketMat);
    torsoMesh.scale.set(1.02, 1, 0.76);
    torsoMesh.position.y = 0.2;
    torsoMesh.castShadow = !isSoftwareGl;
    torsoGroup.add(torsoMesh);

    // Inner T-shirt front strip & hoodie collar
    const shirtFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.26, 0.03)), innerShirtMat);
    shirtFront.position.set(0, 0.21, 0.102);
    torsoGroup.add(shirtFront);

    const collarTorus = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.095, 0.026, 10, 22)), jacketMat);
    collarTorus.rotation.x = Math.PI / 2;
    collarTorus.position.set(0, 0.37, 0);
    torsoGroup.add(collarTorus);

    // Neck + Head Pivot
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.41, 0);
    torsoGroup.add(headPivot);

    const neckMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.048, 0.056, 0.09, 14)), skinMat);
    neckMesh.position.y = 0.035;
    headPivot.add(neckMesh);

    const headSphere = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.175, 24, 20)), skinMat);
    headSphere.scale.set(0.95, 1.04, 0.98);
    headSphere.position.y = 0.2;
    headSphere.castShadow = !isSoftwareGl;
    headPivot.add(headSphere);

    // Ears & Nose
    const earGeo = trackGeo(new THREE.SphereGeometry(0.038, 12, 12));
    const earL = new THREE.Mesh(earGeo, skinMat);
    earL.scale.set(0.55, 1, 0.8);
    earL.position.set(-0.165, 0.19, 0);
    const earR = earL.clone();
    earR.position.x = 0.165;
    headPivot.add(earL, earR);

    const noseMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.024, 10, 10)), skinMat);
    noseMesh.position.set(0, 0.185, 0.17);
    headPivot.add(noseMesh);

    // Hair Cap + Tousled Front Fringe
    const hairCap = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.184, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.58)),
      hairMat,
    );
    hairCap.position.set(0, 0.215, -0.01);
    hairCap.rotation.x = -0.18;
    hairCap.castShadow = !isSoftwareGl;
    headPivot.add(hairCap);

    const fringeGeo = trackGeo(new THREE.ConeGeometry(0.045, 0.11, 10));
    [-0.075, -0.02, 0.045, 0.095].forEach((fx, i) => {
      const tuft = new THREE.Mesh(fringeGeo, hairMat);
      tuft.position.set(fx, 0.34 - (i % 2) * 0.015, 0.125);
      tuft.rotation.set(1.15, 0, (i - 1.5) * 0.18);
      headPivot.add(tuft);
    });

    // Eyes, Pupils & Eyebrows
    const scleraGeo = trackGeo(new THREE.SphereGeometry(0.03, 12, 12));
    const pupilGeo = trackGeo(new THREE.SphereGeometry(0.016, 10, 10));
    const browGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.013, 0.015));

    const eyeL = new THREE.Mesh(scleraGeo, eyeWhiteMat);
    eyeL.scale.set(0.95, 1.15, 0.55);
    eyeL.position.set(-0.062, 0.215, 0.155);
    const pupilL = new THREE.Mesh(pupilGeo, eyeIrisMat);
    pupilL.position.set(0, 0.002, 0.016);
    eyeL.add(pupilL);

    const eyeR = eyeL.clone();
    eyeR.position.x = 0.062;

    const browL = new THREE.Mesh(browGeo, hairMat);
    browL.position.set(-0.062, 0.258, 0.16);
    const browR = new THREE.Mesh(browGeo, hairMat);
    browR.position.set(0.062, 0.258, 0.16);

    // Smile arc
    const mouthMesh = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.032, 0.007, 8, 16, Math.PI)),
      hairMat,
    );
    mouthMesh.position.set(0, 0.145, 0.155);
    mouthMesh.rotation.z = Math.PI;
    mouthMesh.scale.set(1, 0.65, 1);

    headPivot.add(eyeL, eyeR, browL, browR, mouthMesh);

    // Articulated Arms Factory
    const buildArm = (side: -1 | 1) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.185, 0.34, 0);
      torsoGroup.add(shoulder);

      const upperArm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.044, 0.16, 6, 12)), jacketMat);
      upperArm.position.y = -0.1;
      upperArm.castShadow = !isSoftwareGl;
      shoulder.add(upperArm);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.21, 0);
      shoulder.add(elbow);

      const forearm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.036, 0.14, 6, 12)), jacketMat);
      forearm.position.y = -0.09;
      forearm.castShadow = !isSoftwareGl;
      elbow.add(forearm);

      const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.042, 12, 12)), skinMat);
      hand.scale.set(0.9, 1.15, 0.8);
      hand.position.y = -0.195;
      elbow.add(hand);

      return { shoulder, elbow, hand };
    };

    const leftArm = buildArm(-1);
    const rightArm = buildArm(1);

    // Articulated Legs Factory
    const buildLeg = (side: -1 | 1) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.082, -0.04, 0);
      pelvisGroup.add(hip);

      const thigh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.056, 0.17, 6, 14)), pantsMat);
      thigh.position.y = -0.11;
      thigh.castShadow = !isSoftwareGl;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(0, -0.23, 0);
      hip.add(knee);

      const calf = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.046, 0.16, 6, 14)), pantsMat);
      calf.position.y = -0.11;
      calf.castShadow = !isSoftwareGl;
      knee.add(calf);

      const ankle = new THREE.Group();
      ankle.position.set(0, -0.24, 0);
      knee.add(ankle);

      const shoeUpper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.095, 0.068, 0.17)), shoeMat);
      shoeUpper.position.set(0, -0.015, 0.03);
      shoeUpper.castShadow = !isSoftwareGl;
      ankle.add(shoeUpper);

      const shoeSole = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.022, 0.18)), shoeAccentMat);
      shoeSole.position.set(0, -0.052, 0.03);
      ankle.add(shoeSole);

      return { hip, knee, ankle };
    };

    const leftLeg = buildLeg(-1);
    const rightLeg = buildLeg(1);

    // =========================================================================
    // 3. PHYSICS & ANIMATION LOOP (With Software-WebGL Pacing)
    // =========================================================================
    let cordPullStretch = 0;
    let cordPullVel = 0;
    let lampSwingZ = 0;
    let lampSwingVel = 0;
    let currentLightLevel = isLit ? 1 : 0;

    let frameId = 0;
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

    const applyLitVisuals = (level: number, nowSec: number) => {
      const clamped = clamp01(level);
      lampSpot.intensity = clamped * 44;
      lampBulbPoint.intensity = clamped * 11;
      bulbMat.emissiveIntensity = 0.08 + clamped * 2.2;
      filamentMat.emissiveIntensity = 0.25 + clamped * 3.8;
      innerGoldShadeMat.emissiveIntensity = 0.04 + clamped * 0.85;
      beamMat.opacity = clamped * 0.23;
      floorGlowMat.opacity = clamped * 0.85;
      hemiLight.intensity = 0.18 + clamped * 0.65;
      frontFillLight.intensity = 0.08 + clamped * 0.55;
      scene.environmentIntensity = 0.22 + clamped * 0.72;
      tasselBeacon.intensity = clamped > 0.2 ? 0.05 : 0.24 + Math.sin(nowSec * 3.2) * 0.1;

      const bgVal = clamped * 0.04;
      (scene.background as THREE.Color).setRGB(bgVal * 1.15, bgVal * 0.92, bgVal * 0.35);
    };

    const setPhase = (next: LampIntroPhase) => {
      if (stateRef.current.lastPhase !== next) {
        stateRef.current.lastPhase = next;
        callbacksRef.current.onPhaseChange?.(next);
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - prevNow) / 1000));
      prevNow = now;
      const nowSec = now / 1000;

      const st = stateRef.current;

      // Default subtle idle sway on lamp
      let targetCordStretch = 0;
      let targetSwingZ = Math.sin(nowSec * 1.2) * 0.015;
      let chainExtraStretch = 0;

      if (st.activeAnimation && st.animStartTime > 0) {
        const elapsed = st.prefersReducedMotion
          ? 2.6
          : (now - st.animStartTime) / 1000;

        boyRoot.visible = true;

        // Timeline (total ~2.65s until reveal callback, smooth & punchy)
        if (elapsed < 0.42) {
          // 1. Appear & Look Up
          setPhase('appear');
          const p = easeOutCubic(clamp01(elapsed / 0.42));
          boyRoot.position.set(0.05, 0, (1 - p) * 0.55);
          pelvisGroup.position.y = 0.56;
          torsoGroup.rotation.x = -0.06 * p;
          headPivot.rotation.x = -0.58 * p;
          headPivot.rotation.y = -0.08 * p;
          browL.position.y = 0.258 + 0.012 * p;
          browR.position.y = 0.258 + 0.012 * p;
          leftArm.shoulder.rotation.set(0.08, 0, -0.14);
          leftArm.elbow.rotation.set(-0.22, 0, 0);
          rightArm.shoulder.rotation.set(0.08, 0, 0.14);
          rightArm.elbow.rotation.set(-0.22, 0, 0);
          leftLeg.hip.rotation.x = 0;
          leftLeg.knee.rotation.x = 0;
          rightLeg.hip.rotation.x = 0;
          rightLeg.knee.rotation.x = 0;
        } else if (elapsed < 0.82) {
          // 2. Crouch & Wind-up to Jump
          setPhase('crouch');
          const p = easeInOutCubic(clamp01((elapsed - 0.42) / 0.4));
          boyRoot.position.set(0.05, 0, 0);
          pelvisGroup.position.y = 0.56 - 0.19 * p;
          torsoGroup.rotation.x = 0.34 * p;
          headPivot.rotation.x = -0.62 - 0.12 * p;
          leftLeg.hip.rotation.x = -0.78 * p;
          leftLeg.knee.rotation.x = 1.42 * p;
          leftLeg.ankle.rotation.x = -0.62 * p;
          rightLeg.hip.rotation.x = -0.78 * p;
          rightLeg.knee.rotation.x = 1.42 * p;
          rightLeg.ankle.rotation.x = -0.62 * p;
          leftArm.shoulder.rotation.set(0.85 * p, 0, -0.22);
          leftArm.elbow.rotation.set(-0.45 * p, 0, 0);
          rightArm.shoulder.rotation.set(0.85 * p, 0, 0.22);
          rightArm.elbow.rotation.set(-0.45 * p, 0, 0);
        } else if (elapsed < 1.38) {
          // 3. Jump Upward & Reach Tassel
          setPhase('jump');
          const p = clamp01((elapsed - 0.82) / 0.56);
          const jumpArc = Math.sin(p * Math.PI * 0.52); // rises cleanly to apex at hand-grab height
          const jumpHeight = 1.12 * easeOutCubic(jumpArc);
          boyBodyRig.position.y = jumpHeight;
          pelvisGroup.position.y = 0.56 - 0.19 * (1 - clamp01(p * 3));
          torsoGroup.rotation.x = THREE.MathUtils.lerp(0.34, -0.1, easeOutCubic(p));
          headPivot.rotation.x = -0.68;

          // Legs extend at launch then tuck lightly at apex
          const tuck = clamp01((p - 0.35) / 0.65);
          leftLeg.hip.rotation.x = THREE.MathUtils.lerp(0.18, -0.42, tuck);
          leftLeg.knee.rotation.x = THREE.MathUtils.lerp(0.15, 0.82, tuck);
          leftLeg.ankle.rotation.x = 0.25;
          rightLeg.hip.rotation.x = THREE.MathUtils.lerp(0.18, -0.32, tuck);
          rightLeg.knee.rotation.x = THREE.MathUtils.lerp(0.15, 0.65, tuck);
          rightLeg.ankle.rotation.x = 0.25;

          // Right arm reaches straight up toward tassel (x = 0.18)
          const reach = easeOutCubic(clamp01(p / 0.85));
          rightArm.shoulder.rotation.set(-3.02 * reach, 0, 0.08);
          rightArm.elbow.rotation.set(-0.12, 0, 0);
          leftArm.shoulder.rotation.set(-1.35 * reach, 0, -0.48);
          leftArm.elbow.rotation.set(-0.4, 0, 0);
        } else if (elapsed < 1.92) {
          // 4. Grab Tassel & Pull Lamp Downward!
          setPhase('pull');
          const p = easeInOutCubic(clamp01((elapsed - 1.38) / 0.54));
          const pullDrop = 0.48 * p;
          boyBodyRig.position.y = 1.12 - pullDrop;
          pelvisGroup.position.y = 0.56;
          torsoGroup.rotation.x = -0.08 + 0.14 * p;
          headPivot.rotation.x = -0.58 + 0.15 * p;

          // Right hand locked on tassel pulling down
          rightArm.shoulder.rotation.set(-2.95 + 0.28 * p, 0, 0.06);
          rightArm.elbow.rotation.set(-0.22 - 0.38 * p, 0, 0);
          leftArm.shoulder.rotation.set(-1.1 + 0.4 * p, 0, -0.36);
          leftArm.elbow.rotation.set(-0.45, 0, 0);

          // Legs hanging during pull
          leftLeg.hip.rotation.x = -0.25 + 0.15 * p;
          leftLeg.knee.rotation.x = 0.65 - 0.2 * p;
          rightLeg.hip.rotation.x = -0.2 + 0.15 * p;
          rightLeg.knee.rotation.x = 0.55 - 0.2 * p;

          // Lamp stretches downward + slight pull tilt!
          targetCordStretch = pullDrop * 0.85;
          chainExtraStretch = pullDrop * 0.18;
          targetSwingZ = 0.065 * p;
          cordPullStretch = targetCordStretch;
          lampSwingZ = targetSwingZ;

          // Pre-ignition warm filament flicker just before latch
          if (p > 0.72) {
            currentLightLevel = Math.max(currentLightLevel, (p - 0.72) * 1.4);
          }
        } else {
          // 5. Lamp Switches ON! Boy Lands & Smiles; Light Spreads!
          setPhase('ignited');
          const landRaw = clamp01((elapsed - 1.92) / 0.45);
          const landEase = easeOutCubic(landRaw);
          boyBodyRig.position.y = THREE.MathUtils.lerp(0.64, 0, landEase);

          // Cushioned landing knee bend then stand tall
          const impactBend = Math.sin(clamp01((elapsed - 2.18) / 0.42) * Math.PI);
          pelvisGroup.position.y = 0.56 - 0.12 * impactBend;
          leftLeg.hip.rotation.x = -0.45 * impactBend;
          leftLeg.knee.rotation.x = 0.88 * impactBend;
          leftLeg.ankle.rotation.x = -0.4 * impactBend;
          rightLeg.hip.rotation.x = -0.45 * impactBend;
          rightLeg.knee.rotation.x = 0.88 * impactBend;
          rightLeg.ankle.rotation.x = -0.4 * impactBend;

          torsoGroup.rotation.x = 0.12 * impactBend;
          headPivot.rotation.x = THREE.MathUtils.lerp(-0.42, -0.15, landEase);
          headPivot.rotation.y = Math.sin(landEase * Math.PI * 0.5) * 0.08;
          mouthMesh.scale.set(1.25, 0.95, 1);

          // Arms relax down cleanly
          rightArm.shoulder.rotation.set(THREE.MathUtils.lerp(-2.4, 0.1, landEase), 0, 0.18);
          rightArm.elbow.rotation.set(-0.22, 0, 0);
          leftArm.shoulder.rotation.set(THREE.MathUtils.lerp(-0.7, 0.08, landEase), 0, -0.18);
          leftArm.elbow.rotation.set(-0.22, 0, 0);

          // Spring lamp back up with gentle damped swing
          const cordForce = -110 * (cordPullStretch - 0);
          cordPullVel = (cordPullVel + cordForce * dt) * Math.exp(-9 * dt);
          cordPullStretch = Math.max(0, cordPullStretch + cordPullVel * dt);

          const swingForce = -28 * lampSwingZ;
          lampSwingVel = (lampSwingVel + swingForce * dt) * Math.exp(-3.2 * dt);
          lampSwingZ += lampSwingVel * dt;

          // Ignite golden illumination smoothly!
          currentLightLevel = THREE.MathUtils.damp(currentLightLevel, 1, 7.5, dt);

          if (elapsed >= 2.72 && !st.completedNotified) {
            st.completedNotified = true;
            setPhase('revealed');
            callbacksRef.current.onAnimationComplete?.();
          }
        }
      } else {
        // Idle / Pre-click or already-lit static state
        boyRoot.visible = st.isLit;
        if (st.isLit) {
          boyBodyRig.position.y = 0;
          pelvisGroup.position.y = 0.56;
          torsoGroup.rotation.x = 0;
          headPivot.rotation.x = -0.15;
          rightArm.shoulder.rotation.set(0.1, 0, 0.16);
          leftArm.shoulder.rotation.set(0.08, 0, -0.16);
          leftLeg.hip.rotation.x = 0;
          leftLeg.knee.rotation.x = 0;
          rightLeg.hip.rotation.x = 0;
          rightLeg.knee.rotation.x = 0;
          currentLightLevel = THREE.MathUtils.damp(currentLightLevel, 1, 8, dt);
        } else {
          currentLightLevel = THREE.MathUtils.damp(currentLightLevel, 0, 10, dt);
        }

        const cordForce = -90 * cordPullStretch;
        cordPullVel = (cordPullVel + cordForce * dt) * Math.exp(-8 * dt);
        cordPullStretch = Math.max(0, cordPullStretch + cordPullVel * dt);
        lampSwingZ = THREE.MathUtils.damp(lampSwingZ, targetSwingZ, 5, dt);
      }

      // Apply cord length, lamp head position, chain beads, and lamp swing
      const activeCordLen = baseCordLength + cordPullStretch;
      suspensionCord.scale.y = activeCordLen;
      lampHeadGroup.position.y = -activeCordLen;
      lampCeilingPivot.rotation.z = lampSwingZ;

      const activeChainLen = baseChainLength + chainExtraStretch;
      chainWire.scale.y = activeChainLen;
      updateBeads(activeChainLen);

      // Keep spotlight/point light synced with moving bulb world position
      lampHeadGroup.updateMatrixWorld(true);
      _vec3.set(0, -0.44, 0).applyMatrix4(lampHeadGroup.matrixWorld);
      lampSpot.position.copy(_vec3);
      lampBulbPoint.position.copy(_vec3);

      applyLitVisuals(currentLightLevel, nowSec);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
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

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      updateCameraForAspect(w, h);
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    };

    window.addEventListener('resize', handleResize);
    if (!isSoftwareGl) {
      try {
        renderer.compile(scene, camera);
      } catch {
        // ignore shader pre-warm failures
      }
    }
    tick();

    return () => {
      disposed = true;
      window.removeEventListener('resize', handleResize);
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

  // Lightweight 2D SVG Fallback if WebGL is unavailable on very old devices
  if (!webglAvailable) {
    const p = fallbackElapsed;
    const isPulling = activeAnimation && p >= 1.2 && p < 1.85;
    const isJumped = activeAnimation && p >= 0.7 && p < 1.9;
    const lampDrop = isPulling ? 34 : 0;
    const boyY = isJumped ? (isPulling ? -68 : -84) : 0;
    const litNow = isLit || (activeAnimation && p >= 1.85);

    return (
      <div className="absolute inset-0 bg-black flex items-center justify-center overflow-hidden pointer-events-none">
        <svg viewBox="0 0 320 460" className="w-full max-w-md h-full max-h-[82vh]" aria-hidden="true">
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
          {/* Stylized Boy Silhouette/Figure */}
          {(activeAnimation || litNow) && (
            <g transform={`translate(168, ${365 + boyY})`}>
              <circle cx="0" cy="-46" r="14" fill="#F1BFA0" />
              <path d="M-14 -50 Q0 -66 14 -50 Z" fill="#1E1612" />
              <rect x="-12" y="-32" width="24" height="32" rx="6" fill="#D99B1E" />
              <line x1="12" y1="-26" x2="16" y2={isJumped ? -68 : -6} stroke="#D99B1E" strokeWidth="6" strokeLinecap="round" />
              <line x1="-12" y1="-26" x2="-20" y2="-6" stroke="#D99B1E" strokeWidth="6" strokeLinecap="round" />
              <line x1="-6" y1="0" x2="-8" y2="28" stroke="#222D42" strokeWidth="7" strokeLinecap="round" />
              <line x1="6" y1="0" x2="8" y2="28" stroke="#222D42" strokeWidth="7" strokeLinecap="round" />
            </g>
          )}
        </svg>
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
