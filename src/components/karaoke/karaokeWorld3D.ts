import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import {
  KARAOKE_ROOM_BOUNDS,
  KARAOKE_SONGS,
  KARAOKE_STAGE_BOUNDS,
  KARAOKE_STAGE_MIC_SPOT,
  KARAOKE_STAIRS_BOUNDS,
  KaraokeEmote,
  KaraokePlayer,
  KaraokeReactionType,
  KaraokeStageSinger,
  getActiveLyricIndex,
  getKaraokeGroundHeight,
} from './karaokeTypes';

interface AvatarRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  micProp: THREE.Group;
  crownGroup: THREE.Group;
  shirtMat: THREE.MeshStandardMaterial;
  nameSprite: THREE.Sprite;
  nameCanvas: HTMLCanvasElement;
  nameTex: THREE.CanvasTexture;
  chatSprite: THREE.Sprite;
  chatCanvas: HTMLCanvasElement;
  chatTex: THREE.CanvasTexture;
  lastNameKey: string;
  lastChatKey: string;
  targetPos: THREE.Vector3;
  targetRotY: number;
  currentColor: string;
  emote: KaraokeEmote;
  micLevel: number;
  onStage: boolean;
  isSinging: boolean;
  walkPhase: number;
  jumpY: number;
  jumpVel: number;
  chatExpiresAt: number;
}

interface FloatingParticle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export interface KaraokeWorldCallbacks {
  onLocalMove: (state: {
    x: number;
    y: number;
    z: number;
    rotY: number;
    emote: KaraokeEmote;
    onStage: boolean;
  }) => void;
  onNearMicChange?: (nearMic: boolean) => void;
  onScreenVideoEnded?: (videoId: string) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? (ext as WEBGL_debug_renderer_info).UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createDanceFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f1626';
  ctx.fillRect(0, 0, 512, 512);
  const step = 64;
  for (let y = 0; y < 512; y += step) {
    for (let x = 0; x < 512; x += step) {
      const alt = ((x / step) + (y / step)) % 2 === 0;
      ctx.fillStyle = alt ? '#141d31' : '#101829';
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      ctx.strokeStyle = alt ? 'rgba(56,189,248,0.16)' : 'rgba(245,158,11,0.1)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 2, y + 2, step - 4, step - 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  return tex;
}

function createStageWoodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1b1d28';
  ctx.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 16; i += 1) {
    const y = i * 16;
    ctx.fillStyle = i % 2 === 0 ? '#222534' : '#1c1f2c';
    ctx.fillRect(0, y, 512, 15);
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(0, y, 512, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function createAcousticWallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 24) {
    ctx.fillStyle = '#2b2421';
    ctx.fillRect(x + 2, 0, 14, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(x + 2, 0, 2, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  return tex;
}

function createEmojiTexture(glyph: string, bgColor: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.font = 'bold 58px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(glyph, 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export class KaraokeWorld3D {
  private container: HTMLElement;
  private callbacks: KaraokeWorldCallbacks;
  private localUserId: string;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private cssRenderer: CSS3DRenderer;
  private cssScene: THREE.Scene;
  private screenCssObject: CSS3DObject;
  private screenIframeWrap: HTMLDivElement;
  private screenIframe: HTMLIFrameElement | null = null;
  private currentYoutubeVideoId: string | null = null;
  private currentYoutubePlayKey = '';
  private currentYoutubeStartSec = 0;
  private youtubeHasPlayed = false;
  private youtubeLastTime = 0;
  private youtubeDuration = 0;
  private youtubeLoadedAtMs = 0;
  private youtubeEndFired = false;
  private youtubeMuted = true;
  private youtubeInteractive = false;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGenerator: THREE.PMREMGenerator;
  private frameId = 0;
  private disposed = false;
  private lastTimeMs = performance.now();
  private elapsedTotal = 0;

  private avatars = new Map<string, AvatarRig>();
  private particles: FloatingParticle[] = [];
  private reactionTextures: Record<KaraokeReactionType, THREE.CanvasTexture>;

  // Stage dynamic elements
  private stageScreenCanvas: HTMLCanvasElement;
  private stageScreenCtx: CanvasRenderingContext2D;
  private stageScreenTex: THREE.CanvasTexture;
  private screenMesh!: THREE.Mesh;
  private screenCanvasMat!: THREE.MeshBasicMaterial;
  private screenPunchMat!: THREE.MeshBasicMaterial;
  private lastScreenDrawMs = 0;
  private spotlightGroups: Array<{ group: THREE.Group; light: THREE.SpotLight; beamMat: THREE.MeshBasicMaterial; phase: number }> = [];
  private discoBall!: THREE.Group;
  private wooferRings: THREE.Mesh[] = [];
  private stageLedMat!: THREE.MeshStandardMaterial;

  // Input / movement state
  private keys = new Set<string>();
  private touchMove = { x: 0, z: 0 };
  private cameraYaw = 0;
  private cameraPitch = 0.28;
  private cameraDist = 7.2;
  private cameraMode: 'follow' | 'stage' = 'follow';
  private isDragging = false;
  private dragLastX = 0;
  private dragLastY = 0;
  private lastNetEmitMs = 0;
  private lastEmittedStateKey = '';
  private lastNearMic = false;
  private localEmoteOverride: { emote: KaraokeEmote; until: number } | null = null;
  private currentSinger: KaraokeStageSinger | null = null;
  private localMicLevel = 0;
  private serverTimeOffsetMs = 0;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    localUserId: string,
    callbacks: KaraokeWorldCallbacks
  ) {
    this.container = container;
    this.localUserId = localUserId;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    const width = Math.max(320, container.clientWidth || 960);
    const height = Math.max(240, container.clientHeight || 540);

    this.scene = new THREE.Scene();
    this.scene.background = null;
    this.scene.fog = new THREE.FogExp2('#090d16', 0.022);

    this.cssScene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.1, 80);
    this.camera.position.set(0, 4.2, 10.5);

    this.cssRenderer = new CSS3DRenderer();
    this.cssRenderer.setSize(width, height);
    this.cssRenderer.domElement.style.position = 'absolute';
    this.cssRenderer.domElement.style.inset = '0';
    this.cssRenderer.domElement.style.width = '100%';
    this.cssRenderer.domElement.style.height = '100%';
    this.cssRenderer.domElement.style.zIndex = '0';
    this.cssRenderer.domElement.style.pointerEvents = 'none';
    this.cssRenderer.domElement.style.overflow = 'hidden';

    // Phần tử video YouTube khớp chính xác khung màn hình LED 8.35m × 3.95m (scale 0.01)
    this.screenIframeWrap = document.createElement('div');
    this.screenIframeWrap.style.width = '835px';
    this.screenIframeWrap.style.height = '395px';
    this.screenIframeWrap.style.backgroundColor = '#000000';
    this.screenIframeWrap.style.overflow = 'hidden';
    this.screenIframeWrap.style.backfaceVisibility = 'hidden';
    this.screenIframeWrap.style.transformOrigin = 'center center';
    this.screenIframeWrap.style.willChange = 'transform';
    this.screenCssObject = new CSS3DObject(this.screenIframeWrap);
    this.screenCssObject.position.set(0, 3.65, -9.695);
    this.screenCssObject.scale.set(0.01, 0.01, 0.01);
    this.screenCssObject.visible = false;
    this.cssScene.add(this.screenCssObject);

    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x090d16, 0);
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.position = 'relative';
    this.renderer.domElement.style.zIndex = '1';
    this.renderer.domElement.style.display = 'block';

    container.innerHTML = '';
    container.style.position = 'relative';
    container.style.backgroundColor = '#090d16';
    container.appendChild(this.cssRenderer.domElement);
    container.appendChild(this.renderer.domElement);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;

    this.reactionTextures = {
      heart: createEmojiTexture('❤', 'rgba(244,63,94,0.88)'),
      clap: createEmojiTexture('👏', 'rgba(245,158,11,0.88)'),
      star: createEmojiTexture('★', 'rgba(56,189,248,0.88)'),
      note: createEmojiTexture('♪', 'rgba(16,185,129,0.88)'),
    };

    // Live Stage LED Screen canvas
    this.stageScreenCanvas = document.createElement('canvas');
    this.stageScreenCanvas.width = 1024;
    this.stageScreenCanvas.height = 512;
    this.stageScreenCtx = this.stageScreenCanvas.getContext('2d')!;
    this.stageScreenTex = new THREE.CanvasTexture(this.stageScreenCanvas);
    this.stageScreenTex.colorSpace = THREE.SRGBColorSpace;

    this.buildLighting();
    this.buildRoomAndStage();
    this.updateStageScreen(0);
    this.bindEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.tick();
  }

  private buildLighting() {
    const hemi = new THREE.HemisphereLight('#c7d8ff', '#1e2438', 0.95);
    this.scene.add(hemi);

    const keyDir = new THREE.DirectionalLight('#f8fafc', 1.25);
    keyDir.position.set(6, 11, 8);
    if (!this.isSoftwareGl) {
      keyDir.castShadow = true;
      keyDir.shadow.mapSize.set(1024, 1024);
      keyDir.shadow.camera.near = 1;
      keyDir.shadow.camera.far = 35;
      keyDir.shadow.camera.left = -14;
      keyDir.shadow.camera.right = 14;
      keyDir.shadow.camera.top = 14;
      keyDir.shadow.camera.bottom = -14;
      keyDir.shadow.bias = -0.0005;
    }
    this.scene.add(keyDir);

    const warmStageFill = new THREE.PointLight('#f59e0b', 18, 20, 2);
    warmStageFill.position.set(0, 4.4, -5.2);
    this.scene.add(warmStageFill);

    const cyanSide = new THREE.PointLight('#38bdf8', 12, 18, 2);
    cyanSide.position.set(-7.5, 4.2, -1);
    this.scene.add(cyanSide);

    const roseSide = new THREE.PointLight('#f43f5e', 12, 18, 2);
    roseSide.position.set(7.5, 4.2, -1);
    this.scene.add(roseSide);

    // 4 animated stage spotlights
    const spotConfigs = [
      { x: -4.2, color: '#38bdf8', phase: 0 },
      { x: -1.4, color: '#f59e0b', phase: 1.6 },
      { x: 1.4, color: '#f43f5e', phase: 3.1 },
      { x: 4.2, color: '#22d3ee', phase: 4.7 },
    ];
    spotConfigs.forEach((cfg) => {
      const g = new THREE.Group();
      g.position.set(cfg.x, 6.2, -3.9);

      const housing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.22, 0.36, 12),
        new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.7, roughness: 0.3 })
      );
      g.add(housing);

