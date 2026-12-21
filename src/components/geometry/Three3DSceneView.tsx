import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Download,
  Compass,
  Minimize2,
  Play,
  Pause,
  Check,
  X,
  Pencil,
  Ruler,
  Lock,
  Sparkles,
  Loader2,
  Image as ImageIcon,
} from 'lucide-react';
import {
  solveProportionalShape,
  getShapeEdgeDescriptors,
  makeEdgeKey,
  dist3D,
  SolverShapeKind,
  Vec3,
} from './geometryLengthSolver';
import {
  Ai3DGeometryPlan,
  generate3DGeometryPlanWithLiki,
} from '../../services/likiAiService';

export type ThreeShapeType =
  | 'pyramid_s_abcd'
  | 'pyramid_s_abc'
  | 'cone_revolution'
  | 'cylinder_revolution'
  | 'prism_tri'
  | 'cube_poly'
  | 'surface_paraboloid'
  | 'surface_saddle';

export type PyramidBaseType = 'parallelogram' | 'trapezoid' | 'quadrilateral';
export type TrapezoidVariant = 'normal' | 'isosceles' | 'right';

interface Three3DSceneViewProps {
  onExportSnapshot?: (dataUrl: string, title: string) => void;
  currentUserId?: string;
}

const PYRAMID_BASE_LABELS: Record<PyramidBaseType, string> = {
  parallelogram: 'Hình bình hành',
  trapezoid: 'Hình thang',
  quadrilateral: 'Tứ giác',
};

const TRAPEZOID_VARIANT_LABELS: Record<TrapezoidVariant, string> = {
  normal: 'Thang thường',
  isosceles: 'Thang cân',
  right: 'Thang vuông',
};

const disposeMaterialResources = (mat: THREE.Material) => {
  const rec = mat as unknown as Record<string, unknown>;
  const mapKeys = [
    'map',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'aoMap',
    'emissiveMap',
    'alphaMap',
    'bumpMap',
    'displacementMap',
    'envMap',
    'specularMap',
  ];
  mapKeys.forEach((key) => {
    const tex = rec[key];
    if (tex && typeof (tex as THREE.Texture).dispose === 'function') {
      (tex as THREE.Texture).dispose();
    }
  });
  mat.dispose();
};

const disposeObjectTree = (root: THREE.Object3D) => {
  root.traverse((obj) => {
    const meshLike = obj as THREE.Mesh;
    if (meshLike.geometry && typeof meshLike.geometry.dispose === 'function') {
      meshLike.geometry.dispose();
    }
    const mat = (meshLike as { material?: THREE.Material | THREE.Material[] }).material;
    if (mat) {
      if (Array.isArray(mat)) {
        mat.forEach(disposeMaterialResources);
      } else {
        disposeMaterialResources(mat);
      }
    }
  });
  while (root.children.length > 0) {
    root.remove(root.children[0]);
  }
};

