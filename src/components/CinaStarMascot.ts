import * as THREE from 'three';

export interface MascotLimbArm {
  shoulder: THREE.Group;
  elbow: THREE.Group;
  hand: THREE.Mesh;
}

export interface MascotLimbLeg {
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
}

export interface CinaStarLampBoyRig {
  root: THREE.Group;
  bodyRig: THREE.Group;
  pelvisGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headPivot: THREE.Group;
  tiePivot: THREE.Group;
  bagPivot: THREE.Group;
  mouthMesh: THREE.Mesh;
  leftArm: MascotLimbArm;
  rightArm: MascotLimbArm;
  leftLeg: MascotLimbLeg;
  rightLeg: MascotLimbLeg;
  resetPose: () => void;
  updateSecondaryMotion: (dt: number, accelY: number, forwardTilt: number) => void;
}

function createPatchCanvasTexture(
  width: number,
  height: number,
  squares: Array<{ x: number; y: number; w: number; h: number }>,
  maxAnisotropy: number,
  disposables: Array<{ dispose: () => void }>,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Crisp pure white satin base
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    for (const sq of squares) {
      // Subtle warm gold shadow rim for crisp 3D depth
      ctx.fillStyle = '#DFAA08';
      ctx.fillRect(sq.x - 1, sq.y - 1, sq.w + 2, sq.h + 2);
      // Official CinaStar yellow square patch
      ctx.fillStyle = '#F5C518';
      ctx.fillRect(sq.x, sq.y, sq.w, sq.h);
      // Subtle inner satin catchlight
      ctx.fillStyle = '#FFD94A';
      ctx.fillRect(sq.x + 2, sq.y + 2, Math.max(2, sq.w * 0.28), Math.max(2, sq.h * 0.28));
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(4, Math.max(1, maxAnisotropy));
  texture.needsUpdate = true;
  disposables.push(texture);
  return texture;
}

/**
 * Reusable Official CinaStar 3D Lamp Boy Mascot:
 * - Smooth pure white spherical head & white humanoid body/limbs/hands/feet
 * - Consistent small yellow (#F5C518) square patches distributed cleanly on head & body
 * - Formal black necktie with secondary spring physics
 * - Small black-and-yellow professional briefcase held securely in left hand with damped swing
 */
export function createCinaStarLampBoyRig(
  disposables: Array<{ dispose: () => void }>,
  isSoftwareGl: boolean,
  maxAnisotropy = 1,
): CinaStarLampBoyRig {
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // Equirectangular head UV (SphereGeometry UV: u wraps around Y, front +Z is u=0.25 or u=0.75 depending on phiStart).
  // Setting phiStart = -Math.PI/2 aligns u=0.5 squarely at +Z front face, so keeping u=[0.39..0.61], v=[0.34..0.64] clear guarantees
  // the polite eyes & gentle smile always rest on pure white while yellow squares wrap crown, temples, sides, and back cleanly.
  const headTex = createPatchCanvasTexture(
    1024,
    512,
    [
      // Upper crown / forehead hairline area (leaving face front center clean)
      { x: 432, y: 88, w: 30, h: 30 },
      { x: 562, y: 102, w: 28, h: 28 },
      { x: 492, y: 56, w: 26, h: 26 },
      // Left side & temple patches (facing viewer's left / character's right)
      { x: 312, y: 162, w: 32, h: 32 },
      { x: 256, y: 238, w: 34, h: 34 },
      { x: 342, y: 316, w: 28, h: 28 },
      { x: 186, y: 186, w: 30, h: 30 },
      // Right side & temple patches
      { x: 678, y: 156, w: 32, h: 32 },
      { x: 734, y: 236, w: 34, h: 34 },
      { x: 648, y: 312, w: 28, h: 28 },
      { x: 806, y: 182, w: 30, h: 30 },
      // Back of head patches
      { x: 68, y: 170, w: 32, h: 32 },
      { x: 924, y: 170, w: 32, h: 32 },
      { x: 112, y: 278, w: 30, h: 30 },
      { x: 888, y: 278, w: 30, h: 30 },
      { x: 28, y: 245, w: 28, h: 28 },
    ],
    maxAnisotropy,
    disposables,
  );

  // Torso UV (CapsuleGeometry has front center around u=0.25/0.75 depending on rotation; rotating torsoMesh Y = -Math.PI/2 puts u=0.5 front!)
  // Leaving center chest u=[0.42..0.58] clear so the black formal necktie contrasts crisply against pure white.
  const torsoTex = createPatchCanvasTexture(
    512,
    512,
    [
      // Left & right chest flank / shoulder patches
      { x: 158, y: 152, w: 24, h: 24 },
      { x: 116, y: 246, w: 26, h: 26 },
      { x: 172, y: 314, w: 22, h: 22 },
      { x: 332, y: 148, w: 24, h: 24 },
      { x: 372, y: 242, w: 26, h: 26 },
      { x: 320, y: 318, w: 22, h: 22 },
      // Back & waist side patches
      { x: 46, y: 190, w: 24, h: 24 },
      { x: 442, y: 196, w: 24, h: 24 },
      { x: 68, y: 292, w: 22, h: 22 },
      { x: 422, y: 292, w: 22, h: 22 },
    ],
    maxAnisotropy,
    disposables,
  );

  const limbTex = createPatchCanvasTexture(
    256,
    256,
    [
      { x: 42, y: 74, w: 18, h: 18 },
      { x: 188, y: 142, w: 18, h: 18 },
    ],
    maxAnisotropy,
    disposables,
  );

  const headMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: headTex,
      roughness: 0.34,
      metalness: 0.04,
    }),
  );

  const torsoMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: torsoTex,
      roughness: 0.36,
      metalness: 0.04,
    }),
  );

  const limbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: limbTex,
      roughness: 0.36,
      metalness: 0.04,
    }),
  );

  const pureWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfdfdff,
      roughness: 0.34,
      metalness: 0.04,
    }),
  );

  const tieBlackMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x111218,
      roughness: 0.42,
      metalness: 0.08,
    }),
  );

  const bagBlackMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x13141b,
      roughness: 0.44,
      metalness: 0.14,
    }),
  );

  const yellowGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf5c518,
      roughness: 0.32,
      metalness: 0.16,
    }),
  );

  const brassClaspMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6b822,
      roughness: 0.25,
      metalness: 0.85,
    }),
  );

  const eyeMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x14161d,
      roughness: 0.16,
      metalness: 0.06,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    }),
  );

  const eyeGlintMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
    }),
  );

  const root = new THREE.Group();
  root.position.set(0.04, 0, 0);

  // Soft floor contact shadow
  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
  );
  const contactShadow = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.27, 24)), contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.012;
  root.add(contactShadow);

  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  // Pelvis pivot at standing hip height y = 0.56
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, 0.56, 0);
  bodyRig.add(pelvisGroup);

  const pelvisMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.142, 0.132, 0.12, 20)), pureWhiteMat);
  pelvisMesh.scale.set(1.04, 1, 0.82);
  pelvisMesh.castShadow = !isSoftwareGl;
  pelvisGroup.add(pelvisMesh);

  // Torso pivot
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.055, 0);
  pelvisGroup.add(torsoGroup);

  const torsoMesh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.146, 0.23, 10, 22)), torsoMat);
  torsoMesh.rotation.y = -Math.PI / 2; // aligns UV center u=0.5 cleanly to +Z chest
  torsoMesh.scale.set(0.84, 1, 1.04); // keep slightly sleek depth vs width
  torsoMesh.position.y = 0.195;
  torsoMesh.castShadow = !isSoftwareGl;
  torsoGroup.add(torsoMesh);

  // Clean tailored collar seam
  const collarMesh = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.082, 0.017, 10, 24)), pureWhiteMat);
  collarMesh.rotation.x = Math.PI / 2;
  collarMesh.position.set(0, 0.365, 0.004);
  torsoGroup.add(collarMesh);

  // =========================================================================
  // FORMAL BLACK NECKTIE (Clearly visible with secondary physics!)
  // =========================================================================
  const tiePivot = new THREE.Group();
  tiePivot.position.set(0, 0.352, 0.124);
  torsoGroup.add(tiePivot);

  // Windsor knot
  const tieKnotGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.017, 0.036, 8));
  const tieKnot = new THREE.Mesh(tieKnotGeo, tieBlackMat);
  tieKnot.scale.set(1.15, 1, 0.65);
  tieKnot.position.set(0, -0.014, 0.004);
  tiePivot.add(tieKnot);

  // Tapered formal tie blade (extruded polygon prism for razor-sharp silhouette)
  const tieShape = new THREE.Shape();
  tieShape.moveTo(-0.015, -0.025);
  tieShape.lineTo(0.015, -0.025);
  tieShape.lineTo(0.028, -0.185);
  tieShape.lineTo(0, -0.235);
  tieShape.lineTo(-0.028, -0.185);
  tieShape.closePath();

  const tieBladeGeo = trackGeo(
    new THREE.ExtrudeGeometry(tieShape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.002,
      bevelSegments: 2,
    }),
  );
  const tieBlade = new THREE.Mesh(tieBladeGeo, tieBlackMat);
  tieBlade.position.set(0, 0, -0.004);
  tieBlade.castShadow = !isSoftwareGl;
  tiePivot.add(tieBlade);

  // Subtle gold tie clip bar
  const tieClip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.009, 0.02)), yellowGoldMat);
  tieClip.position.set(0.006, -0.115, 0.005);
  tiePivot.add(tieClip);

  // =========================================================================
  // HEAD (Smooth completely white sphere with yellow square patches & polite face)
  // =========================================================================
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.395, 0);
  torsoGroup.add(headPivot);

  const neckMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.044, 0.052, 0.08, 16)), pureWhiteMat);
  neckMesh.position.y = 0.035;
  headPivot.add(neckMesh);

  // Pure smooth sphere (phiStart = -Math.PI/2 aligns u=0.5 at +Z front)
  const headSphere = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.182, 28, 22, -Math.PI / 2, Math.PI * 2)),
    headMat,
  );
  headSphere.position.y = 0.215;
  headSphere.castShadow = !isSoftwareGl;
  headPivot.add(headSphere);

  // Polite, intelligent, gentle eyes with tiny specular catchlight (placed cleanly on front face)
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.022, 14, 14));
  const glintGeo = trackGeo(new THREE.SphereGeometry(0.0058, 8, 8));

  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.scale.set(0.86, 1.18, 0.52);
  eyeL.position.set(-0.056, 0.222, 0.169);
  const glintL = new THREE.Mesh(glintGeo, eyeGlintMat);
  glintL.position.set(-0.005, 0.008, 0.018);
  eyeL.add(glintL);

  const eyeR = eyeL.clone();
  eyeR.position.x = 0.056;
  headPivot.add(eyeL, eyeR);

  // Calm, polite minimal smile (friendly assistant, not cartoonish)
  const mouthMesh = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.024, 0.0046, 8, 16, Math.PI)),
    eyeMat,
  );
  mouthMesh.position.set(0, 0.168, 0.169);
  mouthMesh.rotation.z = Math.PI;
  mouthMesh.scale.set(1, 0.55, 1);
  headPivot.add(mouthMesh);

  // =========================================================================
  // ARTICULATED WHITE ARMS + SMALL CLEAN WHITE HANDS + BRIEFCASE ON LEFT HAND
  // =========================================================================
  const buildArm = (side: -1 | 1): MascotLimbArm => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.19, 0.335, 0);
    torsoGroup.add(shoulder);

    const upperArm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.04, 0.155, 6, 14)), limbMat);
    upperArm.position.y = -0.095;
    upperArm.castShadow = !isSoftwareGl;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.202, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.034, 0.14, 6, 14)), pureWhiteMat);
    forearm.position.y = -0.088;
    forearm.castShadow = !isSoftwareGl;
    elbow.add(forearm);

    const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.04, 14, 14)), pureWhiteMat);
    hand.scale.set(0.88, 1.12, 0.84);
    hand.position.y = -0.188;
    elbow.add(hand);

    return { shoulder, elbow, hand };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Small Black-and-Yellow Professional Briefcase held in left hand (outward offset avoids leg intersection)
  const bagPivot = new THREE.Group();
  bagPivot.position.set(-0.024, -0.026, 0.008);
  leftArm.hand.add(bagPivot);

  // Top briefcase handle gripping the left hand
  const bagHandle = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.028, 0.007, 8, 16, Math.PI)),
    bagBlackMat,
  );
  bagHandle.rotation.y = Math.PI / 2;
  bagHandle.position.set(0, -0.006, 0);
  bagPivot.add(bagHandle);

  // Main black briefcase body
  const bagCase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.072, 0.14, 0.185)), bagBlackMat);
  bagCase.position.set(0, -0.082, 0);
  bagCase.castShadow = !isSoftwareGl;
  bagPivot.add(bagCase);

  // Crisp yellow professional flap / trim band & side strips (visible from front AND side!)
  const bagYellowBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.077, 0.046, 0.19)), yellowGoldMat);
  bagYellowBand.position.set(0, -0.038, 0);
  bagPivot.add(bagYellowBand);

  const bagYellowCornerF = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.078, 0.024, 0.026)), yellowGoldMat);
  bagYellowCornerF.position.set(0, -0.138, 0.078);
  const bagYellowCornerB = bagYellowCornerF.clone();
  bagYellowCornerB.position.z = -0.078;
  bagPivot.add(bagYellowCornerF, bagYellowCornerB);

  // Brushed brass lock clasp
  const bagClasp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.082, 0.022, 0.028)), brassClaspMat);
  bagClasp.position.set(0, -0.062, 0);
  bagPivot.add(bagClasp);

  // =========================================================================
  // ARTICULATED WHITE LEGS + SMALL CLEAN WHITE FEET
  // =========================================================================
  const buildLeg = (side: -1 | 1): MascotLimbLeg => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.08, -0.04, 0);
    pelvisGroup.add(hip);

    const thigh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.052, 0.165, 6, 14)), limbMat);
    thigh.position.y = -0.105;
    thigh.castShadow = !isSoftwareGl;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.225, 0);
    hip.add(knee);

    const calf = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.044, 0.155, 6, 14)), pureWhiteMat);
    calf.position.y = -0.105;
    calf.castShadow = !isSoftwareGl;
    knee.add(calf);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.232, 0);
    knee.add(ankle);

    // Sleek, clean small white rounded foot
    const footBody = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.036, 0.075, 6, 14)), pureWhiteMat);
    footBody.rotation.x = Math.PI / 2;
    footBody.scale.set(1.12, 1, 0.72);
    footBody.position.set(0, -0.028, 0.032);
    footBody.castShadow = !isSoftwareGl;
    ankle.add(footBody);

    return { hip, knee, ankle };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // Secondary physics state (tie + briefcase)
  let tieRotX = -0.03;
  let tieVelX = 0;
  let bagRotX = 0;
  let bagVelX = 0;
  let bagRotZ = -0.08;
  let bagVelZ = 0;

  const resetPose = () => {
    root.position.set(0.04, 0, 0);
    bodyRig.position.set(0, 0, 0);
    pelvisGroup.position.set(0, 0.56, 0);
    torsoGroup.rotation.set(0, 0, 0);
    headPivot.rotation.set(-0.14, 0, 0);
    mouthMesh.scale.set(1, 0.55, 1);
    leftArm.shoulder.rotation.set(0.05, 0, -0.15);
    leftArm.elbow.rotation.set(-0.14, 0, 0);
    rightArm.shoulder.rotation.set(0.06, 0, 0.14);
    rightArm.elbow.rotation.set(-0.18, 0, 0);
    leftLeg.hip.rotation.set(0, 0, 0);
    leftLeg.knee.rotation.set(0, 0, 0);
    leftLeg.ankle.rotation.set(0, 0, 0);
    rightLeg.hip.rotation.set(0, 0, 0);
    rightLeg.knee.rotation.set(0, 0, 0);
    rightLeg.ankle.rotation.set(0, 0, 0);
    tieRotX = -0.03;
    tieVelX = 0;
    bagRotX = 0;
    bagVelX = 0;
    bagRotZ = -0.08;
    bagVelZ = 0;
    tiePivot.rotation.set(tieRotX, 0, 0);
    bagPivot.rotation.set(bagRotX, 0, bagRotZ);
  };

  const updateSecondaryMotion = (dt: number, accelY: number, forwardTilt: number) => {
    // Negative rotX swings tie outward (+Z) away from chest so it never clips into torso
    const tieTargetX = THREE.MathUtils.clamp(-0.04 - Math.max(-0.4, accelY * 0.015) - Math.max(0, forwardTilt) * 0.45, -0.58, -0.02);
    const tieForce = -78 * (tieRotX - tieTargetX);
    tieVelX = (tieVelX + tieForce * dt) * Math.exp(-7.5 * dt);
    tieRotX = THREE.MathUtils.clamp(tieRotX + tieVelX * dt, -0.65, -0.015);
    tiePivot.rotation.x = tieRotX;

    // Briefcase front/back pitch + outward Z swing (clamped <= -0.04 so it always stays clear of left leg!)
    const bagTargetX = THREE.MathUtils.clamp(accelY * 0.012 + forwardTilt * 0.35, -0.42, 0.42);
    const bagForceX = -56 * (bagRotX - bagTargetX);
    bagVelX = (bagVelX + bagForceX * dt) * Math.exp(-6.2 * dt);
    bagRotX = THREE.MathUtils.clamp(bagRotX + bagVelX * dt, -0.55, 0.55);

    const bagTargetZ = THREE.MathUtils.clamp(-0.08 - Math.abs(accelY) * 0.012, -0.38, -0.05);
    const bagForceZ = -62 * (bagRotZ - bagTargetZ);
    bagVelZ = (bagVelZ + bagForceZ * dt) * Math.exp(-6.8 * dt);
    bagRotZ = THREE.MathUtils.clamp(bagRotZ + bagVelZ * dt, -0.45, -0.04);

    // Keep briefcase roughly vertical even when arm swings slightly
    bagPivot.rotation.set(bagRotX, 0, bagRotZ);
  };

  resetPose();

  return {
    root,
    bodyRig,
    pelvisGroup,
    torsoGroup,
    headPivot,
    tiePivot,
    bagPivot,
    mouthMesh,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    resetPose,
    updateSecondaryMotion,
  };
}