      const lens = new THREE.Mesh(
        new THREE.CircleGeometry(0.18, 12),
        new THREE.MeshBasicMaterial({ color: cfg.color })
      );
      lens.rotation.x = Math.PI / 2;
      lens.position.y = -0.19;
      g.add(lens);

      const beamMat = new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const beam = new THREE.Mesh(new THREE.ConeGeometry(1.5, 6.4, 16, 1, true), beamMat);
      beam.position.y = -3.35;
      g.add(beam);

      const light = new THREE.SpotLight(cfg.color, 18, 18, Math.PI / 6, 0.65, 2);
      light.position.set(0, 0, 0);
      light.target.position.set(0, -5.5, -1.2);
      g.add(light);
      g.add(light.target);

      this.scene.add(g);
      this.spotlightGroups.push({ group: g, light, beamMat, phase: cfg.phase });
    });
  }

  private buildRoomAndStage() {
    const floorTex = createDanceFloorTexture();
    const stageTex = createStageWoodTexture();
    const wallTex = createAcousticWallTexture();

    // Audience floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(25, 22),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.34,
        metalness: 0.25,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Perimeter walls (acoustic slat lounge)
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      roughness: 0.85,
      metalness: 0.05,
    });
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(25, 8.2), wallMat);
    backWall.position.set(0, 4.1, -10.5);
    this.scene.add(backWall);

    const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(25, 8.2), wallMat);
    frontWall.position.set(0, 4.1, 10.9);
    frontWall.rotation.y = Math.PI;
    this.scene.add(frontWall);

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(22, 8.2), wallMat);
    leftWall.position.set(-12.2, 4.1, 0.2);
    leftWall.rotation.y = Math.PI / 2;
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(22, 8.2), wallMat);
    rightWall.position.set(12.2, 4.1, 0.2);
    rightWall.rotation.y = -Math.PI / 2;
    this.scene.add(rightWall);

    // Glowing architectural neon wall trims
    const cyanTrimMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#38bdf8',
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });
    const amberTrimMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#f59e0b',
      emissiveIntensity: 1.1,
      roughness: 0.25,
    });
    [-12.1, 12.1].forEach((wx) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 21), cyanTrimMat);
      strip.position.set(wx, 3.6, 0.2);
      this.scene.add(strip);
      const lowStrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 21), amberTrimMat);
      lowStrip.position.set(wx, 0.25, 0.2);
      this.scene.add(lowStrip);
    });

    // Ceiling & acoustic beam slats
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(25, 22),
      new THREE.MeshStandardMaterial({ color: '#0b101d', roughness: 0.92 })
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 7.6, 0.2);
    this.scene.add(ceiling);

    // Stage platform (multi-tier)
    const st = KARAOKE_STAGE_BOUNDS;
    const stageWidth = st.maxX - st.minX;
    const stageDepth = st.maxZ - st.minZ;
    const stageCenterZ = (st.minZ + st.maxZ) / 2;

    const stageBase = new THREE.Mesh(
      new THREE.BoxGeometry(stageWidth + 0.5, st.height, stageDepth + 0.3),
      new THREE.MeshStandardMaterial({
        map: stageTex,
        roughness: 0.38,
        metalness: 0.22,
      })
    );
    stageBase.position.set(0, st.height / 2, stageCenterZ);
    stageBase.receiveShadow = true;
    stageBase.castShadow = true;
    this.scene.add(stageBase);

    // Glowing LED strip wrapping stage edge
    this.stageLedMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#38bdf8',
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    const ledFront = new THREE.Mesh(new THREE.BoxGeometry(stageWidth + 0.58, 0.09, 0.08), this.stageLedMat);
    ledFront.position.set(0, st.height - 0.05, st.maxZ + 0.16);
    this.scene.add(ledFront);

    // Stage stairs (3 steps flush with floor and stage)
    const stairW = KARAOKE_STAIRS_BOUNDS.maxX - KARAOKE_STAIRS_BOUNDS.minX;
    const stairStepCount = 3;
    const stairMat = new THREE.MeshStandardMaterial({ color: '#1e2436', roughness: 0.45, metalness: 0.2 });
    for (let i = 0; i < stairStepCount; i += 1) {
      const h = ((i + 1) / stairStepCount) * st.height;
      const d = (KARAOKE_STAIRS_BOUNDS.maxZ - KARAOKE_STAIRS_BOUNDS.minZ) / stairStepCount;
      const z = KARAOKE_STAIRS_BOUNDS.maxZ - i * d - d / 2;
      const step = new THREE.Mesh(new THREE.BoxGeometry(stairW, h, d + 0.04), stairMat);
      step.position.set(0, h / 2, z);
      step.receiveShadow = true;
      step.castShadow = true;
      this.scene.add(step);

      const nosing = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.035, 0.04), amberTrimMat);
      nosing.position.set(0, h, z + d / 2);
      this.scene.add(nosing);
    }

    // Center Hero LED Karaoke Screen
    const screenFrame = new THREE.Mesh(
      new THREE.BoxGeometry(8.8, 4.35, 0.28),
      new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.65, roughness: 0.28 })
    );
    screenFrame.position.set(0, 3.65, -9.85);
    this.scene.add(screenFrame);

    this.screenCanvasMat = new THREE.MeshBasicMaterial({ map: this.stageScreenTex });
    this.screenPunchMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      opacity: 0,
      transparent: false,
      blending: THREE.NoBlending,
      depthWrite: true,
      fog: false,
    });
    this.screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(8.35, 3.95),
      this.screenCanvasMat
    );
    this.screenMesh.position.set(0, 3.65, -9.695);
    this.scene.add(this.screenMesh);

    // Overhead Lighting Truss
    const trussMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.85, roughness: 0.3 });
    const trussBar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 11.4, 10), trussMat);
    trussBar.rotation.z = Math.PI / 2;
    trussBar.position.set(0, 6.45, -3.9);
    this.scene.add(trussBar);
    [-5.6, 5.6].forEach((tx) => {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 6.6, 10), trussMat);
      pillar.position.set(tx, 3.3, -3.9);
      this.scene.add(pillar);
    });

    // Left & Right Concert Speaker Towers
    [-6.65, 6.65].forEach((sx) => {
      const tower = new THREE.Group();
      tower.position.set(sx, 0, -6.5);
      const cab = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 3.1, 1.1),
        new THREE.MeshStandardMaterial({ color: '#141925', roughness: 0.72, metalness: 0.15 })
      );
      cab.position.y = 1.55;
      cab.castShadow = true;
      tower.add(cab);

      [0.95, 2.25].forEach((wy) => {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.42, 0.055, 10, 24),
          new THREE.MeshStandardMaterial({
            color: '#38bdf8',
            emissive: '#0284c7',
            emissiveIntensity: 0.9,
            roughness: 0.3,
          })
        );
        ring.position.set(0, wy, 0.56);
        tower.add(ring);
        this.wooferRings.push(ring);

        const cone = new THREE.Mesh(
          new THREE.CircleGeometry(0.39, 20),
          new THREE.MeshStandardMaterial({ color: '#0b0f19', roughness: 0.6 })
        );
        cone.position.set(0, wy, 0.555);
        tower.add(cone);
      });
      this.scene.add(tower);
    });

    // Floor wedge monitors on stage
    [-2.7, 2.7].forEach((mx) => {
      const mon = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.34, 0.52),
        new THREE.MeshStandardMaterial({ color: '#181e2c', roughness: 0.68, metalness: 0.2 })
      );
      mon.position.set(mx, st.height + 0.16, -4.15);
      mon.rotation.x = -0.38;
      this.scene.add(mon);
    });

    // Hero Center Microphone Stand on Stage
    const micStand = new THREE.Group();
    micStand.position.set(KARAOKE_STAGE_MIC_SPOT.x, st.height, KARAOKE_STAGE_MIC_SPOT.z - 0.55);
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.32, 0.05, 20),
      new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.8, roughness: 0.28 })
    );
    base.position.y = 0.025;
    micStand.add(base);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.026, 1.38, 12),
      new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.9, roughness: 0.2 })
    );
    pole.position.y = 0.71;
    micStand.add(pole);
    const micHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 16, 16),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.92, roughness: 0.25 })
    );
    micHead.scale.set(1, 1.25, 1);
    micHead.position.set(0, 1.44, 0.08);
    micHead.rotation.x = 0.35;
    micStand.add(micHead);
    // Spot ring on floor where singer stands
    const singerSpotRing = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.76, 32),
      new THREE.MeshBasicMaterial({
        color: '#f59e0b',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75,
      })
    );
    singerSpotRing.rotation.x = -Math.PI / 2;
    singerSpotRing.position.set(0, 0.015, 0.55);
    micStand.add(singerSpotRing);
    this.scene.add(micStand);

    // Overhead Disco Mirror Ball
    this.discoBall = new THREE.Group();
    this.discoBall.position.set(0, 6.2, 2.5);
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 1.4, 8),
      new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.9, roughness: 0.2 })
    );
    rod.position.y = 0.85;
    this.discoBall.add(rod);
    const sphere = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.56, 2),
      new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        metalness: 0.98,
        roughness: 0.08,
        flatShading: true,
      })
    );
    this.discoBall.add(sphere);
    this.scene.add(this.discoBall);

    // Lounge Sofas & Glowing Cocktail Tables on Audience Sides
    const tablePositions = [
      { x: -7.6, z: 1.5 },
      { x: 7.6, z: 1.5 },
      { x: -7.6, z: 6.4 },
      { x: 7.6, z: 6.4 },
    ];
    tablePositions.forEach((tp) => {
      const table = new THREE.Group();
      table.position.set(tp.x, 0, tp.z);
      const tBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.42, 0.08, 16),
        new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.75, roughness: 0.28 })
      );
      tBase.position.y = 0.04;
      table.add(tBase);
      const tStem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.72, 12),
        new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.85, roughness: 0.22 })
      );
      tStem.position.y = 0.42;
      table.add(tStem);
      const tTop = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.68, 0.07, 24),
        new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.25, metalness: 0.35 })
      );
      tTop.position.y = 0.79;
      tTop.castShadow = true;
      tTop.receiveShadow = true;
      table.add(tTop);
      const lamp = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.12, 0.2, 12),
        new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#f59e0b', emissiveIntensity: 1.2, roughness: 0.3 })
      );
      lamp.position.y = 0.92;
      table.add(lamp);
      this.scene.add(table);

      // Matching lounge sofa beside table
      const sofa = new THREE.Group();
      const sideSign = tp.x < 0 ? -1 : 1;
      sofa.position.set(tp.x + sideSign * 1.9, 0, tp.z);
      sofa.rotation.y = sideSign < 0 ? Math.PI / 2 : -Math.PI / 2;
      const sofaMat = new THREE.MeshStandardMaterial({ color: '#27314a', roughness: 0.85, metalness: 0.05 });
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.46, 0.92), sofaMat);
      seat.position.y = 0.23;
      seat.castShadow = true;
      sofa.add(seat);
      const backrest = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.65, 0.24), sofaMat);
      backrest.position.set(0, 0.62, -0.35);
      backrest.castShadow = true;
      sofa.add(backrest);
      [-1.08, 1.08].forEach((ax) => {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.92), sofaMat);
        arm.position.set(ax, 0.32, 0);
        sofa.add(arm);
      });
      this.scene.add(sofa);
    });

    // Composite corner decorative potted palms
    [
      { x: -10.5, z: -8.6 },
      { x: 10.5, z: -8.6 },
      { x: -10.5, z: 9.0 },
      { x: 10.5, z: 9.0 },
    ].forEach((pp) => {
      const plant = new THREE.Group();
      plant.position.set(pp.x, 0, pp.z);
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.3, 0.68, 14),
        new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.62, metalness: 0.2 })
      );
      pot.position.y = 0.34;
      plant.add(pot);
      const leafMat = new THREE.MeshStandardMaterial({ color: '#10b981', roughness: 0.7 });
      for (let i = 0; i < 6; i += 1) {
        const angle = (i / 6) * Math.PI * 2;
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.45, 5), leafMat);
        leaf.position.set(Math.cos(angle) * 0.34, 1.25, Math.sin(angle) * 0.34);
        leaf.rotation.z = -Math.cos(angle) * 0.65;
        leaf.rotation.x = Math.sin(angle) * 0.65;
        plant.add(leaf);
      }
      this.scene.add(plant);
    });
  }

  private createAvatarRig(player: KaraokePlayer): AvatarRig {
    const group = new THREE.Group();
    const bodyGroup = new THREE.Group();
    group.add(bodyGroup);

    const skinMat = new THREE.MeshStandardMaterial({ color: '#f3d1b8', roughness: 0.65 });
    const shirtMat = new THREE.MeshStandardMaterial({
      color: player.color || '#38bdf8',
      roughness: 0.55,
      metalness: 0.08,
    });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.75 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.45, metalness: 0.1 });
    const hairColors = ['#1c1917', '#451a03', '#334155'];
    const hairMat = new THREE.MeshStandardMaterial({
      color: hairColors[player.hairStyle % hairColors.length],
      roughness: 0.85,
    });

    // Legs (pivoted at hip y = 0.72)
    const buildLeg = (xOff: number) => {
      const leg = new THREE.Group();
      leg.position.set(xOff, 0.72, 0);
      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.56, 0.2), pantsMat);
      thigh.position.y = -0.28;
      thigh.castShadow = true;
      leg.add(thigh);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.14, 0.3), shoeMat);
      shoe.position.set(0, -0.64, 0.05);
      shoe.castShadow = true;
      leg.add(shoe);
      return leg;
    };
    const leftLeg = buildLeg(-0.14);
    const rightLeg = buildLeg(0.14);
    bodyGroup.add(leftLeg, rightLeg);

    // Torso jacket + collar trim
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.68, 0.3), shirtMat);
    torso.position.y = 1.08;
    torso.castShadow = true;
    bodyGroup.add(torso);

    const collar = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.12, 0.32),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.5 })
    );
    collar.position.set(0, 1.38, 0.01);
    bodyGroup.add(collar);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.12, 10), skinMat);
    neck.position.y = 1.46;
    bodyGroup.add(neck);

    // Head + eyes + hair style
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 18), skinMat);
    head.position.y = 1.69;
    head.castShadow = true;
    bodyGroup.add(head);

    const eyeMat = new THREE.MeshBasicMaterial({ color: '#0f172a' });
    [-0.085, 0.085].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), eyeMat);
      eye.position.set(ex, 1.71, 0.215);
      bodyGroup.add(eye);
    });

    const blushMat = new THREE.MeshBasicMaterial({ color: '#fb7185', transparent: true, opacity: 0.55 });
    [-0.135, 0.135].forEach((bx) => {
      const blush = new THREE.Mesh(new THREE.CircleGeometry(0.032, 8), blushMat);
      blush.position.set(bx, 1.655, 0.22);
      bodyGroup.add(blush);
    });

    // Hair variants
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.255, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat
    );
    cap.position.y = 1.71;
    bodyGroup.add(cap);
    if (player.hairStyle === 1) {
      const backHair = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.18), hairMat);
      backHair.position.set(0, 1.61, -0.17);
      bodyGroup.add(backHair);
    } else if (player.hairStyle === 2) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 6), hairMat);
      tuft.position.set(0, 1.98, 0.06);
      tuft.rotation.x = 0.25;
      bodyGroup.add(tuft);
    }

    // Golden Crown / Halo when singing on stage
    const crownGroup = new THREE.Group();
    const crownRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.028, 8, 24),
      new THREE.MeshStandardMaterial({
        color: '#fbbf24',
        emissive: '#f59e0b',
        emissiveIntensity: 1.5,
        metalness: 0.9,
        roughness: 0.2,
      })
    );
    crownRing.rotation.x = Math.PI / 2;
    crownRing.position.y = 2.08;
    crownGroup.add(crownRing);
    crownGroup.visible = false;
    bodyGroup.add(crownGroup);

    // Arms (pivoted at shoulders)
    const buildArm = (xOff: number) => {
      const arm = new THREE.Group();
      arm.position.set(xOff, 1.35, 0);
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.48, 0.18), shirtMat);
      sleeve.position.y = -0.22;
      sleeve.castShadow = true;
      arm.add(sleeve);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), skinMat);
      hand.position.y = -0.51;
      arm.add(hand);
      return arm;
    };
    const leftArm = buildArm(-0.37);
    const rightArm = buildArm(0.37);

    // Handheld glowing microphone in right hand
    const micProp = new THREE.Group();
    micProp.position.set(0, -0.54, 0.14);
    micProp.rotation.x = Math.PI / 3;
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.02, 0.2, 8),
      new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.7, roughness: 0.3 })
    );
    micProp.add(handle);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 10),
      new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        emissive: '#38bdf8',
        emissiveIntensity: 1.2,
        metalness: 0.85,
        roughness: 0.2,
      })
    );
    bulb.position.y = 0.12;
    micProp.add(bulb);
    micProp.visible = false;
    rightArm.add(micProp);

    bodyGroup.add(leftArm, rightArm);

    // Name tag Sprite
    const nameCanvas = document.createElement('canvas');
    nameCanvas.width = 512;
    nameCanvas.height = 112;
    const nameTex = new THREE.CanvasTexture(nameCanvas);
    nameTex.colorSpace = THREE.SRGBColorSpace;
    const nameSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: nameTex, transparent: true, depthTest: false })
    );
    nameSprite.position.y = 2.38;
    nameSprite.scale.set(2.4, 0.52, 1);
    group.add(nameSprite);

    // Chat bubble Sprite
    const chatCanvas = document.createElement('canvas');
    chatCanvas.width = 512;
    chatCanvas.height = 128;
    const chatTex = new THREE.CanvasTexture(chatCanvas);
    chatTex.colorSpace = THREE.SRGBColorSpace;
    const chatSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: chatTex, transparent: true, depthTest: false })
    );
    chatSprite.position.y = 2.95;
    chatSprite.scale.set(2.8, 0.7, 1);
    chatSprite.visible = false;
    group.add(chatSprite);

    group.position.set(player.x, player.y, player.z);
    group.rotation.y = player.rotY;
    this.scene.add(group);

    const rig: AvatarRig = {
      group,
      bodyGroup,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      micProp,
      crownGroup,
      shirtMat,
      nameSprite,
      nameCanvas,
      nameTex,
      chatSprite,
      chatCanvas,
      chatTex,
      lastNameKey: '',
      lastChatKey: '',
      targetPos: new THREE.Vector3(player.x, player.y, player.z),
      targetRotY: player.rotY,
      currentColor: player.color,
      emote: player.emote,
      micLevel: player.micLevel || 0,
      onStage: player.onStage,
      isSinging: false,
      walkPhase: 0,
      jumpY: 0,
      jumpVel: 0,
      chatExpiresAt: 0,
    };
    this.updateAvatarNameSprite(rig, player, false);
    return rig;
  }

  private updateAvatarNameSprite(rig: AvatarRig, player: KaraokePlayer, isSinging: boolean) {
    const emoteTag =
      !isSinging && player.emote === 'dance'
        ? 'NHẢY'
        : !isSinging && player.emote === 'clap'
          ? 'VỖ TAY'
          : !isSinging && player.emote === 'cheer'
            ? 'HÒ REO'
            : '';
    const key = `${player.userName}|${player.role}|${isSinging ? 1 : 0}|${player.micOn ? 1 : 0}|${emoteTag}`;
    if (rig.lastNameKey === key) return;
    rig.lastNameKey = key;

    const ctx = rig.nameCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 112);

    const label = player.userName.slice(0, 22);
    const badge = isSinging
      ? 'ĐANG HÁT'
      : emoteTag
        ? emoteTag
        : player.role === 'admin'
          ? 'ADMIN'
          : player.role === 'teacher'
            ? 'GV'
            : '';

    ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
    const badgeW = badge ? (badge.length > 5 ? 116 : 92) : 0;
    const textW = Math.min(360, ctx.measureText(label).width);
    const totalW = Math.min(496, textW + (badge ? badgeW + 46 : 56));
    const startX = (512 - totalW) / 2;

    drawRoundedRect(ctx, startX, 24, totalW, 62, 31);
    ctx.fillStyle = isSinging
      ? 'rgba(245,158,11,0.92)'
      : emoteTag
        ? 'rgba(14,165,233,0.9)'
        : 'rgba(15,23,42,0.82)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = isSinging
      ? '#fef3c7'
      : emoteTag
        ? '#e0f2fe'
        : player.userId === this.localUserId
          ? '#38bdf8'
          : 'rgba(255,255,255,0.28)';
    ctx.stroke();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = isSinging ? '#0f172a' : '#f8fafc';
    ctx.fillText(label, startX + 26, 56, badge ? totalW - badgeW - 44 : 360);

    if (badge) {
      ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
      const bx = startX + totalW - badgeW - 14;
      drawRoundedRect(ctx, bx, 39, badgeW, 32, 16);
      ctx.fillStyle = isSinging
        ? '#0f172a'
        : emoteTag
          ? '#0f172a'
          : player.role === 'admin'
            ? '#e11d48'
            : '#0284c7';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(badge, bx + badgeW / 2, 56);
    }

    rig.nameTex.needsUpdate = true;
  }

  private updateAvatarChatSprite(rig: AvatarRig, text: string | undefined, chatAt: number | undefined) {
    if (!text || !chatAt) return;
    const key = `${chatAt}|${text}`;
    if (rig.lastChatKey === key) return;
    rig.lastChatKey = key;

    const ctx = rig.chatCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 128);
    const short = text.length > 34 ? `${text.slice(0, 33)}…` : text;
    ctx.font = '600 28px system-ui, -apple-system, sans-serif';
    const w = Math.min(488, Math.max(120, ctx.measureText(short).width + 52));
    const x = (512 - w) / 2;
    drawRoundedRect(ctx, x, 20, w, 68, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(244, 88);
    ctx.lineTo(256, 108);
    ctx.lineTo(268, 88);
    ctx.closePath();
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(short, 256, 55, w - 34);
    rig.chatTex.needsUpdate = true;
    rig.chatSprite.visible = true;
    rig.chatExpiresAt = this.elapsedTotal + 5.5;
  }

  public ensureLocalAvatar(player: KaraokePlayer) {
    let rig = this.avatars.get(this.localUserId);
    if (!rig) {
      rig = this.createAvatarRig(player);
      this.avatars.set(this.localUserId, rig);
    } else if (rig.currentColor !== player.color) {
      rig.currentColor = player.color;
      rig.shirtMat.color.set(player.color || '#38bdf8');
    }
    rig.group.visible = true;
    this.updateAvatarNameSprite(rig, player, rig.isSinging);
  }

  public getLocalAvatarState(): {
    x: number;
    y: number;
    z: number;
    rotY: number;
    emote: KaraokeEmote;
    onStage: boolean;
  } | null {
    const rig = this.avatars.get(this.localUserId);
    if (!rig) return null;
    return {
      x: rig.group.position.x,
      y: rig.group.position.y,
      z: rig.group.position.z,
      rotY: rig.group.rotation.y,
      emote: rig.emote,
      onStage: rig.onStage,
    };
  }

  public syncState(
    players: KaraokePlayer[],
    currentSinger: KaraokeStageSinger | null,
    serverTime?: number
  ) {
    this.currentSinger = currentSinger;
    if (typeof serverTime === 'number' && Number.isFinite(serverTime)) {
      this.serverTimeOffsetMs = serverTime - Date.now();
    }

    const activeIds = new Set<string>();
    players.forEach((p) => {
      if (!p || !p.userId) return;
      activeIds.add(p.userId);
      const isSinging = Boolean(currentSinger && currentSinger.userId === p.userId);
      const safeX = Number.isFinite(p.x) ? p.x : 0;
      const safeZ = Number.isFinite(p.z) ? p.z : 2.2;
      const safeRotY = Number.isFinite(p.rotY) ? p.rotY : 0;
      let rig = this.avatars.get(p.userId);
      if (!rig) {
        rig = this.createAvatarRig({ ...p, x: safeX, y: getKaraokeGroundHeight(safeX, safeZ), z: safeZ, rotY: safeRotY });
        this.avatars.set(p.userId, rig);
      }
      rig.group.visible = true;
      if (rig.currentColor !== p.color) {
        rig.currentColor = p.color;
        rig.shirtMat.color.set(p.color || '#38bdf8');
      }
      if (p.userId !== this.localUserId) {
        rig.targetPos.set(safeX, getKaraokeGroundHeight(safeX, safeZ), safeZ);
        rig.targetRotY = safeRotY;
        rig.emote = p.emote;
        rig.micLevel = p.micLevel || 0;
        rig.onStage = p.onStage;
      }
      rig.isSinging = isSinging;
      rig.crownGroup.visible = isSinging;
      rig.micProp.visible = isSinging;
      this.updateAvatarNameSprite(rig, p, isSinging);
      if (p.chatText && p.chatAt && Date.now() + this.serverTimeOffsetMs - p.chatAt < 6500) {
        this.updateAvatarChatSprite(rig, p.chatText, p.chatAt);
      }
    });

    // KHÔNG BAO GIỜ xóa nhân vật của chính người dùng đang điều khiển khi gặp gói mạng trễ/mất kết nối tạm thời
    for (const [uid, rig] of this.avatars.entries()) {
      if (uid === this.localUserId) {
        rig.group.visible = true;
        continue;
      }
      if (!activeIds.has(uid)) {
        this.disposeAvatarRig(rig);
        this.avatars.delete(uid);
      }
    }
  }

  private disposeAvatarRig(rig: AvatarRig) {
    this.scene.remove(rig.group);
    const disposedMats = new Set<THREE.Material>();
    rig.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          if (m && !disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        });
      }
      const sp = obj as THREE.Sprite;
      if (sp.isSprite && sp.material && !disposedMats.has(sp.material)) {
        disposedMats.add(sp.material);
        sp.material.dispose();
      }
    });
    rig.nameTex.dispose();
    rig.chatTex.dispose();
  }

  public applyRemotePlayerMove(move: {
    userId: string;
    x: number;
    y: number;
    z: number;
    rotY: number;
    emote: KaraokeEmote;
    onStage: boolean;
    micLevel?: number;
  }) {
    if (!move || !move.userId || move.userId === this.localUserId) return;
    const rig = this.avatars.get(move.userId);
    if (!rig) return;
    const safeX = Number.isFinite(move.x) ? move.x : rig.targetPos.x;
    const safeZ = Number.isFinite(move.z) ? move.z : rig.targetPos.z;
    rig.targetPos.set(safeX, getKaraokeGroundHeight(safeX, safeZ), safeZ);
    rig.targetRotY = Number.isFinite(move.rotY) ? move.rotY : rig.targetRotY;
    const prevEmote = rig.emote;
    rig.emote = move.emote;
    rig.onStage = Boolean(move.onStage);
    if (typeof move.micLevel === 'number' && Number.isFinite(move.micLevel)) {
      rig.micLevel = Math.max(0, Math.min(1, move.micLevel));
    }
    if (prevEmote !== move.emote && !rig.isSinging) {
      const cachedParts = rig.lastNameKey.split('|');
      const roleVal = (cachedParts[1] as KaraokePlayer['role']) || 'student';
      this.updateAvatarNameSprite(
        rig,
        {
          userId: move.userId,
          userName: cachedParts[0] || 'Thành viên',
          role: roleVal,
          color: rig.currentColor,
          hairStyle: 0,
          x: safeX,
          y: rig.targetPos.y,
          z: safeZ,
          rotY: rig.targetRotY,
          emote: move.emote,
          micOn: cachedParts[3] === '1',
          micLevel: rig.micLevel,
          onStage: rig.onStage,
          lastActiveAt: Date.now(),
        },
        false
      );
    }
  }

  public setLocalAvatarPosition(x: number, z: number, rotY = Math.PI, onStage = false) {
    const rig = this.avatars.get(this.localUserId);
    if (!rig) return;
    const safeX = Number.isFinite(x) ? x : 0;
    const safeZ = Number.isFinite(z) ? z : -1.2;
    const y = getKaraokeGroundHeight(safeX, safeZ);
    rig.group.position.set(safeX, y, safeZ);
    rig.targetPos.set(safeX, y, safeZ);
    rig.group.rotation.y = Number.isFinite(rotY) ? rotY : Math.PI;
    rig.targetRotY = rig.group.rotation.y;
    rig.onStage = Boolean(onStage);
    rig.emote = 'idle';
  }

  public setLocalMicLevel(level: number) {
    this.localMicLevel = Math.max(0, Math.min(1, level));
  }

  public setRemoteMicLevel(userId: string, level: number) {
    if (!userId || userId === this.localUserId) return;
    const rig = this.avatars.get(userId);
    if (!rig) return;
    rig.micLevel = Math.max(0, Math.min(1, level));
  }

  public teleportLocalToStage() {
    const rig = this.avatars.get(this.localUserId);
    if (!rig) return;
    const x = KARAOKE_STAGE_MIC_SPOT.x;
    const z = KARAOKE_STAGE_MIC_SPOT.z;
    const y = getKaraokeGroundHeight(x, z);
    rig.group.position.set(x, y, z);
    rig.targetPos.set(x, y, z);
    rig.group.rotation.y = 0;
    rig.targetRotY = 0;
    this.cameraYaw = 0;
    this.callbacks.onLocalMove({
      x,
      y,
      z,
      rotY: 0,
      emote: 'sing',
      onStage: true,
    });
  }

  public triggerLocalEmote(emote: KaraokeEmote) {
    this.localEmoteOverride = { emote, until: this.elapsedTotal + 3.2 };
    const rig = this.avatars.get(this.localUserId);
    if (rig) {
      rig.emote = emote;
      this.callbacks.onLocalMove({
        x: rig.group.position.x,
        y: rig.group.position.y,
        z: rig.group.position.z,
        rotY: rig.group.rotation.y,
        emote,
        onStage: rig.group.position.y >= KARAOKE_STAGE_BOUNDS.height - 0.1,
      });
    }
  }

  public jumpLocal() {
    const rig = this.avatars.get(this.localUserId);
    if (rig && rig.jumpY <= 0.01) {
      rig.jumpVel = 5.4;
    }
  }

  public spawnReactionBurst(type: KaraokeReactionType, x: number, y: number, z: number, count = 6) {
    const tex = this.reactionTextures[type];
    for (let i = 0; i < count; i += 1) {
      if (this.particles.length > 80) {
        const old = this.particles.shift();
        if (old) {
          this.scene.remove(old.sprite);
          (old.sprite.material as THREE.SpriteMaterial).dispose();
        }
      }
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
      const sp = new THREE.Sprite(mat);
      sp.position.set(
        x + (Math.random() - 0.5) * 1.8,
        y + 2.0 + Math.random() * 0.7,
        z + (Math.random() - 0.5) * 1.2
      );
      const size = 0.58 + Math.random() * 0.14;
      sp.scale.set(size, size, 1);
      this.scene.add(sp);
      this.particles.push({
        sprite: sp,
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.75, 1.45 + Math.random() * 1.0, (Math.random() - 0.5) * 0.75),
        life: 0,
        maxLife: 2.3 + Math.random() * 0.8,
      });
    }
  }

  public setTouchMovement(x: number, z: number) {
    this.touchMove.x = Math.max(-1, Math.min(1, x));
    this.touchMove.z = Math.max(-1, Math.min(1, z));
  }

  public setCameraMode(mode: 'follow' | 'stage') {
    this.cameraMode = mode;
  }

  private updateStageScreen(timeSec: number) {
    const ctx = this.stageScreenCtx;
    const W = 1024;
    const H = 512;

    // Gradient concert screen backdrop
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#0b1120');
    grad.addColorStop(0.5, '#13203d');
    grad.addColorStop(1, '#1a152e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle scan lines
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let y = 0; y < H; y += 8) {
      ctx.fillRect(0, y, W, 2);
    }

    // Equalizer bars along bottom
    const barCount = 32;
    const barW = W / barCount;
    const energy = this.currentSinger ? 0.42 + this.localMicLevel * 0.75 : 0.16;
    for (let i = 0; i < barCount; i += 1) {
      const wave =
        Math.abs(Math.sin(timeSec * 3.8 + i * 0.48)) * 0.65 +
        Math.abs(Math.cos(timeSec * 2.1 + i * 0.9)) * 0.35;
      const bh = Math.max(10, wave * 110 * energy);
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(56,189,248,0.45)' : i % 3 === 1 ? 'rgba(245,158,11,0.42)' : 'rgba(244,63,94,0.38)';
      ctx.fillRect(i * barW + 4, H - bh - 12, barW - 8, bh);
    }

    if (!this.currentSinger) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 28px system-ui, sans-serif';
      ctx.fillText('PHÒNG HÁT KARAOKE 3D TOÀN SERVER', W / 2, 165);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 56px system-ui, sans-serif';
      ctx.fillText('SÂN KHẤU ĐANG TRỐNG', W / 2, 240);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 26px system-ui, sans-serif';
      ctx.fillText('Bước lên bậc thang hoặc bấm "Đăng ký hát" để tỏa sáng!', W / 2, 310);
    } else {
      const singer = this.currentSinger;
      const song = KARAOKE_SONGS.find((s) => s.id === singer.songId);
      const elapsedSec = Math.max(
        0,
        (Date.now() + this.serverTimeOffsetMs - singer.startedAt) / 1000
      );
      const { lines, activeIndex } = getActiveLyricIndex(
        song,
        singer.customLyrics,
        elapsedSec,
        singer.durationSec
      );

      // Header badge
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillText(`♪  ${singer.userName.toUpperCase()}  •  ${singer.songTitle}`, W / 2, 86);

      // Progress bar (chỉ hiện khi bài hát có thời lượng xác định)
      if (singer.durationSec > 0) {
        const pct = Math.min(1, elapsedSec / singer.durationSec);
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(160, 114, W - 320, 8);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(160, 114, (W - 320) * pct, 8);
      }

      // Active & next lyric lines
      const curLine = activeIndex >= 0 ? lines[activeIndex] : 'Đang cất tiếng hát...';
      const nextLine = activeIndex >= 0 && activeIndex + 1 < lines.length ? lines[activeIndex + 1] : '';

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 44px system-ui, sans-serif';
      ctx.fillText(curLine, W / 2, 232, W - 110);

      if (nextLine) {
        ctx.fillStyle = 'rgba(226,232,240,0.6)';
        ctx.font = '500 30px system-ui, sans-serif';
        ctx.fillText(nextLine, W / 2, 306, W - 140);
      }
    }

    this.stageScreenTex.needsUpdate = true;
  }

  private bindEvents() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('message', this.handleWindowMessage);
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    el.addEventListener('wheel', this.handleWheel, { passive: true });
  }

  private handleWindowMessage = (e: MessageEvent) => {
    if (!this.currentYoutubeVideoId || !this.screenIframe) return;
    // Chỉ nhận sự kiện từ chính iframe đang hiển thị trên sân khấu (bỏ qua iframe cũ/khác)
    if (e.source !== this.screenIframe.contentWindow) return;
    try {
      if (typeof e.origin !== 'string' || !e.origin || e.origin === 'null') return;
      const host = new URL(e.origin).hostname;
      if (!/youtube(-nocookie)?\.com$/i.test(host)) {
        return;
      }
      const data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      if (!data || typeof data !== 'object') return;

      if (data.event === 'infoDelivery' && data.info && typeof data.info === 'object') {
        if (typeof data.info.duration === 'number' && data.info.duration > 0) {
          this.youtubeDuration = data.info.duration;
        }
        if (typeof data.info.currentTime === 'number' && data.info.currentTime >= 0) {
          this.youtubeLastTime = data.info.currentTime;
        }
      }

      // YouTube IFrame API: info === 0 hoặc info.playerState === 0 nghĩa là kết thúc
      const state =
        data.event === 'onStateChange'
          ? Number(data.info)
          : data.event === 'infoDelivery' && data.info && typeof data.info.playerState === 'number'
            ? Number(data.info.playerState)
            : NaN;

      if (state === 1) {
        this.youtubeHasPlayed = true;
        return;
      }

      if (state === 0 && !this.youtubeEndFired) {
        // Bỏ qua các tín hiệu kết thúc giả (chưa từng phát, vừa mở iframe, quảng cáo kết thúc, hoặc chưa gần cuối video)
        if (!this.youtubeHasPlayed) return;
        if (Date.now() - this.youtubeLoadedAtMs < 8000) return;
        if (
          this.youtubeDuration > 0 &&
          this.youtubeLastTime < Math.max(0, this.youtubeDuration - 5)
        ) {
          return;
        }
        this.youtubeEndFired = true;
        this.callbacks.onScreenVideoEnded?.(this.currentYoutubeVideoId);
      }
    } catch {
      // ignore non-JSON or invalid origin messages
    }
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
      if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
      this.keys.add(k);
      if (k === ' ') this.jumpLocal();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private handlePointerDown = (e: PointerEvent) => {
    this.isDragging = true;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.dragLastX;
    const dy = e.clientY - this.dragLastY;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;
    this.cameraYaw -= dx * 0.0065;
    this.cameraPitch = Math.max(0.08, Math.min(0.85, this.cameraPitch + dy * 0.0045));
  };

  private handlePointerUp = () => {
    this.isDragging = false;
  };

  private handleWheel = (e: WheelEvent) => {
    this.cameraDist = Math.max(4.0, Math.min(14.5, this.cameraDist + e.deltaY * 0.005));
  };

  public setScreenVideo(videoId: string | null, startSec = 0, playKey?: string) {
    const cleanId = videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId) ? videoId : null;
    const nextKey = cleanId ? `${cleanId}|${playKey || ''}` : '';
    if (cleanId === this.currentYoutubeVideoId && nextKey === this.currentYoutubePlayKey) return;
    const safeStart = Math.max(0, Math.floor(startSec));

    // Nếu cùng video ID nhưng đổi lượt phát/thời điểm bắt đầu thì tua về đúng mốc thay vì tạo lại iframe
    if (cleanId && cleanId === this.currentYoutubeVideoId && this.screenIframe?.contentWindow) {
      this.currentYoutubePlayKey = nextKey;
      this.currentYoutubeStartSec = safeStart;
      this.youtubeHasPlayed = false;
      this.youtubeLastTime = safeStart;
      this.youtubeLoadedAtMs = Date.now();
      this.youtubeEndFired = false;
      try {
        this.screenIframe.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: 'seekTo', args: [safeStart, true] }),
          '*'
        );
        this.screenIframe.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
          '*'
        );
        this.setScreenVideoMuted(this.youtubeMuted);
      } catch {
        // ignore cross-origin postMessage failure
      }
      return;
    }

    this.currentYoutubeVideoId = cleanId;
    this.currentYoutubePlayKey = nextKey;
    this.currentYoutubeStartSec = safeStart;
    this.youtubeHasPlayed = false;
    this.youtubeLastTime = safeStart;
    this.youtubeDuration = 0;
    this.youtubeLoadedAtMs = Date.now();
    this.youtubeEndFired = false;

    if (!cleanId) {
      if (this.screenIframe) {
        this.screenIframe.src = 'about:blank';
        this.screenIframe.remove();
        this.screenIframe = null;
      }
      this.screenCssObject.visible = false;
      this.screenMesh.material = this.screenCanvasMat;
      this.screenMesh.renderOrder = 0;
      this.setScreenVideoInteractive(false);
      return;
    }

    const params = new URLSearchParams({
      autoplay: '1',
      mute: this.youtubeMuted ? '1' : '0',
      rel: '0',
      modestbranding: '1',
      playsinline: '1',
      enablejsapi: '1',
      controls: '1',
      start: String(this.currentYoutubeStartSec),
    });
    if (typeof window !== 'undefined' && window.location?.origin) {
      params.set('origin', window.location.origin);
    }
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${cleanId}?${params.toString()}`;
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = '0';
    iframe.style.display = 'block';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    iframe.allowFullscreen = true;
    iframe.title = 'Video YouTube trên sân khấu 3D';
    iframe.addEventListener('load', () => {
      try {
        iframe.contentWindow?.postMessage(JSON.stringify({ event: 'listening' }), '*');
        // Áp lại trạng thái tắt/bật tiếng hiện tại sau khi iframe tải xong để không bị mất lệnh bấm sớm
        iframe.contentWindow?.postMessage(
          JSON.stringify({
            event: 'command',
            func: this.youtubeMuted ? 'mute' : 'unMute',
            args: [],
          }),
          '*'
        );
      } catch {
        // ignore cross-origin postMessage error
      }
    });

    this.screenIframeWrap.innerHTML = '';
    this.screenIframeWrap.appendChild(iframe);
    this.screenIframe = iframe;
    this.screenCssObject.visible = true;
    this.screenMesh.material = this.screenPunchMat;
    this.screenMesh.renderOrder = -10;
  }

  public setScreenVideoMuted(muted: boolean) {
    this.youtubeMuted = muted;
    if (this.screenIframe?.contentWindow) {
      try {
        this.screenIframe.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: muted ? 'mute' : 'unMute', args: [] }),
          '*'
        );
      } catch {
        // ignore cross-origin postMessage failure
      }
    }
  }

  public setScreenVideoInteractive(interactive: boolean) {
    this.youtubeInteractive = interactive;
    if (interactive && this.currentYoutubeVideoId) {
      this.cssRenderer.domElement.style.zIndex = '5';
      this.cssRenderer.domElement.style.pointerEvents = 'auto';
      this.renderer.domElement.style.pointerEvents = 'none';
    } else {
      this.cssRenderer.domElement.style.zIndex = '0';
      this.cssRenderer.domElement.style.pointerEvents = 'none';
      this.renderer.domElement.style.pointerEvents = 'auto';
    }
  }

  private handleResize() {
    if (this.disposed) return;
    const w = Math.max(320, this.container.clientWidth || 960);
    const h = Math.max(240, this.container.clientHeight || 540);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.cssRenderer.setSize(w, h);
  }

  private animateAvatarRig(rig: AvatarRig, dt: number, isMoving: boolean) {
    const t = this.elapsedTotal;
    // Jump physics
    if (rig.jumpY > 0 || rig.jumpVel > 0) {
      rig.jumpY += rig.jumpVel * dt;
      rig.jumpVel -= 14.5 * dt;
      if (rig.jumpY <= 0) {
        rig.jumpY = 0;
        rig.jumpVel = 0;
      }
    }
    rig.bodyGroup.position.y = rig.jumpY;

    // Chat bubble expiry
    if (rig.chatSprite.visible && t > rig.chatExpiresAt) {
      rig.chatSprite.visible = false;
    }

    if (isMoving) {
      rig.walkPhase += dt * 10.5;
      const swing = Math.sin(rig.walkPhase) * 0.55;
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;
      rig.leftArm.rotation.x = -swing * 0.65;
      rig.rightArm.rotation.x = rig.isSinging || rig.onStage ? -0.9 : swing * 0.65;
      rig.bodyGroup.position.y += Math.abs(Math.sin(rig.walkPhase)) * 0.05;
      rig.bodyGroup.rotation.z = 0;
      return;
    }

    rig.leftLeg.rotation.x *= 0.82;
    rig.rightLeg.rotation.x *= 0.82;

    if (rig.isSinging || rig.emote === 'sing') {
      rig.bodyGroup.position.y += Math.abs(Math.sin(t * 4.2)) * (0.04 + rig.micLevel * 0.05);
      rig.bodyGroup.rotation.z = Math.sin(t * 2.1) * 0.06;
      rig.bodyGroup.rotation.y *= 0.85;
      rig.rightArm.rotation.x = -1.15 + Math.sin(t * 5) * 0.12;
      rig.leftArm.rotation.x = -0.35 + Math.sin(t * 3.1) * 0.28;
      rig.crownGroup.rotation.y = t * 1.4;
    } else if (rig.emote === 'dance') {
      rig.bodyGroup.position.y += Math.abs(Math.sin(t * 7.8)) * 0.18;
      rig.bodyGroup.rotation.z = Math.sin(t * 3.9) * 0.18;
      rig.bodyGroup.rotation.y = Math.sin(t * 3.9) * 0.35;
      rig.leftArm.rotation.x = -1.85 + Math.sin(t * 7.8) * 0.55;
      rig.rightArm.rotation.x = -1.85 - Math.sin(t * 7.8) * 0.55;
      rig.leftArm.rotation.z = 0.25 + Math.cos(t * 3.9) * 0.2;
      rig.rightArm.rotation.z = -0.25 - Math.cos(t * 3.9) * 0.2;
      rig.leftLeg.rotation.x = Math.sin(t * 7.8) * 0.35;
      rig.rightLeg.rotation.x = -Math.sin(t * 7.8) * 0.35;
    } else if (rig.emote === 'clap') {
      rig.leftArm.rotation.x = -1.25;
      rig.rightArm.rotation.x = -1.25;
      rig.leftArm.rotation.z = 0.15 + Math.abs(Math.sin(t * 11)) * 0.28;
      rig.rightArm.rotation.z = -0.15 - Math.abs(Math.sin(t * 11)) * 0.28;
      rig.bodyGroup.position.y += Math.abs(Math.sin(t * 5.5)) * 0.05;
      rig.bodyGroup.rotation.z = 0;
      rig.bodyGroup.rotation.y *= 0.85;
    } else if (rig.emote === 'cheer') {
      rig.leftArm.rotation.x = -2.55 + Math.sin(t * 10) * 0.28;
      rig.rightArm.rotation.x = -2.55 - Math.sin(t * 10) * 0.28;
      rig.bodyGroup.position.y += Math.abs(Math.sin(t * 8.5)) * 0.16;
      rig.bodyGroup.rotation.z = Math.sin(t * 5) * 0.08;
      rig.bodyGroup.rotation.y *= 0.85;
    } else {
      // Relaxed idle breathing
      rig.leftArm.rotation.x *= 0.85;
      rig.rightArm.rotation.x *= 0.85;
      rig.leftArm.rotation.z *= 0.85;
      rig.rightArm.rotation.z *= 0.85;
      rig.bodyGroup.rotation.z *= 0.85;
      rig.bodyGroup.rotation.y *= 0.85;
      rig.bodyGroup.position.y += Math.sin(t * 2.2) * 0.015;
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;
    const nowMs = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastTimeMs) / 1000));
    this.lastTimeMs = nowMs;
    this.elapsedTotal += dt;

    // Update animated concert lights & disco ball
    const pulse = this.currentSinger ? 1 + Math.sin(this.elapsedTotal * 7.5) * 0.14 : 1;
    this.discoBall.rotation.y += dt * (this.currentSinger ? 0.9 : 0.35);
    this.spotlightGroups.forEach((sp) => {
      sp.group.rotation.z = Math.sin(this.elapsedTotal * 0.9 + sp.phase) * 0.38;
      sp.group.rotation.x = Math.cos(this.elapsedTotal * 0.65 + sp.phase) * 0.22 - 0.18;
      sp.beamMat.opacity = this.currentSinger ? 0.14 : 0.065;
    });
    this.wooferRings.forEach((ring) => {
      ring.scale.setScalar(pulse);
    });
    if (this.currentSinger) {
      this.stageLedMat.color.set('#f59e0b');
      this.stageLedMat.emissive.set('#f59e0b');
      this.stageLedMat.emissiveIntensity = 1.6 + Math.sin(this.elapsedTotal * 6) * 0.55;
    } else {
      this.stageLedMat.color.set('#38bdf8');
      this.stageLedMat.emissive.set('#38bdf8');
      this.stageLedMat.emissiveIntensity = 1.2;
    }

    // Update stage LED canvas ~6fps when no YouTube video is playing
    if (!this.currentYoutubeVideoId && nowMs - this.lastScreenDrawMs > 160) {
      this.lastScreenDrawMs = nowMs;
      this.updateStageScreen(this.elapsedTotal);
    }

    // Move local avatar from WASD / arrow / touch joystick relative to camera yaw
    const localRig = this.avatars.get(this.localUserId);
    let localMoving = false;
    if (localRig) {
      let ix = this.touchMove.x;
      let iz = this.touchMove.z;
      if (this.keys.has('w') || this.keys.has('arrowup')) iz -= 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) iz += 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) ix -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) ix += 1;

      const len = Math.hypot(ix, iz);
      if (len > 0.05) {
        localMoving = true;
        ix /= Math.max(1, len);
        iz /= Math.max(1, len);

        const sinY = Math.sin(this.cameraYaw);
        const cosY = Math.cos(this.cameraYaw);
        const worldDx = ix * cosY + iz * sinY;
        const worldDz = -ix * sinY + iz * cosY;

        const speed = 5.4;
        const nextX = Math.max(
          KARAOKE_ROOM_BOUNDS.minX,
          Math.min(KARAOKE_ROOM_BOUNDS.maxX, localRig.group.position.x + worldDx * speed * dt)
        );
        const nextZ = Math.max(
          Math.max(KARAOKE_ROOM_BOUNDS.minZ, -9.2),
          Math.min(KARAOKE_ROOM_BOUNDS.maxZ, localRig.group.position.z + worldDz * speed * dt)
        );

        // Ngăn nhân vật xuyên cạnh sân khấu (phải đi lên từ cầu thang ở giữa)
        const s = KARAOKE_STAGE_BOUNDS;
        const st = KARAOKE_STAIRS_BOUNDS;
        const curOnStage = localRig.group.position.y >= s.height - 0.15;
        const tryingFrontWall =
          !curOnStage &&
          nextZ <= s.maxZ &&
          localRig.group.position.z > s.maxZ &&
          nextX >= s.minX - 0.25 &&
          nextX <= s.maxX + 0.25 &&
          !(nextX >= st.minX && nextX <= st.maxX);
        const safeZ = tryingFrontWall ? s.maxZ + 0.12 : nextZ;

        const nextY = getKaraokeGroundHeight(nextX, safeZ);
        localRig.group.position.set(nextX, nextY, safeZ);
        localRig.targetPos.set(nextX, nextY, safeZ);
        localRig.group.rotation.y = Math.atan2(worldDx, worldDz);
        localRig.targetRotY = localRig.group.rotation.y;
        localRig.onStage = nextY >= s.height - 0.1;
        this.localEmoteOverride = null;
      }

      if (this.localEmoteOverride && this.elapsedTotal > this.localEmoteOverride.until) {
        this.localEmoteOverride = null;
      }
      localRig.micLevel = this.localMicLevel;
      const desiredEmote: KaraokeEmote = localMoving
        ? 'walk'
        : localRig.isSinging
          ? 'sing'
          : this.localEmoteOverride?.emote || 'idle';
      localRig.emote = desiredEmote;

      const distToMic = Math.hypot(
        localRig.group.position.x - KARAOKE_STAGE_MIC_SPOT.x,
        localRig.group.position.z - KARAOKE_STAGE_MIC_SPOT.z
      );
      const nearMic = localRig.onStage && distToMic < 2.2;
      if (nearMic !== this.lastNearMic) {
        this.lastNearMic = nearMic;
        this.callbacks.onNearMicChange?.(nearMic);
      }

      // Throttled position sync to server (~12 Hz max while moving)
      const stateKey = `${localRig.group.position.x.toFixed(2)}|${localRig.group.position.z.toFixed(2)}|${localRig.group.rotation.y.toFixed(2)}|${desiredEmote}`;
      if (nowMs - this.lastNetEmitMs > 85 && stateKey !== this.lastEmittedStateKey) {
        this.lastNetEmitMs = nowMs;
        this.lastEmittedStateKey = stateKey;
        this.callbacks.onLocalMove({
          x: localRig.group.position.x,
          y: localRig.group.position.y,
          z: localRig.group.position.z,
          rotY: localRig.group.rotation.y,
          emote: desiredEmote,
          onStage: localRig.onStage,
        });
      }

      // Smooth camera follow / stage showcase angle
      if (this.cameraMode === 'stage') {
        const targetCam = new THREE.Vector3(
          Math.sin(this.elapsedTotal * 0.18) * 3.8,
          3.4,
          1.4
        );
        this.camera.position.lerp(targetCam, Math.min(1, dt * 3));
        this.camera.lookAt(0, 2.35, -6.5);
      } else {
        const focus = new THREE.Vector3(
          localRig.group.position.x,
          localRig.group.position.y + 1.75,
          localRig.group.position.z
        );
        const cx = focus.x + Math.sin(this.cameraYaw) * Math.cos(this.cameraPitch) * this.cameraDist;
        const cy = Math.max(1.2, focus.y + Math.sin(this.cameraPitch) * this.cameraDist);
        const cz = focus.z + Math.cos(this.cameraYaw) * Math.cos(this.cameraPitch) * this.cameraDist;
        const desiredCam = new THREE.Vector3(
          Math.max(-11.4, Math.min(11.4, cx)),
          Math.min(7.0, cy),
          Math.max(-9.9, Math.min(10.3, cz))
        );
        this.camera.position.lerp(desiredCam, Math.min(1, dt * 7.5));
        this.camera.lookAt(focus);
      }
    }

    // Interpolate all remote avatars & animate limbs
    this.avatars.forEach((rig, uid) => {
      let moving = false;
      if (uid === this.localUserId) {
        moving = localMoving;
      } else {
        const dist = rig.group.position.distanceTo(rig.targetPos);
        moving = dist > 0.08 || rig.emote === 'walk';
        rig.group.position.lerp(rig.targetPos, Math.min(1, dt * 10));
        let dRot = rig.targetRotY - rig.group.rotation.y;
        while (dRot > Math.PI) dRot -= Math.PI * 2;
        while (dRot < -Math.PI) dRot += Math.PI * 2;
        rig.group.rotation.y += dRot * Math.min(1, dt * 10);
      }
      this.animateAvatarRig(rig, dt, moving);
    });

    // Update rising reaction particles
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.sprite);
        (p.sprite.material as THREE.SpriteMaterial).dispose();
        this.particles.splice(i, 1);
      } else {
        p.sprite.position.addScaledVector(p.vel, dt);
        const alpha = 1 - p.life / p.maxLife;
        (p.sprite.material as THREE.SpriteMaterial).opacity = alpha;
      }
    }

    if (this.currentYoutubeVideoId) {
      this.camera.updateMatrixWorld();
      this.screenCssObject.visible = this.camera.position.z > -9.68 || this.youtubeInteractive;
      this.cssRenderer.render(this.cssScene, this.camera);
    } else if (this.screenCssObject.visible) {
      this.screenCssObject.visible = false;
    }

    this.renderer.render(this.scene, this.camera);
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('message', this.handleWindowMessage);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('wheel', this.handleWheel);

    if (this.screenIframe) {
      this.screenIframe.src = 'about:blank';
      this.screenIframe.remove();
      this.screenIframe = null;
    }
    this.avatars.forEach((rig) => {
      this.disposeAvatarRig(rig);
    });
    this.avatars.clear();
    this.particles.forEach((p) => {
      this.scene.remove(p.sprite);
      (p.sprite.material as THREE.SpriteMaterial).dispose();
    });
    this.particles = [];
    Object.values(this.reactionTextures).forEach((t) => t.dispose());
    this.stageScreenTex.dispose();
    this.screenPunchMat.dispose();
    this.screenCanvasMat.dispose();
    this.pmremGenerator.dispose();
    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => mat?.dispose?.());
      }
    });
    this.renderer.dispose();
  }
}