export const Three3DSceneView: React.FC<Three3DSceneViewProps> = ({
  onExportSnapshot,
  currentUserId,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // UI Control states
  const [currentShape, setCurrentShape] = useState<ThreeShapeType>('pyramid_s_abcd');
  const [pyramidBaseType, setPyramidBaseType] = useState<PyramidBaseType>('parallelogram');
  const [trapezoidVariant, setTrapezoidVariant] = useState<TrapezoidVariant>('normal');
  const [customVertexNames, setCustomVertexNames] = useState<Record<string, string>>({});
  const [editingVertex, setEditingVertex] = useState<{ key: string; currentName: string } | null>(null);
  const [vertexNameDraft, setVertexNameDraft] = useState<string>('');
  const [vertexRenameError, setVertexRenameError] = useState<string | null>(null);
  const [isHoveringVertex, setIsHoveringVertex] = useState<boolean>(false);
  const [wireframeMode, setWireframeMode] = useState<boolean>(false);
  const [showSectionPlane, setShowSectionPlane] = useState<boolean>(true);
  const [showCoordinateAxes, setShowCoordinateAxes] = useState<boolean>(true);
  const [showHeightPillar, setShowHeightPillar] = useState<boolean>(true);
  const [autoRotate, setAutoRotate] = useState<boolean>(true);
  const [roughnessVal] = useState<number>(0.25);
  const [opacityVal, setOpacityVal] = useState<number>(0.75);
  const [isDockCollapsed, setIsDockCollapsed] = useState<boolean>(false);
  const [snapshotSuccess, setSnapshotSuccess] = useState<boolean>(false);
  const [showLengthPanel, setShowLengthPanel] = useState<boolean>(false);
  const [constrainedLengths, setConstrainedLengths] = useState<Record<string, number>>({});
  const [lengthDrafts, setLengthDrafts] = useState<Record<string, string>>({});
  const [lengthUnitScale, setLengthUnitScale] = useState<number>(0.75);
  const [lengthWarning, setLengthWarning] = useState<string | null>(null);
  const [solvedVerts, setSolvedVerts] = useState<Record<string, Vec3> | null>(null);

  // AI LIKI 3D popover state
  const [isAiPanelOpen, setIsAiPanelOpen] = useState<boolean>(false);
  const [aiPrompt, setAiPrompt] = useState<string>('');
  const [aiImageUrl, setAiImageUrl] = useState<string>('');
  const [isAiLoading, setIsAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiExtractedText, setAiExtractedText] = useState<string>('');
  const [isAiDragOver, setIsAiDragOver] = useState<boolean>(false);
  const [aiOverlay, setAiOverlay] = useState<{
    points: Array<{ name: string; x: number; y: number; z: number; color: string }>;
    lines: Array<{ p1: Vec3; p2: Vec3; style: 'solid' | 'dashed'; color: string }>;
    planes: Array<{ vertices: Vec3[]; color: number; stroke: number; opacity: number }>;
  } | null>(null);
  const aiImageInputRef = useRef<HTMLInputElement>(null);

  // References for live 3D mutations without React re-renders
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const subjectGroupRef = useRef<THREE.Group | null>(null);
  const clickableVerticesRef = useRef<THREE.Object3D[]>([]);
  const raycasterRef = useRef<THREE.Raycaster>(new THREE.Raycaster());
  const mouseVecRef = useRef<THREE.Vector2>(new THREE.Vector2());
  const lastHoverCheckRef = useRef<number>(0);
  const customVertexNamesRef = useRef<Record<string, string>>(customVertexNames);
  const animFrameIdRef = useRef<number | null>(null);
  const isSoftwareGlRef = useRef<boolean>(false);
  const autoRotateRef = useRef<boolean>(autoRotate);
  const isDraggingRef = useRef<boolean>(false);
  const hasDraggedRef = useRef<boolean>(false);
  const pointerDownPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const prevMousePosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const sphericalRef = useRef<THREE.Spherical>(new THREE.Spherical(7.6, Math.PI / 3, Math.PI / 4));
  const targetSphericalRef = useRef<THREE.Spherical>(new THREE.Spherical(7.6, Math.PI / 3, Math.PI / 4));

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    customVertexNamesRef.current = customVertexNames;
  }, [customVertexNames]);

  // Procedural Contact Shadow Texture Generator (Zero external 404 dependencies)
  const createContactShadowTexture = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const gradient = ctx.createRadialGradient(128, 128, 10, 128, 128, 120);
      gradient.addColorStop(0, 'rgba(15, 23, 42, 0.7)');
      gradient.addColorStop(0.4, 'rgba(15, 23, 42, 0.35)');
      gradient.addColorStop(0.8, 'rgba(15, 23, 42, 0.08)');
      gradient.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 256, 256);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };

  // Procedural Canvas Sprite for 3D Vertex Labels
  const createVertexLabelSprite = (
    text: string,
    textColor = '#f8fafc',
    bgColor = 'rgba(15, 23, 42, 0.88)',
    borderColor = 'rgba(56, 189, 248, 0.65)'
  ) => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 128, 128);
      ctx.beginPath();
      ctx.arc(64, 64, 42, 0, Math.PI * 2);
      ctx.fillStyle = bgColor;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = borderColor;
      ctx.stroke();

      ctx.fillStyle = textColor;
      ctx.font = 'bold 46px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 64, 66);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(0.5, 0.5, 1);
    sprite.renderOrder = 20;
    return sprite;
  };

  // Helper to add a crisp edge segment between two 3D vertices
  const addEdgeSegments = (
    group: THREE.Group,
    pairs: [THREE.Vector3, THREE.Vector3][],
    colorHex: number,
    opacity = 0.95
  ) => {
    const positions = new Float32Array(pairs.length * 6);
    pairs.forEach(([a, b], idx) => {
      const offset = idx * 6;
      positions[offset] = a.x;
      positions[offset + 1] = a.y;
      positions[offset + 2] = a.z;
      positions[offset + 3] = b.x;
      positions[offset + 4] = b.y;
      positions[offset + 5] = b.z;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: opacity < 1,
      opacity,
    });
    group.add(new THREE.LineSegments(geo, mat));
  };

  const mapToSolverShape = (shape: ThreeShapeType): SolverShapeKind | null => {
    switch (shape) {
      case 'pyramid_s_abcd':
        return 'pyramid_quad';
      case 'pyramid_s_abc':
        return 'pyramid_tri';
      case 'prism_tri':
        return 'prism';
      case 'cube_poly':
        return 'cube';
      case 'cone_revolution':
        return 'cone';
      case 'cylinder_revolution':
        return 'cylinder';
      default:
        return null;
    }
  };

  const getDefaultBaseVerts = (
    shapeType: ThreeShapeType,
    baseVariant: PyramidBaseType,
    trapVariant: TrapezoidVariant
  ): Record<string, Vec3> => {
    if (shapeType === 'pyramid_s_abcd') {
      const h = 2.72;
      const baseCorners: [number, number][] =
        baseVariant === 'trapezoid'
          ? trapVariant === 'isosceles'
            ? [
                [-1.75, 1.15],
                [1.75, 1.15],
                [0.9, -1.15],
                [-0.9, -1.15],
              ]
            : trapVariant === 'right'
            ? [
                [-1.55, 1.15],
                [1.8, 1.15],
                [0.65, -1.15],
                [-1.55, -1.15],
              ]
            : [
                [-1.8, 1.15],
                [1.55, 1.15],
                [0.95, -1.15],
                [-0.75, -1.15],
              ]
          : baseVariant === 'quadrilateral'
          ? [
              [-1.65, 1.15],
              [1.35, 1.45],
              [1.85, -0.85],
              [-0.85, -1.35],
            ]
          : [
              [-1.55, 1.15],
              [1.15, 1.15],
              [1.55, -1.15],
              [-1.15, -1.15],
            ];
      return {
        S: { x: 0, y: h, z: 0 },
        A: { x: baseCorners[0][0], y: 0, z: baseCorners[0][1] },
        B: { x: baseCorners[1][0], y: 0, z: baseCorners[1][1] },
        C: { x: baseCorners[2][0], y: 0, z: baseCorners[2][1] },
        D: { x: baseCorners[3][0], y: 0, z: baseCorners[3][1] },
      };
    }
    if (shapeType === 'pyramid_s_abc') {
      return {
        S: { x: 0, y: 2.72, z: 0.15 },
        A: { x: -1.65, y: 0, z: 1.05 },
        B: { x: 1.65, y: 0, z: 1.05 },
        C: { x: 0.15, y: 0, z: -1.55 },
      };
    }
    if (shapeType === 'prism_tri') {
      const h = 2.37;
      return {
        A: { x: -1.45, y: 0, z: 1.0 },
        B: { x: 1.45, y: 0, z: 1.0 },
        C: { x: 0.1, y: 0, z: -1.35 },
        A1: { x: -1.45, y: h, z: 1.0 },
        B1: { x: 1.45, y: h, z: 1.0 },
        C1: { x: 0.1, y: h, z: -1.35 },
      };
    }
    if (shapeType === 'cube_poly') {
      const s = 1.1;
      const h = 2.2;
      return {
        A: { x: -s, y: 0, z: s },
        B: { x: s, y: 0, z: s },
        C: { x: s, y: 0, z: -s },
        D: { x: -s, y: 0, z: -s },
        A1: { x: -s, y: h, z: s },
        B1: { x: s, y: h, z: s },
        C1: { x: s, y: h, z: -s },
        D1: { x: -s, y: h, z: -s },
      };
    }
    if (shapeType === 'cone_revolution') {
      const r = 1.75;
      const h = 3.0;
      return {
        S: { x: 0, y: h, z: 0 },
        O: { x: 0, y: 0, z: 0 },
        A: { x: -r, y: 0, z: 0 },
        B: { x: r, y: 0, z: 0 },
      };
    }
    if (shapeType === 'cylinder_revolution') {
      const r = 1.45;
      const h = 2.55;
      return {
        O: { x: 0, y: 0, z: 0 },
        O1: { x: 0, y: h, z: 0 },
        A: { x: -r, y: 0, z: 0 },
        B: { x: r, y: 0, z: 0 },
        A1: { x: -r, y: h, z: 0 },
        B1: { x: r, y: h, z: 0 },
      };
    }
    return {};
  };

  // Build Procedural Composite Subjects
  const buildSubject = (
    shapeType: ThreeShapeType,
    baseVariant: PyramidBaseType,
    trapVariant: TrapezoidVariant,
    group: THREE.Group,
    vertexOverrides: Record<string, string> = customVertexNamesRef.current,
    vertsOverride: Record<string, Vec3> | null = solvedVerts
  ) => {
    clickableVerticesRef.current = [];
    disposeObjectTree(group);

    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(5.5, 5.5);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.01;
    group.add(shadowMesh);

    // Coordinate grid on base
    const gridHelper = new THREE.GridHelper(6, 12, 0x3b82f6, 0x1e293b);
    gridHelper.position.y = 0.018;
    group.add(gridHelper);

    // Coordinate Axes Oxyz with arrows
    if (showCoordinateAxes) {
      const axesGroup = new THREE.Group();
      const axisLen = 3.2;

      const xMat = new THREE.MeshStandardMaterial({ color: 0xef4444, metalness: 0.4, roughness: 0.25 });
      const xShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, axisLen, 16), xMat);
      xShaft.position.set(axisLen / 2, 0.025, 0);
      xShaft.rotation.z = -Math.PI / 2;
      const xCone = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.2, 16), xMat);
      xCone.position.set(axisLen, 0.025, 0);
      xCone.rotation.z = -Math.PI / 2;
      const xLbl = createVertexLabelSprite('x', '#fca5a5', 'rgba(127, 29, 29, 0.88)', '#ef4444');
      xLbl.position.set(axisLen + 0.3, 0.12, 0);
      xLbl.scale.set(0.38, 0.38, 1);

      const yMat = new THREE.MeshStandardMaterial({ color: 0x10b981, metalness: 0.4, roughness: 0.25 });
      const yShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, axisLen, 16), yMat);
      yShaft.position.set(0, axisLen / 2, 0);
      const yCone = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.2, 16), yMat);
      yCone.position.set(0, axisLen, 0);
      const yLbl = createVertexLabelSprite('z', '#6ee7b7', 'rgba(6, 78, 59, 0.88)', '#10b981');
      yLbl.position.set(0, axisLen + 0.3, 0);
      yLbl.scale.set(0.38, 0.38, 1);

      const zMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, metalness: 0.4, roughness: 0.25 });
      const zShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, axisLen, 16), zMat);
      zShaft.position.set(0, 0.025, axisLen / 2);
      zShaft.rotation.x = Math.PI / 2;
      const zCone = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.2, 16), zMat);
      zCone.position.set(0, 0.025, axisLen);
      zCone.rotation.x = Math.PI / 2;
      const zLbl = createVertexLabelSprite('y', '#93c5fd', 'rgba(30, 58, 138, 0.88)', '#3b82f6');
      zLbl.position.set(0, 0.12, axisLen + 0.3);
      zLbl.scale.set(0.38, 0.38, 1);

      axesGroup.add(xShaft, xCone, xLbl, yShaft, yCone, yLbl, zShaft, zCone, zLbl);
      group.add(axesGroup);
    }

    const useSoftwareFallback = isSoftwareGlRef.current;

    // Material Library (varied roughness & metalness across parts)
    const glassPBR = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      metalness: 0.08,
      roughness: roughnessVal,
      transparent: true,
      opacity: useSoftwareFallback ? Math.min(0.48, opacityVal) : opacityVal,
      transmission: useSoftwareFallback ? 0 : 0.6,
      ior: 1.5,
      thickness: 0.6,
      clearcoat: 0.8,
      wireframe: wireframeMode,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const baseSlabMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.35,
      roughness: 0.65,
      wireframe: wireframeMode,
    });

    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      metalness: 0.85,
      roughness: 0.18,
      wireframe: wireframeMode,
    });

    const vertexDotMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.35,
      roughness: 0.25,
    });

    const heightPillarMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      metalness: 0.3,
      roughness: 0.25,
      wireframe: wireframeMode,
    });

    const sectionMat = new THREE.MeshPhysicalMaterial({
      color: 0xec4899,
      metalness: 0.15,
      roughness: 0.32,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const getDisplayName = (defaultLabel: string) =>
      vertexOverrides[defaultLabel]?.trim() || defaultLabel;

    const addVertexMarker = (
      pos: THREE.Vector3,
      defaultLabel: string,
      offset: THREE.Vector3,
      isApex = false
    ) => {
      const displayLabel = getDisplayName(defaultLabel);
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(isApex ? 0.1 : 0.065, 20, 20),
        isApex ? accentMat : vertexDotMat
      );
      dot.position.copy(pos);
      dot.userData = { vertexKey: defaultLabel, currentName: displayLabel };
      group.add(dot);

      // Hitbox vô hình rộng hơn để dễ bấm trúng đỉnh trong không gian 3D
      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 12, 12),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      );
      hitMesh.position.copy(pos);
      hitMesh.userData = { vertexKey: defaultLabel, currentName: displayLabel };
      group.add(hitMesh);

      const sprite = createVertexLabelSprite(
        displayLabel,
        isApex ? '#fef3c7' : '#f8fafc',
        isApex ? 'rgba(180, 83, 9, 0.9)' : 'rgba(15, 23, 42, 0.88)',
        isApex ? '#f59e0b' : 'rgba(56, 189, 248, 0.7)'
      );
      sprite.position.copy(pos).add(offset);
      sprite.userData = { vertexKey: defaultLabel, currentName: displayLabel };
      group.add(sprite);

      clickableVerticesRef.current.push(hitMesh, sprite);
    };

    if (shapeType === 'pyramid_s_abcd') {
      const yBase = 0.08;
      const activeVerts =
        vertsOverride && vertsOverride.S && vertsOverride.A && vertsOverride.B && vertsOverride.C && vertsOverride.D
          ? vertsOverride
          : getDefaultBaseVerts(shapeType, baseVariant, trapVariant);

      const baseCorners: [number, number][] = [
        [activeVerts.A.x, activeVerts.A.z],
        [activeVerts.B.x, activeVerts.B.z],
        [activeVerts.C.x, activeVerts.C.z],
        [activeVerts.D.x, activeVerts.D.z],
      ];

      const A = new THREE.Vector3(activeVerts.A.x, yBase + activeVerts.A.y, activeVerts.A.z);
      const B = new THREE.Vector3(activeVerts.B.x, yBase + activeVerts.B.y, activeVerts.B.z);
      const C = new THREE.Vector3(activeVerts.C.x, yBase + activeVerts.C.y, activeVerts.C.z);
      const D = new THREE.Vector3(activeVerts.D.x, yBase + activeVerts.D.y, activeVerts.D.z);
      const S = new THREE.Vector3(activeVerts.S.x, yBase + activeVerts.S.y, activeVerts.S.z);

      // 1. Extruded polygonal base slab aligned flush with top at yBase
      const baseShape = new THREE.Shape();
      baseShape.moveTo(baseCorners[0][0], baseCorners[0][1]);
      for (let i = 1; i < baseCorners.length; i++) {
        baseShape.lineTo(baseCorners[i][0], baseCorners[i][1]);
      }
      baseShape.closePath();

      const baseGeo = new THREE.ExtrudeGeometry(baseShape, {
        depth: 0.06,
        bevelEnabled: false,
      });
      const baseMesh = new THREE.Mesh(baseGeo, baseSlabMat);
      baseMesh.rotation.x = Math.PI / 2;
      baseMesh.position.y = yBase;
      group.add(baseMesh);

      // 2. Lateral glass faces S.ABCD
      const pyramidGeo = new THREE.BufferGeometry();
      const vertices = new Float32Array([
        S.x, S.y, S.z, A.x, A.y, A.z, B.x, B.y, B.z,
        S.x, S.y, S.z, B.x, B.y, B.z, C.x, C.y, C.z,
        S.x, S.y, S.z, C.x, C.y, C.z, D.x, D.y, D.z,
        S.x, S.y, S.z, D.x, D.y, D.z, A.x, A.y, A.z,
      ]);
      pyramidGeo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
      pyramidGeo.computeVertexNormals();
      const pyramidMesh = new THREE.Mesh(pyramidGeo, glassPBR);
      pyramidMesh.renderOrder = 4;
      group.add(pyramidMesh);

      // Crisp wireframe edges
      addEdgeSegments(
        group,
        [
          [S, A],
          [S, B],
          [S, C],
          [S, D],
          [A, B],
          [B, C],
          [C, D],
          [D, A],
        ],
        0xf59e0b
      );
      addEdgeSegments(
        group,
        [
          [A, C],
          [B, D],
        ],
        0x94a3b8,
        0.55
      );

      // 3. Apex S beacon + Vertex labels
      const apexTorus = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 16, 32), accentMat);
      apexTorus.position.copy(S);
      apexTorus.rotation.x = Math.PI / 2;
      group.add(apexTorus);

      addVertexMarker(S, 'S', new THREE.Vector3(0, 0.36, 0), true);
      addVertexMarker(A, 'A', new THREE.Vector3(-0.3, 0.16, 0.25));
      addVertexMarker(B, 'B', new THREE.Vector3(0.3, 0.16, 0.25));
      addVertexMarker(C, 'C', new THREE.Vector3(0.3, 0.16, -0.25));
      addVertexMarker(D, 'D', new THREE.Vector3(-0.3, 0.16, -0.25));

      // 4. Height Pillar SO
      if (showHeightPillar) {
        const pillarH = Math.max(0.15, S.y - yBase);
        const pillarGeo = new THREE.CylinderGeometry(0.028, 0.028, pillarH, 16);
        const pillar = new THREE.Mesh(pillarGeo, heightPillarMat);
        pillar.position.set(S.x, (S.y + yBase) / 2, S.z);
        const footMark = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 16), heightPillarMat);
        footMark.position.set(S.x, yBase + 0.01, S.z);
        const footLabel = createVertexLabelSprite('O', '#fecaca', 'rgba(127, 29, 29, 0.9)', '#ef4444');
        footLabel.position.set(S.x + 0.24, yBase + 0.2, S.z + 0.24);
        footLabel.scale.set(0.42, 0.42, 1);
        group.add(pillar, footMark, footLabel);
      }

      // 5. Section plane (SAC)
      if (showSectionPlane) {
        const secGeo = new THREE.BufferGeometry();
        const secVerts = new Float32Array([
          S.x, S.y, S.z,
          A.x, A.y, A.z,
          C.x, C.y, C.z,
        ]);
        secGeo.setAttribute('position', new THREE.BufferAttribute(secVerts, 3));
        secGeo.computeVertexNormals();
        const secMesh = new THREE.Mesh(secGeo, sectionMat);
        secMesh.renderOrder = 2;
        group.add(secMesh);
      }
    } else if (shapeType === 'pyramid_s_abc') {
      const yBase = 0.08;
      const activeVerts =
        vertsOverride && vertsOverride.S && vertsOverride.A && vertsOverride.B && vertsOverride.C
          ? vertsOverride
          : getDefaultBaseVerts(shapeType, baseVariant, trapVariant);
      const A = new THREE.Vector3(activeVerts.A.x, yBase + activeVerts.A.y, activeVerts.A.z);
      const B = new THREE.Vector3(activeVerts.B.x, yBase + activeVerts.B.y, activeVerts.B.z);
      const C = new THREE.Vector3(activeVerts.C.x, yBase + activeVerts.C.y, activeVerts.C.z);
      const S = new THREE.Vector3(activeVerts.S.x, yBase + activeVerts.S.y, activeVerts.S.z);

      const baseShape = new THREE.Shape();
      baseShape.moveTo(A.x, A.z);
      baseShape.lineTo(B.x, B.z);
      baseShape.lineTo(C.x, C.z);
      baseShape.closePath();

      const baseMesh = new THREE.Mesh(
        new THREE.ExtrudeGeometry(baseShape, { depth: 0.06, bevelEnabled: false }),
        baseSlabMat
      );
      baseMesh.rotation.x = Math.PI / 2;
      baseMesh.position.y = yBase;
      group.add(baseMesh);

      const triGeo = new THREE.BufferGeometry();
      triGeo.setAttribute(
        'position',
        new THREE.BufferAttribute(
          new Float32Array([
            S.x, S.y, S.z, A.x, A.y, A.z, B.x, B.y, B.z,
            S.x, S.y, S.z, B.x, B.y, B.z, C.x, C.y, C.z,
            S.x, S.y, S.z, C.x, C.y, C.z, A.x, A.y, A.z,
          ]),
          3
        )
      );
      triGeo.computeVertexNormals();
      const triMesh = new THREE.Mesh(triGeo, glassPBR);
      triMesh.renderOrder = 4;
      group.add(triMesh);

      addEdgeSegments(
        group,
        [
          [S, A],
          [S, B],
          [S, C],
          [A, B],
          [B, C],
          [C, A],
        ],
        0xf59e0b
      );

      const apexTorus = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 16, 32), accentMat);
      apexTorus.position.copy(S);
      apexTorus.rotation.x = Math.PI / 2;
      group.add(apexTorus);

      addVertexMarker(S, 'S', new THREE.Vector3(0, 0.36, 0), true);
      addVertexMarker(A, 'A', new THREE.Vector3(-0.3, 0.16, 0.25));
      addVertexMarker(B, 'B', new THREE.Vector3(0.3, 0.16, 0.25));
      addVertexMarker(C, 'C', new THREE.Vector3(0.2, 0.16, -0.32));

      if (showHeightPillar) {
        const H = new THREE.Vector3(S.x, yBase, S.z);
        const pillarH = Math.max(0.15, S.y - yBase);
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, pillarH, 16), heightPillarMat);
        pillar.position.set(H.x, (S.y + yBase) / 2, H.z);
        const footMark = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 16), heightPillarMat);
        footMark.position.set(H.x, yBase + 0.01, H.z);
        const footLabel = createVertexLabelSprite('H', '#fecaca', 'rgba(127, 29, 29, 0.9)', '#ef4444');
        footLabel.position.set(H.x + 0.25, yBase + 0.2, H.z + 0.2);
        footLabel.scale.set(0.42, 0.42, 1);
        group.add(pillar, footMark, footLabel);
      }

      if (showSectionPlane) {
        const M = new THREE.Vector3().addVectors(B, C).multiplyScalar(0.5);
        const secGeo = new THREE.BufferGeometry();
        secGeo.setAttribute(
          'position',
          new THREE.BufferAttribute(new Float32Array([S.x, S.y, S.z, A.x, A.y, A.z, M.x, M.y, M.z]), 3)
        );
        secGeo.computeVertexNormals();
        const secMesh = new THREE.Mesh(secGeo, sectionMat);
        secMesh.renderOrder = 2;
        group.add(secMesh);
        addEdgeSegments(group, [[A, M], [S, M]], 0xf472b6, 0.85);
      }
    } else if (shapeType === 'prism_tri') {
      const yBase = 0.08;
      const activeVerts =
        vertsOverride && vertsOverride.A && vertsOverride.B && vertsOverride.C && vertsOverride.A1
          ? vertsOverride
          : getDefaultBaseVerts(shapeType, baseVariant, trapVariant);
      const A = new THREE.Vector3(activeVerts.A.x, yBase + activeVerts.A.y, activeVerts.A.z);
      const B = new THREE.Vector3(activeVerts.B.x, yBase + activeVerts.B.y, activeVerts.B.z);
      const C = new THREE.Vector3(activeVerts.C.x, yBase + activeVerts.C.y, activeVerts.C.z);
      const A1 = new THREE.Vector3(activeVerts.A1.x, yBase + activeVerts.A1.y, activeVerts.A1.z);
      const B1 = new THREE.Vector3(activeVerts.B1.x, yBase + activeVerts.B1.y, activeVerts.B1.z);
      const C1 = new THREE.Vector3(activeVerts.C1.x, yBase + activeVerts.C1.y, activeVerts.C1.z);
      const h = A1.y;

      const baseShape = new THREE.Shape();
      baseShape.moveTo(A.x, A.z);
      baseShape.lineTo(B.x, B.z);
      baseShape.lineTo(C.x, C.z);
      baseShape.closePath();

      const botSlab = new THREE.Mesh(
        new THREE.ExtrudeGeometry(baseShape, { depth: 0.06, bevelEnabled: false }),
        baseSlabMat
      );
      botSlab.rotation.x = Math.PI / 2;
      botSlab.position.y = yBase;
      group.add(botSlab);

      const prismGeo = new THREE.BufferGeometry();
      prismGeo.setAttribute(
        'position',
        new THREE.BufferAttribute(
          new Float32Array([
            // Top A'B'C'
            A1.x, A1.y, A1.z, B1.x, B1.y, B1.z, C1.x, C1.y, C1.z,
            // Face ABB'A'
            A.x, A.y, A.z, B.x, B.y, B.z, B1.x, B1.y, B1.z,
            A.x, A.y, A.z, B1.x, B1.y, B1.z, A1.x, A1.y, A1.z,
            // Face BCC'B'
            B.x, B.y, B.z, C.x, C.y, C.z, C1.x, C1.y, C1.z,
            B.x, B.y, B.z, C1.x, C1.y, C1.z, B1.x, B1.y, B1.z,
            // Face CAA'C'
            C.x, C.y, C.z, A.x, A.y, A.z, A1.x, A1.y, A1.z,
            C.x, C.y, C.z, A1.x, A1.y, A1.z, C1.x, C1.y, C1.z,
          ]),
          3
        )
      );
      prismGeo.computeVertexNormals();
      const prismMesh = new THREE.Mesh(prismGeo, glassPBR);
      prismMesh.renderOrder = 4;
      group.add(prismMesh);

      addEdgeSegments(
        group,
        [
          [A, B],
          [B, C],
          [C, A],
          [A1, B1],
          [B1, C1],
          [C1, A1],
          [A, A1],
          [B, B1],
          [C, C1],
        ],
        0xf59e0b
      );

      addVertexMarker(A, 'A', new THREE.Vector3(-0.28, 0.14, 0.24));
      addVertexMarker(B, 'B', new THREE.Vector3(0.28, 0.14, 0.24));
      addVertexMarker(C, 'C', new THREE.Vector3(0.18, 0.14, -0.3));
      addVertexMarker(A1, "A'", new THREE.Vector3(-0.28, 0.24, 0.24), true);
      addVertexMarker(B1, "B'", new THREE.Vector3(0.28, 0.24, 0.24), true);
      addVertexMarker(C1, "C'", new THREE.Vector3(0.18, 0.24, -0.3), true);

      if (showHeightPillar) {
        const G = new THREE.Vector3().add(A).add(B).add(C).divideScalar(3);
        const G1 = new THREE.Vector3(G.x, h, G.z);
        const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, h - yBase, 16), heightPillarMat);
        axis.position.set(G.x, (h + yBase) / 2, G.z);
        group.add(axis);
        addEdgeSegments(group, [[G, G1]], 0xef4444);
      }

      if (showSectionPlane) {
        const secGeo = new THREE.BufferGeometry();
        secGeo.setAttribute(
          'position',
          new THREE.BufferAttribute(new Float32Array([A1.x, A1.y, A1.z, B.x, B.y, B.z, C.x, C.y, C.z]), 3)
        );
        secGeo.computeVertexNormals();
        const secMesh = new THREE.Mesh(secGeo, sectionMat);
        secMesh.renderOrder = 2;
        group.add(secMesh);
      }
    } else if (shapeType === 'cone_revolution') {
      const activeVerts =
        vertsOverride && vertsOverride.S && vertsOverride.O && vertsOverride.B
          ? vertsOverride
          : getDefaultBaseVerts(shapeType, baseVariant, trapVariant);
      const r = Math.max(0.25, dist3D(activeVerts.O, activeVerts.B));
      const h = Math.max(0.3, activeVerts.S.y - activeVerts.O.y);

      const baseRim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.045, 16, 48), accentMat);
      baseRim.rotation.x = Math.PI / 2;
      baseRim.position.y = 0.06;
      group.add(baseRim);

      const coneGeo = new THREE.ConeGeometry(r, h, 48, 1, true);
      const coneMesh = new THREE.Mesh(coneGeo, glassPBR);
      coneMesh.position.y = h / 2 + 0.06;
      coneMesh.renderOrder = 4;
      group.add(coneMesh);

      if (showHeightPillar) {
        const axisGeo = new THREE.CylinderGeometry(0.028, 0.028, h, 16);
        const axis = new THREE.Mesh(axisGeo, heightPillarMat);
        axis.position.y = h / 2 + 0.06;
        group.add(axis);
      }

      const S = new THREE.Vector3(0, h + 0.06, 0);
      const O = new THREE.Vector3(0, 0.06, 0);
      const A = new THREE.Vector3(-r, 0.06, 0);
      const B = new THREE.Vector3(r, 0.06, 0);

      addVertexMarker(S, 'S', new THREE.Vector3(0, 0.34, 0), true);
      addVertexMarker(O, 'O', new THREE.Vector3(0.22, 0.16, 0.25));
      addVertexMarker(A, 'A', new THREE.Vector3(-0.28, 0.16, 0.15));
      addVertexMarker(B, 'B', new THREE.Vector3(0.28, 0.16, 0.15));

      if (showSectionPlane) {
        const secGeo = new THREE.BufferGeometry();
        const secVerts = new Float32Array([S.x, S.y, S.z, A.x, A.y, A.z, B.x, B.y, B.z]);
        secGeo.setAttribute('position', new THREE.BufferAttribute(secVerts, 3));
        secGeo.computeVertexNormals();
        const secMesh = new THREE.Mesh(secGeo, sectionMat);
        secMesh.renderOrder = 2;
        group.add(secMesh);
      }
    } else if (shapeType === 'cylinder_revolution') {
      const activeVerts =
        vertsOverride && vertsOverride.O && vertsOverride.O1 && vertsOverride.B
          ? vertsOverride
          : getDefaultBaseVerts(shapeType, baseVariant, trapVariant);
      const r = Math.max(0.25, dist3D(activeVerts.O, activeVerts.B));
      const h = Math.max(0.3, activeVerts.O1.y - activeVerts.O.y);

      const cylGeo = new THREE.CylinderGeometry(r, r, h, 48, 1, false);
      const cylMesh = new THREE.Mesh(cylGeo, glassPBR);
      cylMesh.position.y = h / 2 + 0.06;
      cylMesh.renderOrder = 4;
      group.add(cylMesh);

      const topRim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.04, 16, 48), accentMat);
      topRim.rotation.x = Math.PI / 2;
      topRim.position.y = h + 0.06;
      const botRim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.04, 16, 48), accentMat);
      botRim.rotation.x = Math.PI / 2;
      botRim.position.y = 0.06;
      group.add(topRim, botRim);

      if (showHeightPillar) {
        const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, h, 16), heightPillarMat);
        axis.position.y = h / 2 + 0.06;
        group.add(axis);
      }

      addVertexMarker(new THREE.Vector3(0, 0.06, 0), 'O', new THREE.Vector3(0.24, 0.16, 0.24));
      addVertexMarker(new THREE.Vector3(0, h + 0.06, 0), "O'", new THREE.Vector3(0.24, 0.24, 0.24), true);
      addVertexMarker(new THREE.Vector3(-r, 0.06, 0), 'A', new THREE.Vector3(-0.28, 0.15, 0.15));
      addVertexMarker(new THREE.Vector3(r, 0.06, 0), 'B', new THREE.Vector3(0.28, 0.15, 0.15));

      if (showSectionPlane) {
        const secGeo = new THREE.PlaneGeometry(2 * r, h);
        const secMesh = new THREE.Mesh(secGeo, sectionMat);
        secMesh.position.y = h / 2 + 0.06;
        secMesh.renderOrder = 2;
        group.add(secMesh);
      }
    } else if (shapeType === 'surface_paraboloid') {
      const segments = 40;
      const size = 3;
      const surfGeo = new THREE.PlaneGeometry(size, size, segments, segments);
      const pos = surfGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = (x * x + y * y) * 0.45;
        pos.setZ(i, z);
      }
      surfGeo.computeVertexNormals();
      const surfMesh = new THREE.Mesh(surfGeo, glassPBR);
      surfMesh.rotation.x = -Math.PI / 2;
      surfMesh.position.y = 0.2;
      group.add(surfMesh);

      const wire = new THREE.WireframeGeometry(surfGeo);
      const line = new THREE.LineSegments(
        wire,
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 })
      );
      line.rotation.x = -Math.PI / 2;
      line.position.y = 0.2;
      group.add(line);
    } else if (shapeType === 'surface_saddle') {
      const segments = 40;
      const size = 3.2;
      const surfGeo = new THREE.PlaneGeometry(size, size, segments, segments);
      const pos = surfGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = (x * x - y * y) * 0.45;
        pos.setZ(i, z);
      }
      surfGeo.computeVertexNormals();
      const surfMesh = new THREE.Mesh(surfGeo, glassPBR);
      surfMesh.rotation.x = -Math.PI / 2;
      surfMesh.position.y = 1.4;
      group.add(surfMesh);
    } else {
      // Cube ABCD.A'B'C'D'
      const y0 = 0.08;
      const activeVerts =
        vertsOverride && vertsOverride.A && vertsOverride.B && vertsOverride.C && vertsOverride.A1
          ? vertsOverride
          : getDefaultBaseVerts(shapeType, baseVariant, trapVariant);
      const boxW = Math.max(0.25, Math.abs(activeVerts.B.x - activeVerts.A.x));
      const boxD = Math.max(0.25, Math.abs(activeVerts.A.z - activeVerts.D.z));
      const boxH = Math.max(0.25, Math.abs(activeVerts.A1.y - activeVerts.A.y));
      const y1 = y0 + boxH;
      const boxGeo = new THREE.BoxGeometry(boxW, boxH, boxD);
      const boxMesh = new THREE.Mesh(boxGeo, glassPBR);
      boxMesh.position.y = (y0 + y1) / 2;
      boxMesh.renderOrder = 4;

      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(boxGeo),
        new THREE.LineBasicMaterial({ color: 0xf59e0b })
      );
      edges.position.y = (y0 + y1) / 2;
      group.add(boxMesh, edges);

      const hw = boxW * 0.5;
      const hd = boxD * 0.5;
      const A = new THREE.Vector3(-hw, y0, hd);
      const B = new THREE.Vector3(hw, y0, hd);
      const C = new THREE.Vector3(hw, y0, -hd);
      const D = new THREE.Vector3(-hw, y0, -hd);
      const A1 = new THREE.Vector3(-hw, y1, hd);
      const B1 = new THREE.Vector3(hw, y1, hd);
      const C1 = new THREE.Vector3(hw, y1, -hd);
      const D1 = new THREE.Vector3(-hw, y1, -hd);

      addVertexMarker(A, 'A', new THREE.Vector3(-0.24, 0.14, 0.24));
      addVertexMarker(B, 'B', new THREE.Vector3(0.24, 0.14, 0.24));
      addVertexMarker(C, 'C', new THREE.Vector3(0.24, 0.14, -0.24));
      addVertexMarker(D, 'D', new THREE.Vector3(-0.24, 0.14, -0.24));
      addVertexMarker(A1, "A'", new THREE.Vector3(-0.24, 0.24, 0.24), true);
      addVertexMarker(B1, "B'", new THREE.Vector3(0.24, 0.24, 0.24), true);
      addVertexMarker(C1, "C'", new THREE.Vector3(0.24, 0.24, -0.24), true);
      addVertexMarker(D1, "D'", new THREE.Vector3(-0.24, 0.24, -0.24), true);

      if (showSectionPlane) {
        const secGeo = new THREE.BufferGeometry();
        secGeo.setAttribute(
          'position',
          new THREE.BufferAttribute(
            new Float32Array([
              A.x, A.y, A.z, C.x, C.y, C.z, C1.x, C1.y, C1.z,
              A.x, A.y, A.z, C1.x, C1.y, C1.z, A1.x, A1.y, A1.z,
            ]),
            3
          )
        );
        secGeo.computeVertexNormals();
        const secMesh = new THREE.Mesh(secGeo, sectionMat);
        secMesh.renderOrder = 2;
        group.add(secMesh);
      }
    }

    // Render AI LIKI custom points, segments/perpendiculars, and planes in true 3D WebGL
    if (aiOverlay) {
      const yOffset = 0.08;

      aiOverlay.planes.forEach((pl) => {
        if (pl.vertices.length < 3) return;
        const triPositions: number[] = [];
        const v0 = pl.vertices[0];
        for (let i = 1; i < pl.vertices.length - 1; i++) {
          const v1 = pl.vertices[i];
          const v2 = pl.vertices[i + 1];
          triPositions.push(
            v0.x, v0.y + yOffset, v0.z,
            v1.x, v1.y + yOffset, v1.z,
            v2.x, v2.y + yOffset, v2.z
          );
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(triPositions), 3));
        geo.computeVertexNormals();
        const mat = new THREE.MeshBasicMaterial({
          color: pl.color,
          transparent: true,
          opacity: pl.opacity,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 5;
        group.add(mesh);

        const borderPts = pl.vertices.map((v) => new THREE.Vector3(v.x, v.y + yOffset, v.z));
        borderPts.push(borderPts[0].clone());
        const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
        const borderMat = new THREE.LineBasicMaterial({ color: pl.stroke, transparent: true, opacity: 0.95 });
        group.add(new THREE.Line(borderGeo, borderMat));
      });

      aiOverlay.lines.forEach((ln) => {
        const start = new THREE.Vector3(ln.p1.x, ln.p1.y + yOffset, ln.p1.z);
        const end = new THREE.Vector3(ln.p2.x, ln.p2.y + yOffset, ln.p2.z);
        const lineGeo = new THREE.BufferGeometry().setFromPoints([start, end]);
        const hexColor = new THREE.Color(ln.color || '#38bdf8');
        if (ln.style === 'dashed') {
          const lineMat = new THREE.LineDashedMaterial({
            color: hexColor,
            dashSize: 0.14,
            gapSize: 0.08,
            transparent: true,
            opacity: 0.95,
          });
          const dashLine = new THREE.Line(lineGeo, lineMat);
          dashLine.computeLineDistances();
          group.add(dashLine);
        } else {
          const lineMat = new THREE.LineBasicMaterial({ color: hexColor, transparent: true, opacity: 0.95 });
          group.add(new THREE.Line(lineGeo, lineMat));
        }
      });

      aiOverlay.points.forEach((pt) => {
        const pos = new THREE.Vector3(pt.x, pt.y + yOffset, pt.z);
        const dotMesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.085, 16, 16),
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(pt.color || '#22d3ee'),
            emissive: new THREE.Color(pt.color || '#0891b2'),
            emissiveIntensity: 0.35,
            roughness: 0.3,
          })
        );
        dotMesh.position.copy(pos);
        group.add(dotMesh);

        const label = createVertexLabelSprite(
          pt.name,
          '#f8fafc',
          'rgba(15, 23, 42, 0.92)',
          pt.color || '#22d3ee'
        );
        label.position.set(pos.x + 0.22, pos.y + 0.24, pos.z + 0.22);
        label.scale.set(0.42, 0.42, 1);
        group.add(label);
      });
    }
  };

  // Main Scene Initialization (WebGL Renderer, Studio IBL, Damped Orbit Loop)
  useEffect(() => {
    if (!canvasRef.current || !mountRef.current) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param) || '');
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();
    isSoftwareGlRef.current = isSoftwareGl;

    const width = mountRef.current.clientWidth;
    const height = mountRef.current.clientHeight || 580;

    // 1. Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090d16);
    scene.fog = new THREE.FogExp2(0x090d16, 0.045);
    sceneRef.current = scene;

    // 2. Camera
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    cameraRef.current = camera;

    // 3. Renderer
    const renderer = new THREE.WebGLRenderer({
      canvas: canvasRef.current,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    // 4. Procedural RoomEnvironment IBL
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // 5. Studio 3-point Lighting Rig
    const warmKeyLight = new THREE.DirectionalLight(0xffedd5, 2.2);
    warmKeyLight.position.set(6, 9, 6);
    warmKeyLight.castShadow = !isSoftwareGl;
    scene.add(warmKeyLight);

    const coolFillLight = new THREE.DirectionalLight(0xbae6fd, 1.2);
    coolFillLight.position.set(-6, 5, -5);
    scene.add(coolFillLight);

    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.0);
    scene.add(hemiLight);

    // 6. Subject Group
    const subjectGroup = new THREE.Group();
    subjectGroupRef.current = subjectGroup;
    scene.add(subjectGroup);

    buildSubject(currentShape, pyramidBaseType, trapezoidVariant, subjectGroup, customVertexNamesRef.current);

    // 7. Render Loop with Software-WebGL Pacing & Smooth Damping
    let disposed = false;
    let prevTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        animFrameIdRef.current = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          animFrameIdRef.current = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          animFrameIdRef.current = window.setTimeout(cb, 80);
        }
      };
      animFrameIdRef.current = window.setTimeout(poll, 5);
    };

    const animate = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min((now - prevTime) / 1000, 0.1);
      prevTime = now;

      if (autoRotateRef.current && !isDraggingRef.current) {
        targetSphericalRef.current.theta += 0.35 * dt;
      }

      const dampFactor = 1 - Math.exp(-8 * dt);
      sphericalRef.current.radius +=
        (targetSphericalRef.current.radius - sphericalRef.current.radius) * dampFactor;
      sphericalRef.current.theta +=
        (targetSphericalRef.current.theta - sphericalRef.current.theta) * dampFactor;
      sphericalRef.current.phi +=
        (targetSphericalRef.current.phi - sphericalRef.current.phi) * dampFactor;
      sphericalRef.current.phi = Math.max(0.12, Math.min(Math.PI / 2 - 0.05, sphericalRef.current.phi));

      camera.position.setFromSpherical(sphericalRef.current);
      camera.lookAt(0, 1.2, 0);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(animate);
      } else {
        animFrameIdRef.current = requestAnimationFrame(animate);
      }
    };

    animFrameIdRef.current = requestAnimationFrame(animate);

    const handleResize = () => {
      if (!mountRef.current || !rendererRef.current || !cameraRef.current) return;
      const w = mountRef.current.clientWidth;
      const h = mountRef.current.clientHeight || 580;
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    };

    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      window.removeEventListener('resize', handleResize);
      if (animFrameIdRef.current !== null) {
        cancelAnimationFrame(animFrameIdRef.current);
        window.clearTimeout(animFrameIdRef.current);
      }
      disposeObjectTree(scene);
      envTarget.dispose();
      renderer.dispose();
    };
  }, []);

  // Update subject when options change
  useEffect(() => {
    if (subjectGroupRef.current) {
      buildSubject(
        currentShape,
        pyramidBaseType,
        trapezoidVariant,
        subjectGroupRef.current,
        customVertexNames,
        solvedVerts
      );
    }
  }, [
    currentShape,
    pyramidBaseType,
    trapezoidVariant,
    customVertexNames,
    solvedVerts,
    aiOverlay,
    wireframeMode,
    showSectionPlane,
    showCoordinateAxes,
    showHeightPillar,
    roughnessVal,
    opacityVal,
  ]);

  const solverKind = mapToSolverShape(currentShape);
  const currentActiveVerts =
    solvedVerts || getDefaultBaseVerts(currentShape, pyramidBaseType, trapezoidVariant);

  const resetLengths3D = () => {
    setConstrainedLengths({});
    setLengthDrafts({});
    setLengthUnitScale(0.75);
    setLengthWarning(null);
    setSolvedVerts(null);
  };

  const applyLengths3D = (nextConstraints: Record<string, number>) => {
    if (!solverKind) return;
    const activeEntries = Object.entries(nextConstraints).filter(
      ([, v]) => Number.isFinite(v) && v > 0
    );
    if (activeEntries.length === 0) {
      resetLengths3D();
      return;
    }

    const descriptors = getShapeEdgeDescriptors(solverKind);
    let startScale = lengthUnitScale;
    if (Object.keys(constrainedLengths).length === 0 && activeEntries.length === 1) {
      const [firstKey, firstVal] = activeEntries[0];
      const match = descriptors.find((d) => d.key === firstKey);
      const pA = match ? currentActiveVerts[match.p1] : undefined;
      const pB = match ? currentActiveVerts[match.p2] : undefined;
      const d0 = pA && pB ? dist3D(pA, pB) : 2.3;
      startScale = (d0 > 1e-4 ? d0 : 2.3) / firstVal;
    }

    const res = solveProportionalShape({
      shape: solverKind,
      quadBase: pyramidBaseType,
      trapVariant: trapezoidVariant,
      currentVerts: currentActiveVerts,
      constrainedLengths: nextConstraints,
      currentScale: startScale,
      maxExtent: 2.35,
      minExtent: 1.15,
      minHeight: 0.25,
    });

    setConstrainedLengths(nextConstraints);
    setLengthUnitScale(res.scale);
    setLengthWarning(res.warning);
    setSolvedVerts(res.verts);
  };

  const mapPlanShapeToThree = (shape: Ai3DGeometryPlan['shape']): ThreeShapeType => {
    switch (shape) {
      case 'pyramid_tri':
        return 'pyramid_s_abc';
      case 'prism':
        return 'prism_tri';
      case 'cube':
        return 'cube_poly';
      case 'cone':
        return 'cone_revolution';
      case 'cylinder':
        return 'cylinder_revolution';
      default:
        return 'pyramid_s_abcd';
    }
  };

  const normalizeKey3D = (raw?: string): string => {
    const t = String(raw || '')
      .trim()
      .replace(/[’′`]/g, "'")
      .replace(/\s+/g, '');
    if (!t) return '';
    const up = t.toUpperCase();
    if (up === "A'" || up === 'A_1') return 'A1';
    if (up === "B'" || up === 'B_1') return 'B1';
    if (up === "C'" || up === 'C_1') return 'C1';
    if (up === "D'" || up === 'D_1') return 'D1';
    if (up === "O'" || up === 'O_1') return 'O1';
    if (/^[A-Z][0-9]?$/.test(up)) return up;
    return t.replace(/^([a-z])([0-9']?)$/, (_m, l, r) => l.toUpperCase() + (r === "'" ? '1' : r));
  };

  const applyAiPlanToWebGL3D = (plan: Ai3DGeometryPlan) => {
    const nextThreeShape = mapPlanShapeToThree(plan.shape);
    const nextBase: PyramidBaseType =
      nextThreeShape === 'pyramid_s_abcd' ? plan.quadBaseType || 'parallelogram' : pyramidBaseType;
    const nextTrap: TrapezoidVariant =
      nextThreeShape === 'pyramid_s_abcd' && nextBase === 'trapezoid'
        ? plan.trapezoidVariant || 'normal'
        : trapezoidVariant;

    let verts = getDefaultBaseVerts(nextThreeShape, nextBase, nextTrap);
    const nextKind = mapToSolverShape(nextThreeShape);
    const nextConstraints: Record<string, number> = {};
    const nextDrafts: Record<string, string> = {};

    (plan.edgeLengths || []).forEach((edge) => {
      const p1 = normalizeKey3D(edge?.p1);
      const p2 = normalizeKey3D(edge?.p2);
      const val = Number(edge?.value);
      if (!p1 || !p2 || p1 === p2 || !Number.isFinite(val) || val <= 0) return;
      const k = makeEdgeKey(p1, p2);
      nextConstraints[k] = Math.round(val * 1000) / 1000;
      nextDrafts[k] = String(nextConstraints[k]);
    });

    const getAnchor = (vObj: Record<string, Vec3>) => {
      if (!vObj.S || !plan.apexAlignment || plan.apexAlignment === 'center') return null;
      const anchorKey = plan.apexAlignment.replace('over_', '');
      const anchor =
        anchorKey === 'O' && !vObj.O && vObj.A && vObj.C
          ? { x: (vObj.A.x + vObj.C.x) / 2, z: (vObj.A.z + vObj.C.z) / 2 }
          : vObj[anchorKey];
      return anchor ? { anchorKey, anchor } : null;
    };

    // Đặt sơ bộ đỉnh S trên chân đường cao trước khi giải cạnh để không làm méo đáy
    const preAnchor = getAnchor(verts);
    if (preAnchor && verts.S) {
      verts.S = { x: preAnchor.anchor.x, y: verts.S.y, z: preAnchor.anchor.z };
    }

    let activeScale = 0.75;
    let activeWarn: string | null = null;
    if (nextKind && Object.keys(nextConstraints).length > 0) {
      const solved = solveProportionalShape({
        shape: nextKind,
        quadBase: nextBase,
        trapVariant: nextTrap,
        currentVerts: verts,
        constrainedLengths: nextConstraints,
        currentScale: 0.75,
        maxExtent: 2.35,
        minExtent: 1.15,
        minHeight: 0.25,
      });
      verts = solved.verts;
      activeScale = solved.scale;
      activeWarn = solved.warning;
    }

    const postAnchor = getAnchor(verts);
    if (postAnchor && verts.S) {
      const { anchorKey, anchor } = postAnchor;
      const sVal = nextConstraints[makeEdgeKey('S', anchorKey)];
      let nextY = sVal && sVal > 0 ? sVal * activeScale : 0;
      if (nextY <= 0) {
        const candidates = ['A', 'B', 'C', 'D'].filter((k) => k !== anchorKey && verts[k]);
        for (const ck of candidates) {
          const slantVal = nextConstraints[makeEdgeKey('S', ck)];
          if (slantVal && slantVal > 0) {
            const dx = verts[ck].x - anchor.x;
            const dz = verts[ck].z - anchor.z;
            const hSq = dx * dx + dz * dz;
            const lSq = (slantVal * activeScale) ** 2;
            if (lSq > hSq) {
              nextY = Math.sqrt(lSq - hSq);
              break;
            }
          }
        }
      }
      verts.S = {
        x: anchor.x,
        y: nextY > 0 ? Math.max(0.8, nextY) : Math.max(2.2, verts.S.y || 2.72),
        z: anchor.z,
      };
    }

    // Dựng các điểm, đường, mặt phẳng phụ của AI để hiển thị thật trong không gian WebGL 3D
    const workPts: Record<string, Vec3> = { ...verts };
    const builtPts: Array<{ name: string; x: number; y: number; z: number; color: string }> = [];
    const builtLines: Array<{ p1: Vec3; p2: Vec3; style: 'solid' | 'dashed'; color: string }> = [];
    const builtPlanes: Array<{ vertices: Vec3[]; color: number; stroke: number; opacity: number }> = [];
    const ptPalette = ['#22d3ee', '#34d399', '#fbbf24', '#60a5fa', '#fb7185'];

    const ensureO = (key: string) => {
      if (key === 'O' && !workPts.O && workPts.A && workPts.C) {
        const oVec = {
          x: (workPts.A.x + workPts.C.x) / 2,
          y: 0,
          z: (workPts.A.z + workPts.C.z) / 2,
        };
        workPts.O = oVec;
        builtPts.push({ name: 'O', ...oVec, color: '#22d3ee' });
      }
    };

    const segIntersect3D = (a1: Vec3, a2: Vec3, b1: Vec3, b2: Vec3): Vec3 | null => {
      const d1x = a2.x - a1.x;
      const d1y = a2.y - a1.y;
      const d1z = a2.z - a1.z;
      const d2x = b2.x - b1.x;
      const d2y = b2.y - b1.y;
      const d2z = b2.z - b1.z;
      const rx = a1.x - b1.x;
      const ry = a1.y - b1.y;
      const rz = a1.z - b1.z;
      const a = d1x * d1x + d1y * d1y + d1z * d1z;
      const e = d2x * d2x + d2y * d2y + d2z * d2z;
      const f = d2x * rx + d2y * ry + d2z * rz;
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const c = d1x * rx + d1y * ry + d1z * rz;
      const denom = a * e - b * b;
      if (Math.abs(denom) < 1e-6) return null;
      const t = (b * f - c * e) / denom;
      return { x: a1.x + d1x * t, y: a1.y + d1y * t, z: a1.z + d1z * t };
    };

    const linePlaneIntersect3D = (la: Vec3, lb: Vec3, p1: Vec3, p2: Vec3, p3: Vec3): Vec3 | null => {
      const u = { x: p2.x - p1.x, y: p2.y - p1.y, z: p2.z - p1.z };
      const v = { x: p3.x - p1.x, y: p3.y - p1.y, z: p3.z - p1.z };
      const n = {
        x: u.y * v.z - u.z * v.y,
        y: u.z * v.x - u.x * v.z,
        z: u.x * v.y - u.y * v.x,
      };
      const d = { x: lb.x - la.x, y: lb.y - la.y, z: lb.z - la.z };
      const denom = n.x * d.x + n.y * d.y + n.z * d.z;
      if (Math.abs(denom) < 1e-6) return null;
      const num = n.x * (p1.x - la.x) + n.y * (p1.y - la.y) + n.z * (p1.z - la.z);
      const t = num / denom;
      return { x: la.x + d.x * t, y: la.y + d.y * t, z: la.z + d.z * t };
    };

    if (plan.showCenterPoint) ensureO('O');

    const pending = [...(plan.points || [])];
    for (let pass = 0; pass < 4 && pending.length > 0; pass++) {
      let progressed = false;
      for (let i = pending.length - 1; i >= 0; i--) {
        const sp = pending[i];
        const nm = normalizeKey3D(sp?.name);
        if (!nm || workPts[nm]) {
          pending.splice(i, 1);
          continue;
        }
        let found: Vec3 | null = null;
        if (sp.mode === 'midpoint' || sp.mode === 'ratio') {
          const k1 = normalizeKey3D(sp.p1);
          const k2 = normalizeKey3D(sp.p2);
          ensureO(k1);
          ensureO(k2);
          if (workPts[k1] && workPts[k2]) {
            const ratio = sp.mode === 'midpoint' ? 0.5 : typeof sp.k === 'number' && Number.isFinite(sp.k) ? sp.k : 0.5;
            found = {
              x: workPts[k1].x + ratio * (workPts[k2].x - workPts[k1].x),
              y: workPts[k1].y + ratio * (workPts[k2].y - workPts[k1].y),
              z: workPts[k1].z + ratio * (workPts[k2].z - workPts[k1].z),
            };
          }
        } else if (sp.mode === 'centroid') {
          const ka = normalizeKey3D(sp.a);
          const kb = normalizeKey3D(sp.b);
          const kc = normalizeKey3D(sp.c);
          [ka, kb, kc].forEach(ensureO);
          if (workPts[ka] && workPts[kb] && workPts[kc]) {
            found = {
              x: (workPts[ka].x + workPts[kb].x + workPts[kc].x) / 3,
              y: (workPts[ka].y + workPts[kb].y + workPts[kc].y) / 3,
              z: (workPts[ka].z + workPts[kb].z + workPts[kc].z) / 3,
            };
          }
        } else if (sp.mode === 'intersect_segments') {
          const s1a = normalizeKey3D(sp.seg1A);
          const s1b = normalizeKey3D(sp.seg1B);
          const s2a = normalizeKey3D(sp.seg2A);
          const s2b = normalizeKey3D(sp.seg2B);
          [s1a, s1b, s2a, s2b].forEach(ensureO);
          if (workPts[s1a] && workPts[s1b] && workPts[s2a] && workPts[s2b]) {
            found = segIntersect3D(workPts[s1a], workPts[s1b], workPts[s2a], workPts[s2b]);
          }
        } else if (sp.mode === 'intersect_line_plane') {
          const la = normalizeKey3D(sp.lineA);
          const lb = normalizeKey3D(sp.lineB);
          const p1 = normalizeKey3D(sp.plane1);
          const p2 = normalizeKey3D(sp.plane2);
          const p3 = normalizeKey3D(sp.plane3);
          [la, lb, p1, p2, p3].forEach(ensureO);
          if (workPts[la] && workPts[lb] && workPts[p1] && workPts[p2] && workPts[p3]) {
            found = linePlaneIntersect3D(workPts[la], workPts[lb], workPts[p1], workPts[p2], workPts[p3]);
          }
        }
        if (found) {
          workPts[nm] = found;
          builtPts.push({ name: nm, ...found, color: ptPalette[builtPts.length % ptPalette.length] });
          pending.splice(i, 1);
          progressed = true;
        }
      }
      if (!progressed) break;
    }

    (plan.lines || []).forEach((ln, idx) => {
      const k1 = normalizeKey3D(ln?.p1);
      ensureO(k1);
      if (!workPts[k1]) return;
      if (ln.type === 'perpendicular') {
        let footKey = normalizeKey3D(ln.p2);
        if (!footKey || !workPts[footKey]) {
          footKey = ['H', 'H1', 'K'].find((c) => !workPts[c]) || `H_${idx + 1}`;
          const footVec = { x: workPts[k1].x, y: 0, z: workPts[k1].z };
          workPts[footKey] = footVec;
          builtPts.push({ name: footKey, ...footVec, color: '#ef4444' });
        }
        builtLines.push({
          p1: workPts[k1],
          p2: workPts[footKey],
          style: 'dashed',
          color: ln.color || '#ef4444',
        });
      } else {
        const k2 = normalizeKey3D(ln?.p2);
        ensureO(k2);
        if (!k2 || k1 === k2 || !workPts[k2]) return;
        builtLines.push({
          p1: workPts[k1],
          p2: workPts[k2],
          style: ln.style === 'dashed' ? 'dashed' : 'solid',
          color: ln.color || '#38bdf8',
        });
      }
    });

    const planeColorMap: Record<string, { color: number; stroke: number }> = {
      amber: { color: 0xf59e0b, stroke: 0xfbbf24 },
      cyan: { color: 0x06b6d4, stroke: 0x22d3ee },
      emerald: { color: 0x10b981, stroke: 0x34d399 },
      violet: { color: 0x3b82f6, stroke: 0x60a5fa },
    };
    const themeOrder = ['amber', 'cyan', 'emerald'];
    (plan.planes || []).forEach((pl, idx) => {
      const validVecs = (pl.pointNames || [])
        .map((n) => {
          const k = normalizeKey3D(n);
          ensureO(k);
          return workPts[k] || null;
        })
        .filter(Boolean) as Vec3[];
      if (validVecs.length < 3) return;
      const palettePick = planeColorMap[pl.colorTheme || themeOrder[idx % themeOrder.length]] || planeColorMap.amber;
      builtPlanes.push({
        vertices: validVecs,
        color: palettePick.color,
        stroke: palettePick.stroke,
        opacity:
          typeof pl.opacity === 'number' && Number.isFinite(pl.opacity)
            ? Math.min(0.55, Math.max(0.18, pl.opacity))
            : 0.32,
      });
    });

    setCurrentShape(nextThreeShape);
    setPyramidBaseType(nextBase);
    setTrapezoidVariant(nextTrap);
    setCustomVertexNames({});
    setEditingVertex(null);
    setConstrainedLengths(nextConstraints);
    setLengthDrafts(nextDrafts);
    setLengthUnitScale(activeScale);
    setLengthWarning(activeWarn);
    setSolvedVerts(verts);
    setAiOverlay(
      builtPts.length > 0 || builtLines.length > 0 || builtPlanes.length > 0
        ? { points: builtPts, lines: builtLines, planes: builtPlanes }
        : null
    );
    setShowHeightPillar(true);
    // Ẩn mặt phẳng mẫu (SAC) khi AI đã tự dựng mặt phẳng thiết diện riêng
    setShowSectionPlane(builtPlanes.length === 0 && Boolean(plan.planes && plan.planes.length > 0));
    setAiSummary(plan.summary || 'AI LIKI đã dựng xong mô hình 3D.');
    setAiExtractedText(plan.extractedText || '');
    setIsAiPanelOpen(false);
  };

  const resizeAiImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      if (!rawUrl.startsWith('data:image/')) {
        setAiError('Vui lòng chọn đúng định dạng tệp ảnh (PNG, JPG, WebP).');
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxSide = 1400;
        const sc = Math.max(img.width, img.height) > maxSide ? maxSide / Math.max(img.width, img.height) : 1;
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * sc));
        cv.height = Math.max(1, Math.round(img.height * sc));
        const ctx = cv.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cv.width, cv.height);
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          setAiImageUrl(cv.toDataURL('image/jpeg', 0.85));
        } else {
          setAiImageUrl(rawUrl);
        }
        setAiError(null);
      };
      img.onerror = () => {
        setAiImageUrl(rawUrl);
        setAiError(null);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleRunAiDraw3DWebGL = async () => {
    const desc = aiPrompt.trim();
    if (!desc && !aiImageUrl) {
      setAiError('Vui lòng nhập mô tả đề bài hoặc chọn ảnh bài toán 3D.');
      return;
    }
    setIsAiLoading(true);
    setAiError(null);
    setAiExtractedText('');
    try {
      const { plan } = await generate3DGeometryPlanWithLiki({
        userId: currentUserId,
        description: desc,
        imageBase64: aiImageUrl || undefined,
        currentShape: mapToSolverShape(currentShape) || 'pyramid_quad',
      });
      applyAiPlanToWebGL3D(plan);
    } catch (err: any) {
      setAiError(err?.message || 'AI LIKI chưa thể dựng được mô hình 3D.');
    } finally {
      setIsAiLoading(false);
    }
  };

  const commitSingleEdge3D = (edgeKey: string, rawVal: string) => {
    const trimmed = rawVal.trim().replace(',', '.');
    if (!trimmed) {
      const next = { ...constrainedLengths };
      delete next[edgeKey];
      setLengthDrafts((prev) => {
        const copy = { ...prev };
        delete copy[edgeKey];
        return copy;
      });
      applyLengths3D(next);
      return;
    }
    const parsed = parseFloat(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const next = { ...constrainedLengths, [edgeKey]: parsed };
    setLengthDrafts((prev) => ({ ...prev, [edgeKey]: String(parsed) }));
    applyLengths3D(next);
  };

  const pickVertexAtClientPos = (clientX: number, clientY: number) => {
    if (!canvasRef.current || !cameraRef.current || clickableVerticesRef.current.length === 0) {
      return null;
    }
    const rect = canvasRef.current.getBoundingClientRect();
    mouseVecRef.current.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouseVecRef.current.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycasterRef.current.setFromCamera(mouseVecRef.current, cameraRef.current);
    const hits = raycasterRef.current.intersectObjects(clickableVerticesRef.current, false);
    if (hits.length > 0) {
      const ud = hits[0].object.userData as { vertexKey?: string; currentName?: string };
      if (ud?.vertexKey) {
        return {
          key: ud.vertexKey,
          currentName: ud.currentName || ud.vertexKey,
        };
      }
    }
    return null;
  };

  // Mouse & Touch Orbit Event Handlers
  const handlePointerDown = (e: React.PointerEvent) => {
    isDraggingRef.current = true;
    hasDraggedRef.current = false;
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
    prevMousePosRef.current = { x: e.clientX, y: e.clientY };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) {
      const now = Date.now();
      if (now - lastHoverCheckRef.current > 50) {
        lastHoverCheckRef.current = now;
        const hovered = pickVertexAtClientPos(e.clientX, e.clientY);
        setIsHoveringVertex(Boolean(hovered));
      }
      return;
    }
    const totalDist = Math.hypot(
      e.clientX - pointerDownPosRef.current.x,
      e.clientY - pointerDownPosRef.current.y
    );
    if (totalDist > 5) {
      hasDraggedRef.current = true;
    }
    const dx = e.clientX - prevMousePosRef.current.x;
    const dy = e.clientY - prevMousePosRef.current.y;
    prevMousePosRef.current = { x: e.clientX, y: e.clientY };

    targetSphericalRef.current.theta -= dx * 0.007;
    targetSphericalRef.current.phi -= dy * 0.007;
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const wasCleanClick = isDraggingRef.current && !hasDraggedRef.current;
    isDraggingRef.current = false;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}

    if (wasCleanClick) {
      const hitVertex = pickVertexAtClientPos(e.clientX, e.clientY);
      if (hitVertex) {
        setEditingVertex(hitVertex);
        setVertexNameDraft(hitVertex.currentName);
        setVertexRenameError(null);
      }
    }
  };

  const handleSaveVertexRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVertex) return;
    const newName = vertexNameDraft.trim().slice(0, 8);
    if (!newName) {
      setVertexRenameError('Tên đỉnh không được để trống.');
      return;
    }
    setCustomVertexNames((prev) => ({
      ...prev,
      [editingVertex.key]: newName,
    }));
    setEditingVertex(null);
    setVertexRenameError(null);
  };

  const handleWheel = (e: React.WheelEvent) => {
    targetSphericalRef.current.radius = Math.max(
      3.5,
      Math.min(14, targetSphericalRef.current.radius + e.deltaY * 0.005)
    );
  };

  const handleZoom = (delta: number) => {
    targetSphericalRef.current.radius = Math.max(
      3.5,
      Math.min(14, targetSphericalRef.current.radius + delta)
    );
  };

  const handleResetCamera = () => {
    targetSphericalRef.current.set(7.6, Math.PI / 3, Math.PI / 4);
  };

  // High-Res Snapshot Export
  const handleExportSnapshot = () => {
    if (!canvasRef.current || !rendererRef.current || !sceneRef.current || !cameraRef.current) return;
    rendererRef.current.render(sceneRef.current, cameraRef.current);
    const dataUrl = canvasRef.current.toDataURL('image/png');
    const suffix =
      currentShape === 'pyramid_s_abcd'
        ? `_${pyramidBaseType}${pyramidBaseType === 'trapezoid' ? `_${trapezoidVariant}` : ''}`
        : '';
    if (onExportSnapshot) {
      onExportSnapshot(dataUrl, `Hinh_3D_${currentShape}${suffix}.png`);
    } else {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `Math_3D_${currentShape}${suffix}.png`;
      a.click();
    }
    setSnapshotSuccess(true);
    setTimeout(() => setSnapshotSuccess(false), 2500);
  };

  const shapeButtons: { id: ThreeShapeType; label: string }[] = [
    { id: 'pyramid_s_abcd', label: 'Chóp S.ABCD' },
    { id: 'pyramid_s_abc', label: 'Chóp S.ABC' },
    { id: 'prism_tri', label: 'Lăng trụ tam giác' },
    { id: 'cube_poly', label: 'Khối lập phương' },
    { id: 'cone_revolution', label: 'Khối nón xoay' },
    { id: 'cylinder_revolution', label: 'Khối trụ xoay' },
    { id: 'surface_paraboloid', label: 'Mặt Paraboloid' },
    { id: 'surface_saddle', label: 'Mặt yên ngựa' },
  ];

  const heightLabel =
    currentShape === 'pyramid_s_abc'
      ? 'Đường cao SH'
      : currentShape === 'pyramid_s_abcd'
      ? 'Đường cao SO'
      : currentShape === 'prism_tri' || currentShape === 'cylinder_revolution'
      ? 'Trục & chiều cao'
      : 'Đường cao SO';

  return (
    <div className="relative w-full h-[640px] rounded-3xl overflow-hidden bg-slate-950 border border-slate-800 shadow-2xl flex flex-col select-none">
      {/* 3D WebGL Canvas Container */}
      <div
        ref={mountRef}
        className={`w-full h-full relative touch-none ${
          isHoveringVertex ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />

        {/* Click-to-rename Vertex Popover (Solid background, no backdrop-blur over WebGL) */}
        {editingVertex && (
          <div
            className="absolute top-4 left-4 z-20 bg-slate-900 border border-amber-400/70 rounded-2xl p-3 shadow-2xl w-64 space-y-2"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-xs font-bold text-amber-300">
              <span className="inline-flex items-center gap-1.5">
                <Pencil size={12} />
                <span>Đổi tên đỉnh [{editingVertex.currentName}]</span>
              </span>
              <button
                type="button"
                onClick={() => setEditingVertex(null)}
                className="text-slate-400 hover:text-white p-0.5 rounded cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <form onSubmit={handleSaveVertexRename} className="flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                maxLength={8}
                value={vertexNameDraft}
                onChange={(e) => {
                  setVertexNameDraft(e.target.value);
                  setVertexRenameError(null);
                }}
                placeholder="Tên đỉnh..."
                className="flex-1 h-8 px-2.5 rounded-lg bg-slate-800 border border-slate-600 text-white text-xs font-bold focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                className="h-8 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center gap-1 cursor-pointer"
              >
                <Check size={13} />
                <span>Lưu</span>
              </button>
            </form>
            {vertexRenameError && (
              <p className="text-[10px] text-rose-400 font-semibold">{vertexRenameError}</p>
            )}
          </div>
        )}

        {/* Quick Toolbar (Top-Right) */}
        <div className="absolute top-4 right-4 z-10 flex items-center gap-1.5 bg-slate-900/95 border border-slate-700/80 p-1.5 rounded-2xl shadow-lg">
          <button
            type="button"
            onClick={() => setAutoRotate(!autoRotate)}
            className={`p-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              autoRotate ? 'bg-cyan-600 text-white shadow-md' : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
            title={autoRotate ? 'Tạm dừng xoay' : 'Bật xoay tự động'}
          >
            {autoRotate ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button
            type="button"
            onClick={() => handleZoom(-1.0)}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-all cursor-pointer"
            title="Phóng to"
          >
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(1.0)}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-all cursor-pointer"
            title="Thu nhỏ"
          >
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            onClick={handleResetCamera}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-all cursor-pointer"
            title="Góc nhìn ban đầu"
          >
            <RotateCcw size={15} />
          </button>
          <button
            type="button"
            onClick={() => setIsAiPanelOpen((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-md transition-all cursor-pointer ${
              isAiPanelOpen
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/40'
            }`}
            title="Nhờ AI LIKI đọc đề bài hoặc ảnh để dựng hình 3D tự động"
          >
            <Sparkles size={14} />
            <span>AI Vẽ Hình</span>
          </button>
          <button
            type="button"
            onClick={handleExportSnapshot}
            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-cyan-600/30 transition-all cursor-pointer"
            title="Xuất ảnh chụp 3D độ phân giải cao"
          >
            <Download size={14} />
            <span>{snapshotSuccess ? 'Đã lưu!' : 'Chụp ảnh'}</span>
          </button>
        </div>

        {/* AI LIKI 3D Popover Panel */}
        {isAiPanelOpen && (
          <div
            className={`absolute top-16 right-4 z-20 w-80 bg-slate-900 border rounded-2xl p-3.5 shadow-2xl space-y-2.5 text-xs transition-colors ${
              isAiDragOver ? 'border-cyan-400 border-dashed ring-2 ring-cyan-500/40' : 'border-cyan-500/50'
            }`}
            onPointerDown={(e) => e.stopPropagation()}
            onPaste={(e) => {
              const items = e.clipboardData?.items;
              if (!items) return;
              for (let i = 0; i < items.length; i++) {
                if (items[i].type.startsWith('image/')) {
                  const f = items[i].getAsFile();
                  if (f) {
                    e.preventDefault();
                    resizeAiImageFile(f);
                    break;
                  }
                }
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!isAiDragOver) setIsAiDragOver(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsAiDragOver(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsAiDragOver(false);
              const f = e.dataTransfer?.files?.[0];
              if (f) resizeAiImageFile(f);
            }}
          >
            <div className="flex items-center justify-between text-cyan-300 font-extrabold">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles size={14} />
                <span>AI LIKI Dựng Khối 3D</span>
              </span>
              <button
                type="button"
                onClick={() => setIsAiPanelOpen(false)}
                className="text-slate-400 hover:text-white p-0.5 rounded cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <textarea
              rows={3}
              value={aiPrompt}
              onChange={(e) => {
                setAiPrompt(e.target.value);
                if (aiError) setAiError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (!isAiLoading) void handleRunAiDraw3DWebGL();
                }
              }}
              placeholder="Nhập đề bài hoặc dán (Ctrl+V) / kéo-thả ảnh bài toán 3D vào khung..."
              className="w-full p-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-[11px] placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 resize-none"
            />
            {aiImageUrl && (
              <div className="flex items-center gap-2 bg-slate-800 border border-slate-700 rounded-xl p-1.5">
                <img src={aiImageUrl} alt="Ảnh đề 3D" className="h-10 w-12 object-cover rounded-lg" />
                <span className="text-[10.5px] text-slate-300 flex-1">Đã chọn ảnh đề bài</span>
                <button
                  type="button"
                  onClick={() => setAiImageUrl('')}
                  className="text-rose-400 hover:text-rose-300 p-1 cursor-pointer"
                  title="Gỡ ảnh"
                >
                  <X size={12} />
                </button>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <input
                ref={aiImageInputRef}
                type="file"
                accept="image/*,.heic,.heif,.bmp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    resizeAiImageFile(f);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                onClick={() => aiImageInputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <ImageIcon size={13} className="text-cyan-400" />
                <span>Ảnh đề</span>
              </button>
              <button
                type="button"
                disabled={isAiLoading}
                onClick={() => void handleRunAiDraw3DWebGL()}
                className="flex-1 py-1.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-extrabold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isAiLoading ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                <span>
                  {isAiLoading
                    ? aiImageUrl
                      ? 'Đang đọc ảnh...'
                      : 'Đang dựng...'
                    : aiImageUrl
                      ? 'Đọc Ảnh & Dựng 3D'
                      : 'Dựng Hình 3D'}
                </span>
              </button>
            </div>
            {aiError && <p className="text-[10.5px] text-rose-400 font-semibold">{aiError}</p>}
          </div>
        )}

        {aiSummary && !isAiPanelOpen && (
          <div
            className="absolute top-16 right-4 z-10 max-w-xs bg-slate-900/95 border border-emerald-500/40 rounded-2xl px-3 py-2 text-[11px] text-emerald-200 shadow-lg space-y-1.5"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <span>{aiSummary}</span>
              <button
                type="button"
                onClick={() => {
                  setAiSummary(null);
                  setAiExtractedText('');
                }}
                className="text-emerald-400 hover:text-white shrink-0 cursor-pointer"
              >
                <X size={12} />
              </button>
            </div>
            {aiExtractedText && (
              <div className="border-t border-slate-700/80 pt-1.5 space-y-1 text-[10.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-cyan-300">Đọc từ ảnh:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAiPrompt(aiExtractedText);
                      setIsAiPanelOpen(true);
                    }}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold text-[10px] cursor-pointer"
                  >
                    Dùng làm đề bài
                  </button>
                </div>
                <p className="text-slate-300 whitespace-pre-wrap leading-snug max-h-24 overflow-y-auto">{aiExtractedText}</p>
              </div>
            )}
          </div>
        )}

        {/* Collapsible Floating Control Dock (solid rgba surfaces, no backdrop-blur) */}
        <div className="absolute bottom-4 left-4 z-10 max-w-sm w-full bg-slate-900/95 border border-slate-700/80 rounded-2xl p-3.5 shadow-2xl transition-all">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Compass size={16} className="text-cyan-400" />
              <span className="text-xs font-black text-white uppercase tracking-wider">Mô Hình 3D Đa Diện & Mặt Cong</span>
            </div>
            <button
              type="button"
              onClick={() => setIsDockCollapsed(!isDockCollapsed)}
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {isDockCollapsed ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
            </button>
          </div>

          {!isDockCollapsed && (
            <div className="pt-2.5 space-y-2 text-xs">
              {/* Shape Selector */}
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                  Chọn Khối Không Gian / Mặt Cong:
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {shapeButtons.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setCurrentShape(item.id);
                        setCustomVertexNames({});
                        setEditingVertex(null);
                        setAiOverlay(null);
                        resetLengths3D();
                      }}
                      className={`py-1 px-2 rounded-xl text-[11px] font-bold text-left transition-all cursor-pointer ${
                        currentShape === item.id
                          ? 'bg-blue-600 text-white shadow'
                          : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Pyramid Base Sub-Selector */}
              {currentShape === 'pyramid_s_abcd' && (
                <div className="pt-1.5 border-t border-slate-800 space-y-1.5">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                      Dạng đáy chóp S.ABCD:
                    </label>
                    <div className="grid grid-cols-3 gap-1">
                      {(['parallelogram', 'trapezoid', 'quadrilateral'] as PyramidBaseType[]).map((base) => (
                        <button
                          key={base}
                          type="button"
                          onClick={() => {
                            setPyramidBaseType(base);
                            setAiOverlay(null);
                            resetLengths3D();
                          }}
                          className={`py-1 px-1.5 rounded-lg text-[10px] font-bold text-center transition-all cursor-pointer ${
                            pyramidBaseType === base
                              ? 'bg-amber-500 text-slate-950 shadow'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {PYRAMID_BASE_LABELS[base]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {pyramidBaseType === 'trapezoid' && (
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                        Loại hình thang:
                      </label>
                      <div className="grid grid-cols-3 gap-1">
                        {(['normal', 'isosceles', 'right'] as TrapezoidVariant[]).map((variant) => (
                          <button
                            key={variant}
                            type="button"
                            onClick={() => {
                              setTrapezoidVariant(variant);
                              setAiOverlay(null);
                              resetLengths3D();
                            }}
                            className={`py-1 px-1.5 rounded-lg text-[10px] font-bold text-center transition-all cursor-pointer ${
                              trapezoidVariant === variant
                                ? 'bg-cyan-500 text-slate-950 shadow'
                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {TRAPEZOID_VARIANT_LABELS[variant]}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Segment Length Proportional Editor */}
              {solverKind && (
                <div className="pt-1.5 border-t border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowLengthPanel(!showLengthPanel)}
                      className={`flex-1 py-1 px-2 rounded-lg text-[10px] font-bold flex items-center justify-between transition-colors cursor-pointer ${
                        showLengthPanel
                          ? 'bg-sky-900/70 text-sky-200 border border-sky-500/40'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Ruler size={12} className="text-sky-400" />
                        <span>Độ dài cạnh &amp; tỷ lệ đỉnh</span>
                      </span>
                      <span>{showLengthPanel ? 'ẨN' : 'NHẬP'}</span>
                    </button>
                    {Object.keys(constrainedLengths).length > 0 && (
                      <button
                        type="button"
                        onClick={resetLengths3D}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-300 hover:text-rose-300 text-[10px] font-bold cursor-pointer"
                      >
                        Đặt lại
                      </button>
                    )}
                  </div>

                  {showLengthPanel && (
                    <div
                      className="bg-slate-950/90 border border-slate-800 rounded-xl p-2 space-y-1.5 max-h-40 overflow-y-auto"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      {lengthWarning && (
                        <p className="text-[10px] text-amber-300 bg-amber-950/60 border border-amber-500/30 rounded-lg px-2 py-1">
                          {lengthWarning}
                        </p>
                      )}
                      {getShapeEdgeDescriptors(solverKind).map((ed) => {
                        const p1 = currentActiveVerts[ed.p1];
                        const p2 = currentActiveVerts[ed.p2];
                        if (!p1 || !p2) return null;
                        const resolvePointDisplay = (rawKey: string) => {
                          const mapped =
                            rawKey === 'A1'
                              ? "A'"
                              : rawKey === 'B1'
                              ? "B'"
                              : rawKey === 'C1'
                              ? "C'"
                              : rawKey === 'D1'
                              ? "D'"
                              : rawKey === 'O1'
                              ? "O'"
                              : rawKey;
                          return customVertexNames[mapped] || mapped;
                        };
                        const k1Label = resolvePointDisplay(ed.p1);
                        const k2Label = resolvePointDisplay(ed.p2);
                        const curUnit =
                          Math.round((dist3D(p1, p2) / (lengthUnitScale || 0.75)) * 100) / 100;
                        const isLocked = constrainedLengths[ed.key] !== undefined;
                        const draftVal =
                          lengthDrafts[ed.key] !== undefined
                            ? lengthDrafts[ed.key]
                            : isLocked
                            ? String(constrainedLengths[ed.key])
                            : '';
                        return (
                          <div key={ed.key} className="flex items-center justify-between gap-2 text-[10.5px]">
                            <span className="text-slate-300 font-mono font-bold inline-flex items-center gap-1">
                              {isLocked && <Lock size={9} className="text-sky-400" />}
                              <span>
                                {k1Label}
                                {k2Label}
                              </span>
                              <span className="text-[9.5px] font-sans font-normal text-slate-500">
                                ({ed.category})
                              </span>
                            </span>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step="any"
                                min="0.01"
                                value={draftVal}
                                placeholder={String(curUnit)}
                                onChange={(e) =>
                                  setLengthDrafts((prev) => ({
                                    ...prev,
                                    [ed.key]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitSingleEdge3D(ed.key, draftVal);
                                  }
                                }}
                                onBlur={() => {
                                  const t = draftVal.trim();
                                  if (!t && !isLocked) return;
                                  const n = parseFloat(t.replace(',', '.'));
                                  if (isLocked && n === constrainedLengths[ed.key]) return;
                                  commitSingleEdge3D(ed.key, draftVal);
                                }}
                                className="w-14 h-6 px-1 rounded bg-slate-800 border border-slate-700 text-white font-mono text-[10.5px] text-center focus:outline-none focus:border-sky-400"
                              />
                              {isLocked && (
                                <button
                                  type="button"
                                  onClick={() => commitSingleEdge3D(ed.key, '')}
                                  className="text-slate-400 hover:text-rose-400 p-0.5 cursor-pointer"
                                >
                                  <X size={11} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Toggles */}
              <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowSectionPlane(!showSectionPlane)}
                  className={`py-1 px-2 rounded-lg text-[10px] font-bold flex items-center justify-between transition-colors cursor-pointer ${
                    showSectionPlane ? 'bg-pink-950/60 text-pink-300 border border-pink-500/30' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  <span>Thiết diện (Cắt)</span>
                  <span>{showSectionPlane ? 'BẬT' : 'TẮT'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHeightPillar(!showHeightPillar)}
                  className={`py-1 px-2 rounded-lg text-[10px] font-bold flex items-center justify-between transition-colors cursor-pointer ${
                    showHeightPillar ? 'bg-red-950/60 text-red-300 border border-red-500/30' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  <span>{heightLabel}</span>
                  <span>{showHeightPillar ? 'BẬT' : 'TẮT'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWireframeMode(!wireframeMode)}
                  className={`py-1 px-2 rounded-lg text-[10px] font-bold flex items-center justify-between transition-colors cursor-pointer ${
                    wireframeMode ? 'bg-cyan-950/60 text-cyan-300 border border-cyan-500/30' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  <span>Khung lưới (Wire)</span>
                  <span>{wireframeMode ? 'BẬT' : 'TẮT'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCoordinateAxes(!showCoordinateAxes)}
                  className={`py-1 px-2 rounded-lg text-[10px] font-bold flex items-center justify-between transition-colors cursor-pointer ${
                    showCoordinateAxes ? 'bg-blue-950/60 text-blue-300 border border-blue-500/30' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  <span>Hệ trục Oxyz</span>
                  <span>{showCoordinateAxes ? 'BẬT' : 'TẮT'}</span>
                </button>
              </div>

              {/* Opacity Slider */}
              <div className="pt-1.5 border-t border-slate-800 space-y-1">
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>Độ trong suốt khối:</span>
                  <span className="font-mono text-cyan-400">{Math.round(opacityVal * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={opacityVal}
                  onChange={(e) => setOpacityVal(parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

