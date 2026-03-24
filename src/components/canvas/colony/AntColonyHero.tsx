import { useEffect, useRef, useCallback, useState, useMemo } from "react";
import { ZoomIn, ZoomOut, Layers, Route, RotateCcw, X, Shield, Zap, Server, Database, Globe, Cpu, Activity, RefreshCw, Map as MapIcon, Users } from "lucide-react";
import type { Camera, Ant, PheromoneSegment, TooltipState, LayerType, ColonyNode, ColonyConnection } from "./types";
import { NODES, CONNECTIONS, FEATURE_TRAILS } from "./data";

// ─── Constants ───────────────────────────────────────────────────────────────

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const MAX_ANTS = 30;
const MAX_PHEROMONES = 400;
const MOBILE_BREAKPOINT = 640;

// ─── Precomputed lookups ─────────────────────────────────────────────────────

const NODE_MAP = new Map<string, ColonyNode>();
for (const n of NODES) NODE_MAP.set(n.id, n);

// ─── Palette (HSL matching design tokens) ────────────────────────────────────

const PAL_DARK = {
  bg:          "hsl(222,30%,6%)",
  surface:     "hsl(222,25%,10%)",
  surfaceLt:   "hsl(222,22%,13%)",
  border:      "hsl(220,20%,18%)",
  borderLt:    "hsl(220,18%,24%)",
  text:        "hsl(210,30%,88%)",
  textDim:     "hsl(215,15%,55%)",
  textMuted:   "hsl(215,12%,40%)",
  accent:      "hsl(16,85%,56%)",
  accentGlow:  "hsla(16,85%,56%,0.35)",
  accentSoft:  "hsla(16,85%,56%,0.12)",
  teal:        "hsl(175,65%,48%)",
  tealGlow:    "hsla(175,65%,48%,0.30)",
  tealSoft:    "hsla(175,65%,48%,0.10)",
  blue:        "hsl(220,80%,62%)",
  blueGlow:    "hsla(220,80%,62%,0.30)",
  blueSoft:    "hsla(220,80%,62%,0.10)",
  purple:      "hsl(260,65%,60%)",
  purpleGlow:  "hsla(260,65%,60%,0.30)",
  purpleSoft:  "hsla(260,65%,60%,0.10)",
  amber:       "hsl(38,90%,55%)",
  amberGlow:   "hsla(38,90%,55%,0.30)",
  amberSoft:   "hsla(38,90%,55%,0.10)",
  cyan:        "hsl(195,75%,55%)",
  cyanGlow:    "hsla(195,75%,55%,0.30)",
  cyanSoft:    "hsla(195,75%,55%,0.10)",
  rose:        "hsl(85,55%,52%)",
  roseGlow:    "hsla(85,55%,52%,0.28)",
  roseSoft:    "hsla(85,55%,52%,0.10)",
  tunnelBase:  "hsla(220,20%,20%,0.40)",
  tunnelHover: "hsla(16,85%,56%,0.20)",
  nodeBody:    "hsl(222,25%,12%)",
  nodeBodyHov: "hsl(222,22%,16%)",
  // Tinted fills per kind
  mfeFill:     "hsl(195,22%,13%)",
  dbFill:      "hsl(222,28%,12%)",
  eventFill:   "hsl(222,22%,14%)",
  svcFill:     "hsl(85,15%,12%)",
  infraFill:   "hsl(258,22%,14%)",
  extFill:     "hsl(45,20%,14%)",
  bandAlt:     "hsla(220,20%,10%,0.3)",
  bandSep:     "hsla(220,18%,22%,0.3)",
  bgGrad0:     "hsl(222,28%,8%)",
  bgGrad1:     "hsl(222,30%,6%)",
  bgGrad2:     "hsl(222,32%,4%)",
  vignetteColor: "hsl(222,30%,6%)",
};

const PAL_LIGHT = {
  bg:          "hsl(225,14%,95%)",
  surface:     "hsl(0,0%,100%)",
  surfaceLt:   "hsl(220,14%,96%)",
  border:      "hsl(220,13%,82%)",
  borderLt:    "hsl(220,12%,72%)",
  text:        "hsl(222,25%,15%)",
  textDim:     "hsl(220,10%,35%)",
  textMuted:   "hsl(220,8%,50%)",
  accent:      "hsl(16,80%,46%)",
  accentGlow:  "hsla(16,80%,46%,0.30)",
  accentSoft:  "hsla(16,80%,46%,0.10)",
  teal:        "hsl(175,55%,32%)",
  tealGlow:    "hsla(175,55%,32%,0.25)",
  tealSoft:    "hsla(175,55%,32%,0.08)",
  blue:        "hsl(220,65%,45%)",
  blueGlow:    "hsla(220,65%,45%,0.25)",
  blueSoft:    "hsla(220,65%,45%,0.08)",
  purple:      "hsl(260,55%,50%)",
  purpleGlow:  "hsla(260,55%,50%,0.25)",
  purpleSoft:  "hsla(260,55%,50%,0.08)",
  amber:       "hsl(38,80%,42%)",
  amberGlow:   "hsla(38,80%,42%,0.25)",
  amberSoft:   "hsla(38,80%,42%,0.08)",
  cyan:        "hsl(195,65%,38%)",
  cyanGlow:    "hsla(195,65%,38%,0.25)",
  cyanSoft:    "hsla(195,65%,38%,0.08)",
  rose:        "hsl(85,40%,35%)",
  roseGlow:    "hsla(85,40%,35%,0.22)",
  roseSoft:    "hsla(85,40%,35%,0.07)",
  tunnelBase:  "hsla(220,14%,78%,0.60)",
  tunnelHover: "hsla(16,80%,46%,0.18)",
  nodeBody:    "hsl(0,0%,100%)",
  nodeBodyHov: "hsl(220,18%,96%)",
  mfeFill:     "hsl(195,18%,97%)",
  dbFill:      "hsl(220,25%,96%)",
  eventFill:   "hsl(16,20%,97%)",
  svcFill:     "hsl(85,12%,97%)",
  infraFill:   "hsl(258,18%,97%)",
  extFill:     "hsl(45,25%,97%)",
  bandAlt:     "hsla(225,14%,90%,0.6)",
  bandSep:     "hsla(220,12%,76%,0.5)",
  bgGrad0:     "hsl(225,14%,94%)",
  bgGrad1:     "hsl(225,14%,95%)",
  bgGrad2:     "hsl(225,14%,96%)",
  vignetteColor: "hsl(225,14%,95%)",
};

type Palette = typeof PAL_DARK;

function getKindStyle(PAL: Palette, kind: string) {
  switch (kind) {
    case "microfrontend":   return { fill: PAL.mfeFill, border: PAL.cyan, borderAlpha: 0.55, glow: PAL.cyanSoft, accentColor: PAL.cyan };
    case "database":        return { fill: PAL.dbFill,  border: PAL.blue, borderAlpha: 0.55, glow: PAL.blueSoft, accentColor: PAL.blue };
    case "event-bus":       return { fill: PAL.eventFill, border: PAL.accent, borderAlpha: 0.55, glow: PAL.accentSoft, accentColor: PAL.accent };
    case "infrastructure":  return { fill: PAL.infraFill, border: PAL.purple, borderAlpha: 0.55, glow: PAL.purpleSoft, accentColor: PAL.purple };
    case "external":        return { fill: PAL.extFill, border: PAL.amber, borderAlpha: 0.55, glow: PAL.amberSoft, accentColor: PAL.amber };
    default:                return { fill: PAL.svcFill, border: PAL.rose, borderAlpha: 0.5, glow: PAL.roseSoft, accentColor: PAL.rose };
  }
}

function getConnStyles(PAL: Palette, isDark: boolean) {
  return {
    api:   { color: isDark ? "hsla(220,18%,35%,0.5)" : "hsla(220,12%,60%,0.5)", dash: [] as number[], width: isDark ? 1 : 1.2, label: "API" },
    event: { color: isDark ? "hsla(16,85%,56%,0.45)" : "hsla(16,80%,46%,0.45)", dash: [6, 4], width: isDark ? 1.4 : 1.6, label: "Event" },
    data:  { color: isDark ? "hsla(220,80%,62%,0.3)" : "hsla(220,65%,45%,0.35)", dash: [3, 5], width: isDark ? 1 : 1.2, label: "Data" },
  };
}

// ─── Team Colors ─────────────────────────────────────────────────────────────
const TEAM_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  "Platform Team":      { bg: "hsla(220,80%,62%,0.15)", text: "hsl(220,80%,62%)",  border: "hsla(220,80%,62%,0.3)" },
  "Commerce Team":      { bg: "hsla(16,85%,56%,0.15)",  text: "hsl(16,85%,56%)",   border: "hsla(16,85%,56%,0.3)" },
  "Identity Team":      { bg: "hsla(175,65%,48%,0.15)", text: "hsl(175,65%,48%)",  border: "hsla(175,65%,48%,0.3)" },
  "Discovery Team":     { bg: "hsla(260,65%,60%,0.15)", text: "hsl(260,65%,60%)",  border: "hsla(260,65%,60%,0.3)" },
  "Growth Team":        { bg: "hsla(38,90%,55%,0.15)",  text: "hsl(38,90%,55%)",   border: "hsla(38,90%,55%,0.3)" },
  "Data Team":          { bg: "hsla(195,75%,55%,0.15)", text: "hsl(195,75%,55%)",  border: "hsla(195,75%,55%,0.3)" },
  "Infrastructure Team":{ bg: "hsla(280,60%,55%,0.15)", text: "hsl(280,60%,55%)",  border: "hsla(280,60%,55%,0.3)" },
  "Internal Tools Team":{ bg: "hsla(330,65%,55%,0.15)", text: "hsl(330,65%,55%)",  border: "hsla(330,65%,55%,0.3)" },
  "Support Team":       { bg: "hsla(85,55%,52%,0.15)",  text: "hsl(85,55%,52%)",   border: "hsla(85,55%,52%,0.3)" },
  "External":           { bg: "hsla(45,80%,50%,0.15)",  text: "hsl(45,80%,50%)",   border: "hsla(45,80%,50%,0.3)" },
};

function getTeamColor(owner: string | undefined) {
  if (!owner) return { bg: "hsla(220,15%,50%,0.1)", text: "hsl(220,15%,55%)", border: "hsla(220,15%,50%,0.2)" };
  return TEAM_COLORS[owner] ?? { bg: "hsla(220,15%,50%,0.1)", text: "hsl(220,15%,55%)", border: "hsla(220,15%,50%,0.2)" };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function quadBezier(ax: number, ay: number, cx: number, cy: number, bx: number, by: number, t: number) {
  const u = 1 - t;
  return { x: u * u * ax + 2 * u * t * cx + t * t * bx, y: u * u * ay + 2 * u * t * cy + t * t * by };
}

function getControlPoint(n1: ColonyNode, n2: ColonyNode, cw: number, ch: number) {
  const x1 = n1.x * cw, y1 = n1.y * ch;
  const x2 = n2.x * cw, y2 = n2.y * ch;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1, dy = y2 - y1;
  const off = Math.min(Math.abs(dy) * 0.25, 40);
  return { cx: mx + (dy > 0 ? -off * 0.3 : off * 0.3), cy: my + Math.abs(dx) * 0.08 };
}

function distToQuadBezier(px: number, py: number, ax: number, ay: number, cx: number, cy: number, bx: number, by: number) {
  let min = Infinity;
  for (let t = 0; t <= 1; t += 0.04) {
    const p = quadBezier(ax, ay, cx, cy, bx, by, t);
    const d = Math.hypot(p.x - px, p.y - py);
    if (d < min) min = d;
  }
  return min;
}

// ─── Node shapes ─────────────────────────────────────────────────────────────

function drawNodeShape(ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, w: number, h: number) {
  switch (kind) {
    case "microfrontend": {
      // ── C4/UML: UI Component — rounded rect with "browser tab" bar on top ──
      const r = Math.min(h * 0.15, 8);
      const barH = h * 0.22;
      // Main body
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - h / 2, w, h, r);
      // Tab bar line (drawn as part of shape for fill)
      ctx.moveTo(x - w / 2, y - h / 2 + barH);
      ctx.lineTo(x + w / 2, y - h / 2 + barH);
      break;
    }
    case "database": {
      // ── UML/ER Standard: Cylinder (since 1970s) ──
      const ry = h * 0.22;
      ctx.beginPath();
      ctx.ellipse(x, y - h / 2 + ry, w / 2, ry, 0, Math.PI, 0);
      ctx.lineTo(x + w / 2, y + h / 2 - ry);
      ctx.ellipse(x, y + h / 2 - ry, w / 2, ry, 0, 0, Math.PI);
      ctx.closePath();
      break;
    }
    case "event-bus": {
      // ── AWS/AsyncAPI: Arrow-tube / pipeline shape (async messaging) ──
      const aw = w * 0.18; // arrow point width
      ctx.beginPath();
      ctx.moveTo(x - w / 2, y - h / 2);
      ctx.lineTo(x + w / 2 - aw, y - h / 2);
      ctx.lineTo(x + w / 2, y);
      ctx.lineTo(x + w / 2 - aw, y + h / 2);
      ctx.lineTo(x - w / 2, y + h / 2);
      ctx.lineTo(x - w / 2 + aw, y);
      ctx.closePath();
      break;
    }
    case "infrastructure": {
      // ── ArchiMate: Octagon (platform/infra) with gear-like feel ──
      const r = Math.min(w, h) / 2;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const angle = (Math.PI / 4) * i - Math.PI / 8;
        const px = x + r * Math.cos(angle);
        const py = y + r * Math.sin(angle);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case "external": {
      // ── C4 Model: Cloud shape (external system) ──
      const cw = w * 0.5;
      const ch = h * 0.45;
      ctx.beginPath();
      // Base ellipse
      ctx.ellipse(x, y + ch * 0.2, cw, ch * 0.7, 0, 0, Math.PI * 2);
      // Top-center bump
      ctx.moveTo(x + cw * 0.45, y - ch * 0.15);
      ctx.arc(x, y - ch * 0.35, cw * 0.48, 0, Math.PI, true);
      // Left bump
      ctx.moveTo(x - cw * 0.25, y - ch * 0.1);
      ctx.arc(x - cw * 0.5, y + ch * 0.05, cw * 0.35, -Math.PI * 0.4, Math.PI * 0.9, true);
      // Right bump
      ctx.moveTo(x + cw * 0.65, y + ch * 0.05);
      ctx.arc(x + cw * 0.5, y + ch * 0.05, cw * 0.35, -Math.PI * 0.5, Math.PI * 0.8, true);
      break;
    }
    default: {
      // ── Hexagonal Architecture: Hexagon for Services (Ports & Adapters) ──
      const r = Math.min(w, h) / 2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 6;
        const px = x + r * 1.15 * Math.cos(angle);
        const py = y + r * 0.95 * Math.sin(angle);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
  }
}

/** Draw the database top ellipse cap */
function drawCylinderCap(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fillColor: string, strokeColor: string, lineWidth: number) {
  const ry = h * 0.2;
  ctx.beginPath();
  ctx.ellipse(x, y - h / 2 + ry, w / 2, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

/** Draw a small directional arrow at the end of a connection */
function drawArrow(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size, -size * 0.45);
  ctx.lineTo(-size, size * 0.45);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

// ─── Component ───────────────────────────────────────────────────────────────

const AntColonyHero = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<number>(0);
  const timeRef = useRef(0);
  const dprRef = useRef(1);
  const sizeRef = useRef({ w: 0, h: 0 });

  const camRef = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const camInitRef = useRef(false);
  const dragRef = useRef<{ dragging: boolean; lastX: number; lastY: number }>({ dragging: false, lastX: 0, lastY: 0 });

  const antsRef = useRef<Ant[]>([]);
  const pheromoneRef = useRef<PheromoneSegment[]>([]);
  const hoveredNodeRef = useRef<string | null>(null);
  const hoveredConnRef = useRef<string | null>(null);

  const [tooltip, setTooltip] = useState<TooltipState>({ visible: false, x: 0, y: 0, text: "" });
  const [activeLayer, setActiveLayer] = useState<LayerType>("architecture");
  const [activeTrail, setActiveTrail] = useState<string | null>(null);
  const [showLayerMenu, setShowLayerMenu] = useState(false);
  const [showTrailMenu, setShowTrailMenu] = useState(false);
  const [showTeamMenu, setShowTeamMenu] = useState(false);
  const [activeTeam, setActiveTeam] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [selectedNode, setSelectedNode] = useState<ColonyNode | null>(null);
  const [selectedKind, setSelectedKind] = useState<string | null>(null);
  const [showLegend, setShowLegend] = useState(false);
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));
  

  useEffect(() => {
    const check = () => setIsDark(document.documentElement.classList.contains("dark"));
    const observer = new MutationObserver(check);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);


  const PAL = isDark ? PAL_DARK : PAL_LIGHT;
  const CONN_STYLES = useMemo(() => getConnStyles(PAL, isDark), [PAL, isDark]);

  const getNodeTrails = useCallback((nodeId: string) => {
    return FEATURE_TRAILS.filter(t => t.path.includes(nodeId));
  }, []);

  const visibleNodes = useMemo(() => NODES.filter(n => n.layers.includes(activeLayer)), [activeLayer]);
  const visibleConns = useMemo(() => {
    const nodeIds = new Set(visibleNodes.map(n => n.id));
    return CONNECTIONS.filter(c => c.layers.includes(activeLayer) && nodeIds.has(c.from) && nodeIds.has(c.to));
  }, [activeLayer, visibleNodes]);

  const trailData = useMemo(() => {
    if (!activeTrail) return null;
    return FEATURE_TRAILS.find(t => t.id === activeTrail) ?? null;
  }, [activeTrail]);

  const trailConnIds = useMemo(() => {
    if (!trailData) return new Set<string>();
    const ids = new Set<string>();
    for (let i = 0; i < trailData.path.length - 1; i++) {
      const a = trailData.path[i], b = trailData.path[i + 1];
      for (const c of CONNECTIONS) {
        if ((c.from === a && c.to === b) || (c.from === b && c.to === a)) ids.add(c.id);
      }
    }
    return ids;
  }, [trailData]);

  const trailNodeIds = useMemo(() => trailData ? new Set(trailData.path) : new Set<string>(), [trailData]);

  // ── Unique teams ──
  const uniqueTeams = useMemo(() => {
    const teams = new Set<string>();
    NODES.forEach(n => { if (n.owner) teams.add(n.owner); });
    return Array.from(teams).sort();
  }, []);

  // ── Team node/connection filtering ──
  const teamNodeIds = useMemo(() => {
    if (!activeTeam) return new Set<string>();
    return new Set(NODES.filter(n => n.owner === activeTeam).map(n => n.id));
  }, [activeTeam]);

  const teamConnIds = useMemo(() => {
    if (!activeTeam || teamNodeIds.size === 0) return new Set<string>();
    const ids = new Set<string>();
    CONNECTIONS.forEach(c => {
      if (teamNodeIds.has(c.from) || teamNodeIds.has(c.to)) ids.add(c.id);
    });
    return ids;
  }, [activeTeam, teamNodeIds]);

  // ── Resize ──
  const centerCamera = useCallback((w: number, h: number) => {
    const contentCenterX = 0.5 * w;
    const contentCenterY = 0.48 * h;
    const zoomX = w / (0.96 * w);
    const zoomY = h / (0.92 * h);
    const fitZoom = Math.min(zoomX, zoomY) * 0.88 / 1.3;
    camRef.current = { x: contentCenterX, y: contentCenterY, zoom: fitZoom };
  }, []);

  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const rect = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    dprRef.current = dpr;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = rect.width + "px";
    canvas.style.height = rect.height + "px";
    sizeRef.current = { w: rect.width, h: rect.height };
    setIsMobile(rect.width < MOBILE_BREAKPOINT);
    if (!camInitRef.current) {
      centerCamera(rect.width, rect.height);
      camInitRef.current = true;
    }
  }, [centerCamera]);

  const spawnAnt = useCallback(() => {
    if (antsRef.current.length >= (isMobile ? 10 : MAX_ANTS)) return;
    const conns = visibleConns;
    if (conns.length === 0) return;
    const idx = Math.floor(Math.random() * conns.length);
    antsRef.current.push({
      connectionIdx: idx,
      progress: 0,
      speed: 0.002 + Math.random() * 0.003,
      size: 1.5 + Math.random() * 1.5,
      reverse: Math.random() > 0.5,
    });
  }, [visibleConns, isMobile]);

  const worldToScreen = useCallback((wx: number, wy: number) => {
    const cam = camRef.current;
    return {
      x: (wx - cam.x) * cam.zoom + sizeRef.current.w / 2,
      y: (wy - cam.y) * cam.zoom + sizeRef.current.h / 2,
    };
  }, []);

  const screenToWorld = useCallback((sx: number, sy: number) => {
    const cam = camRef.current;
    return {
      x: (sx - sizeRef.current.w / 2) / cam.zoom + cam.x,
      y: (sy - sizeRef.current.h / 2) / cam.zoom + cam.y,
    };
  }, []);

  // ── Draw frame ──
  const draw = useCallback((ctx: CanvasRenderingContext2D, t: number) => {
    const dpr = dprRef.current;
    const { w, h } = sizeRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const cam = camRef.current;
    const zoom = cam.zoom;
    const nodes = visibleNodes;
    const conns = visibleConns;
    const hovNode = hoveredNodeRef.current;
    const hovConn = hoveredConnRef.current;
    const mobile = w < MOBILE_BREAKPOINT;
    const vw = w, vh = h;

    // ── Background ──
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, PAL.bgGrad0);
    bgGrad.addColorStop(0.4, PAL.bgGrad1);
    bgGrad.addColorStop(1, PAL.bgGrad2);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // ── Depth layers with network boundary zones ──
    ctx.save();
    ctx.globalAlpha = 0.25;
    const layerBands = [
      { y: -0.06, h: 0.06, label: "EXTERNAL / PUBLIC INTERNET", zone: "public" },
      { y: 0.0,   h: 0.18, label: "PRESENTATION LAYER (DMZ)",  zone: "dmz" },
      { y: 0.18,  h: 0.24, label: "APPLICATION SERVICES (VPC PRIVATE)", zone: "vpc" },
      { y: 0.42,  h: 0.25, label: "INFRASTRUCTURE / PLATFORM", zone: "infra" },
      { y: 0.67,  h: 0.33, label: "DATA LAYER (ISOLATED SUBNETS)", zone: "data" },
    ];
    for (let i = 0; i < layerBands.length; i++) {
      const band = layerBands[i];
      const sy = worldToScreen(0, band.y * vh).y;
      const sh = band.h * vh * zoom;
      if (i % 2 === 1) {
        ctx.fillStyle = PAL.bandAlt;
        ctx.fillRect(0, sy, w, sh);
      }
      // Zone boundary line with label
      if (i > 0) {
        ctx.strokeStyle = PAL.bandSep;
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 10]);
        ctx.beginPath();
        ctx.moveTo(30, sy);
        ctx.lineTo(w - 30, sy);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (!mobile) {
        ctx.fillStyle = PAL.textMuted;
        ctx.globalAlpha = 0.5;
        ctx.font = `600 ${Math.max(9, 10 * zoom)}px "Space Grotesk", system-ui, sans-serif`;
        ctx.textAlign = "left";
        ctx.fillText(band.label, 14, sy + 18 * zoom);
        ctx.globalAlpha = 0.25;

        // Zone security indicator (right side)
        const zoneColors: Record<string, string> = {
          public: PAL.amber,
          dmz: PAL.teal,
          vpc: PAL.accent,
          infra: PAL.purple,
          data: PAL.blue,
        };
        const zoneColor = zoneColors[band.zone] || PAL.textMuted;
        ctx.textAlign = "right";
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = zoneColor;
        const zoneLabel = band.zone === "public" ? "◯ PUBLIC" : band.zone === "dmz" ? "◐ DMZ" : band.zone === "vpc" ? "● PRIVATE" : band.zone === "data" ? "◉ ISOLATED" : "◈ PLATFORM";
        ctx.fillText(zoneLabel, w - 14, sy + 18 * zoom);
        ctx.globalAlpha = 0.25;
        ctx.textAlign = "left";
      }
    }
    ctx.restore();

    // ── Helper: get node screen position (using Map) ──
    const getNodePos = (nodeId: string) => {
      const n = NODE_MAP.get(nodeId);
      if (!n) return { x: 0, y: 0 };
      return worldToScreen(n.x * vw, n.y * vh);
    };

    const getNodeSize = (n: ColonyNode) => {
      const base = mobile ? 28 : 38;
      return base * (n.size ?? 1) * zoom;
    };

    // ── Draw connections ──
    for (const conn of conns) {
      const n1 = NODE_MAP.get(conn.from);
      const n2 = NODE_MAP.get(conn.to);
      if (!n1 || !n2) continue;
      if (activeTeam && !teamConnIds.has(conn.id)) continue;

      const p1 = getNodePos(conn.from);
      const p2 = getNodePos(conn.to);
      const n1World = { ...n1, x: n1.x * vw, y: n1.y * vh } as unknown as ColonyNode;
      const n2World = { ...n2, x: n2.x * vw, y: n2.y * vh } as unknown as ColonyNode;
      const cp = getControlPoint(
        n1World,
        n2World,
        1, 1
      );
      const cpScreen = worldToScreen(cp.cx, cp.cy);

      const isHovered = hovConn === conn.id || hovNode === conn.from || hovNode === conn.to;
      const isTrail = trailConnIds.has(conn.id);
      const isTeamConn = teamConnIds.has(conn.id);
      const style = CONN_STYLES[conn.kind] ?? CONN_STYLES.api;

      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo(cpScreen.x, cpScreen.y, p2.x, p2.y);

      if (isTrail && trailData) {
        // Outer glow (wide, soft)
        ctx.strokeStyle = trailData.color;
        ctx.lineWidth = 10 * zoom;
        ctx.globalAlpha = 0.05 + Math.sin(t * 1.2) * 0.02;
        ctx.setLineDash([]);
        ctx.stroke();

        // Mid glow
        ctx.lineWidth = 4 * zoom;
        ctx.globalAlpha = 0.15 + Math.sin(t * 1.5) * 0.05;
        ctx.stroke();

        // Core line with animated marching dash
        ctx.lineWidth = 2 * zoom;
        ctx.globalAlpha = 0.7;
        const dashLen = 12 * zoom;
        const gapLen = 8 * zoom;
        ctx.setLineDash([dashLen, gapLen]);
        ctx.lineDashOffset = -t * 30; // slower march
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
        ctx.globalAlpha = 1;
      } else if (isHovered) {
        ctx.strokeStyle = PAL.accentGlow;
        ctx.lineWidth = 4 * zoom;
        ctx.globalAlpha = 0.5;
        ctx.setLineDash([]);
        ctx.stroke();
        ctx.strokeStyle = PAL.accent;
        ctx.lineWidth = 1.5 * zoom;
        ctx.globalAlpha = 0.8;
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        const isEventConn = conn.kind === "event";
        const isEventsLayer = activeLayer === "events";

        if (isEventConn && isEventsLayer) {
          // ── Enhanced event connection in Events view: animated flowing dashes ──
          // Soft glow underlay
          ctx.setLineDash([]);
          ctx.strokeStyle = style.color;
          ctx.lineWidth = 6 * zoom;
          ctx.globalAlpha = 0.08 + Math.sin(t * 1.5 + p1.x * 0.01) * 0.03;
          ctx.stroke();

          // Animated marching dashes (flow direction)
          const dashLen = 8 * zoom;
          const gapLen = 6 * zoom;
          ctx.setLineDash([dashLen, gapLen]);
          ctx.lineDashOffset = -t * 40; // animated flow
          ctx.strokeStyle = style.color;
          ctx.lineWidth = (style.width ?? 1.4) * zoom * 1.2;
          ctx.globalAlpha = activeTrail ? 0.15 : 0.65;
          ctx.stroke();
          ctx.lineDashOffset = 0;
        } else {
          ctx.setLineDash(style.dash.map(d => d * zoom));
          ctx.strokeStyle = style.color;
          ctx.lineWidth = (style.width ?? 1) * zoom;
          const connDimmed = activeTrail && !isTrail;
          ctx.globalAlpha = connDimmed ? 0.15 : (isDark ? 0.5 : 0.65);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      ctx.setLineDash([]);

      // ── Connection label ──
      // Show on hover, trail, OR always for event connections in Events view
      const isEventConn = conn.kind === "event";
      const isEventsLayer = activeLayer === "events";
      const showLabel = (isHovered || isTrail) || (isEventConn && isEventsLayer && !activeTrail);

      if (showLabel && conn.label) {
        const labelT = 0.5;
        const labelPos = quadBezier(p1.x, p1.y, cpScreen.x, cpScreen.y, p2.x, p2.y, labelT);
        const labelFontSize = Math.max(7, (isEventConn && isEventsLayer ? 8 : 9) * zoom);
        ctx.font = `${isEventConn ? 600 : 500} ${labelFontSize}px "Space Grotesk", system-ui, sans-serif`;
        const labelText = conn.label;
        const textW = ctx.measureText(labelText).width;
        const padX = 5 * zoom;
        const padY = 3 * zoom;
        const bgH = labelFontSize + padY * 2;
        const bgW = textW + padX * 2;

        // Label background pill
        ctx.save();
        ctx.globalAlpha = isTrail ? 0.9 : (isEventConn && isEventsLayer ? 0.85 : 0.85);
        ctx.beginPath();
        ctx.roundRect(labelPos.x - bgW / 2, labelPos.y - bgH / 2, bgW, bgH, bgH / 2);
        const eventPillBg = isDark ? "hsl(16,30%,12%)" : "hsl(16,30%,96%)";
        ctx.fillStyle = isEventConn && isEventsLayer
          ? eventPillBg
          : (isDark ? PAL.surface : PAL.surfaceLt);
        ctx.fill();
        const pillBorder = isTrail && trailData
          ? trailData.color
          : isEventConn && isEventsLayer
            ? (isDark ? "hsla(16,85%,56%,0.5)" : "hsla(16,80%,46%,0.5)")
            : (isHovered ? PAL.accent : PAL.border);
        ctx.strokeStyle = pillBorder;
        ctx.lineWidth = 1;
        ctx.globalAlpha = isTrail ? 0.8 : 0.6;
        ctx.stroke();
        ctx.restore();

        // Label text
        ctx.save();
        ctx.globalAlpha = isTrail ? 0.95 : (isEventConn && isEventsLayer ? 0.8 : 0.9);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = isTrail && trailData
          ? trailData.color
          : isEventConn && isEventsLayer
            ? PAL.accent
            : PAL.text;
        ctx.fillText(labelText, labelPos.x, labelPos.y);
        ctx.restore();

        // Protocol/type badge below label
        if (!isTrail) {
          const badgeFontSize = Math.max(6, 7 * zoom);
          ctx.save();
          ctx.font = `600 ${badgeFontSize}px "Space Grotesk", system-ui, sans-serif`;
          const badgeY = labelPos.y + bgH / 2 + badgeFontSize + 2;
          ctx.globalAlpha = 0.5;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = PAL.textMuted;

          if (isEventConn && isEventsLayer) {
            // Show pub/sub indicator and bus type
            const fromNode = NODE_MAP.get(conn.from);
            const toNode = NODE_MAP.get(conn.to);
            const isPublish = toNode?.kind === "event-bus";
            const busLabel = (isPublish ? toNode : fromNode)?.label?.includes("SQS") ? "SQS" : "Kafka";
            const dirLabel = isPublish ? "⬆ PUB" : "⬇ SUB";
            ctx.fillStyle = isPublish
              ? (isDark ? "hsla(130,55%,55%,0.7)" : "hsla(130,55%,35%,0.7)")
              : (isDark ? "hsla(220,70%,65%,0.7)" : "hsla(220,65%,45%,0.7)");
            ctx.fillText(`${dirLabel} · ${busLabel}`, labelPos.x, badgeY);
          } else if (conn.kind === "api") {
            const dirLabel = conn.direction === "bi" ? "⇄" : "→";
            ctx.fillText(dirLabel + " " + conn.kind.toUpperCase(), labelPos.x, badgeY);
          }
          ctx.restore();
        }
      }

      // ── Directional arrows ──
      if (!activeTrail || isTrail) {
        const isBi = conn.direction === "bi";
        const arrowAlpha = isTrail ? 0.9 : (isHovered ? 0.8 : (activeTrail ? 0.15 : 0.5));
        const arrowSize = isTrail ? Math.max(6, 9 * zoom) : Math.max(4, 6 * zoom);
        const arrowColor = isTrail && trailData ? trailData.color : (isHovered ? PAL.accent : style.color);
        ctx.globalAlpha = arrowAlpha;

        // Forward arrow (from → to) at 85%
        const t82 = quadBezier(p1.x, p1.y, cpScreen.x, cpScreen.y, p2.x, p2.y, 0.80);
        const t88 = quadBezier(p1.x, p1.y, cpScreen.x, cpScreen.y, p2.x, p2.y, 0.86);
        const angleFwd = Math.atan2(t88.y - t82.y, t88.x - t82.x);
        drawArrow(ctx, t88.x, t88.y, angleFwd, arrowSize, arrowColor);

        // Reverse arrow (to → from) at 15% for bidirectional
        if (isBi) {
          const t12 = quadBezier(p1.x, p1.y, cpScreen.x, cpScreen.y, p2.x, p2.y, 0.14);
          const t18 = quadBezier(p1.x, p1.y, cpScreen.x, cpScreen.y, p2.x, p2.y, 0.20);
          const angleRev = Math.atan2(t12.y - t18.y, t12.x - t18.x);
          drawArrow(ctx, t12.x, t12.y, angleRev, arrowSize * 0.85, arrowColor);
        }

        ctx.globalAlpha = 1;
      }
    }

    // ── Pheromone trails ──
    const pheromones = pheromoneRef.current;
    for (let i = pheromones.length - 1; i >= 0; i--) {
      const p = pheromones[i];
      p.opacity -= 0.006;
      if (p.opacity <= 0) { pheromones.splice(i, 1); continue; }
      const sp = worldToScreen(p.x, p.y);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, p.size * zoom, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(16,85%,56%,${p.opacity * 0.35})`;
      ctx.fill();
    }

    // ── Ants ──
    const ants = antsRef.current;
    for (let i = ants.length - 1; i >= 0; i--) {
      const ant = ants[i];
      ant.progress += ant.speed;
      if (ant.progress >= 1) { ants.splice(i, 1); continue; }

      const conn = conns[ant.connectionIdx % conns.length];
      if (!conn) { ants.splice(i, 1); continue; }

      const n1 = NODE_MAP.get(conn.from);
      const n2 = NODE_MAP.get(conn.to);
      if (!n1 || !n2) continue;

      const isTrailAnt = trailConnIds.has(conn.id);
      // When a trail is active, dim non-trail ants heavily
      if (activeTrail && !isTrailAnt) {
        ant.progress += ant.speed;
        if (ant.progress >= 1) { ants.splice(i, 1); }
        continue;
      }

      const w1x = n1.x * vw, w1y = n1.y * vh;
      const w2x = n2.x * vw, w2y = n2.y * vh;
      const n1World = { ...n1, x: w1x, y: w1y } as unknown as ColonyNode;
      const n2World = { ...n2, x: w2x, y: w2y } as unknown as ColonyNode;
      const cpW = getControlPoint(n1World, n2World, 1, 1);
      const prog = ant.reverse ? 1 - ant.progress : ant.progress;
      const wp = quadBezier(w1x, w1y, cpW.cx, cpW.cy, w2x, w2y, prog);
      const sp = worldToScreen(wp.x, wp.y);

      if (pheromones.length < MAX_PHEROMONES && Math.random() > 0.6) {
        pheromones.push({ x: wp.x, y: wp.y, opacity: 0.8, size: ant.size * 1.5 });
      }

      const antColor = isTrailAnt && trailData ? trailData.color : PAL.accent;
      const antGlowAlpha = isTrailAnt ? 0.45 : 0.3;

      // Glow
      const glowGrad = ctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, ant.size * 5 * zoom);
      glowGrad.addColorStop(0, antColor.replace(")", `,${antGlowAlpha})`).replace("hsl(", "hsla("));
      glowGrad.addColorStop(1, "transparent");
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, ant.size * (isTrailAnt ? 6 : 5) * zoom, 0, Math.PI * 2);
      ctx.fillStyle = glowGrad;
      ctx.fill();

      // Body segments
      const sz = ant.size * (isTrailAnt ? 1.3 : 1) * zoom;
      ctx.fillStyle = antColor;
      ctx.beginPath(); ctx.arc(sp.x, sp.y, sz, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(sp.x - sz * 1.3, sp.y, sz * 0.7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(sp.x + sz * 1.3, sp.y, sz * 0.65, 0, Math.PI * 2); ctx.fill();
    }

    // ── Nodes ──
    for (const node of nodes) {
      if (activeTeam && !teamNodeIds.has(node.id)) continue;
      const sp = getNodePos(node.id);
      const sz = getNodeSize(node);
      const isHov = hovNode === node.id;
      const isTrail = trailNodeIds.has(node.id);
      const dimmed = (activeTrail && !isTrail && !isHov);
      const kindStyle = getKindStyle(PAL, node.kind);
      const pulse = Math.sin(t * 1.8 + node.x * 10 + node.y * 7) * 0.08 + 0.92;

      const nw = node.kind === "event-bus" ? sz * 1.6 : node.kind === "external" ? sz * 1.4 : node.kind === "infrastructure" ? sz * 1.1 : sz * 1.6;
      const nh = node.kind === "database" ? sz * 1.2 : node.kind === "event-bus" ? sz * 0.8 : node.kind === "external" ? sz * 1.0 : node.kind === "infrastructure" ? sz * 1.1 : sz * 1.0;

      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.25;

      // Outer glow for hovered / trail nodes
      if (isHov || isTrail) {
        const glowR = Math.max(nw, nh) * 1.8 * pulse;
        const glowGrad = ctx.createRadialGradient(sp.x, sp.y, sz * 0.3, sp.x, sp.y, glowR);
        const glowColor = isTrail && trailData ? trailData.color : kindStyle.accentColor;
        glowGrad.addColorStop(0, glowColor.replace(")", ",0.22)").replace("hsl(", "hsla("));
        glowGrad.addColorStop(1, "transparent");
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, glowR, 0, Math.PI * 2);
        ctx.fillStyle = glowGrad;
        ctx.fill();
      }

      // Shape fill with shadow
      drawNodeShape(ctx, node.kind, sp.x, sp.y, nw, nh);
      ctx.save();
      ctx.shadowColor = isDark ? "rgba(0,0,0,0.3)" : "rgba(0,0,0,0.1)";
      ctx.shadowBlur = 10 * zoom;
      ctx.shadowOffsetY = 3 * zoom;
      ctx.fillStyle = isHov ? PAL.nodeBodyHov : kindStyle.fill;
      ctx.fill();
      ctx.restore();

      // Shape stroke
      drawNodeShape(ctx, node.kind, sp.x, sp.y, nw, nh);
      const borderColor = isTrail && trailData ? trailData.color : (isHov ? kindStyle.accentColor : kindStyle.border);
      ctx.strokeStyle = borderColor;
      ctx.globalAlpha = isHov || isTrail ? 0.9 : kindStyle.borderAlpha;
      ctx.lineWidth = isHov || isTrail ? 2 : 1.2;
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Database cylinder top cap
      if (node.kind === "database") {
        const capFill = isDark ? "hsl(220,28%,15%)" : "hsl(220,20%,94%)";
        drawCylinderCap(ctx, sp.x, sp.y, nw, nh, capFill, borderColor, isHov ? 2 : 1.2);
      }

      // MFE browser-bar decoration (3 dots + separator line)
      if (node.kind === "microfrontend") {
        const barH = nh * 0.22;
        const barY = sp.y - nh / 2 + barH / 2;
        const dotR = Math.max(1.2, 2 * zoom);
        const dotStartX = sp.x - nw / 2 + dotR * 2.5;
        const dotColors = ["hsl(0,70%,55%)", "hsl(45,80%,55%)", "hsl(130,55%,45%)"];
        for (let d = 0; d < 3; d++) {
          ctx.beginPath();
          ctx.arc(dotStartX + d * dotR * 3, barY, dotR, 0, Math.PI * 2);
          ctx.fillStyle = dotColors[d];
          ctx.globalAlpha = 0.6;
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        // Bar separator line
        ctx.beginPath();
        ctx.moveTo(sp.x - nw / 2 + 2, sp.y - nh / 2 + barH);
        ctx.lineTo(sp.x + nw / 2 - 2, sp.y - nh / 2 + barH);
        ctx.strokeStyle = borderColor;
        ctx.globalAlpha = 0.3;
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.globalAlpha = 1;

        // BFF routing badge (bottom-right of MFE node)
        if (node.bff && node.bff !== "direct") {
          const bffLabel = node.bff === "bff-web" ? "BFF Web" : "BFF Mobile";
          const bffColor = node.bff === "bff-web" ? "hsl(220,70%,55%)" : "hsl(280,60%,55%)";
          const bffFontSize = Math.max(6, 7 * zoom);
          ctx.font = `600 ${bffFontSize}px "Space Grotesk", system-ui, sans-serif`;
          const bffTextW = ctx.measureText(bffLabel).width;
          const bffPadX = 4 * zoom;
          const bffPadY = 2 * zoom;
          const bffPillW = bffTextW + bffPadX * 2;
          const bffPillH = bffFontSize + bffPadY * 2;
          const bffPillX = sp.x + nw / 2 - bffPillW - 2 * zoom;
          const bffPillY = sp.y + nh / 2 - bffPillH - 2 * zoom;

          ctx.beginPath();
          ctx.roundRect(bffPillX, bffPillY, bffPillW, bffPillH, bffPillH / 2);
          ctx.fillStyle = bffColor;
          ctx.globalAlpha = isDark ? 0.2 : 0.15;
          ctx.fill();
          ctx.globalAlpha = 1;

          ctx.beginPath();
          ctx.roundRect(bffPillX, bffPillY, bffPillW, bffPillH, bffPillH / 2);
          ctx.strokeStyle = bffColor;
          ctx.globalAlpha = isDark ? 0.6 : 0.5;
          ctx.lineWidth = 0.8;
          ctx.stroke();
          ctx.globalAlpha = 1;

          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = bffColor;
          ctx.globalAlpha = isDark ? 0.9 : 0.8;
          ctx.fillText(bffLabel, bffPillX + bffPillW / 2, bffPillY + bffPillH / 2);
          ctx.globalAlpha = 1;
        } else if (node.bff === "direct") {
          const directLabel = "→ API GW";
          const directColor = PAL.textMuted;
          const dFontSize = Math.max(6, 7 * zoom);
          ctx.font = `500 ${dFontSize}px "Space Grotesk", system-ui, sans-serif`;
          const dTextW = ctx.measureText(directLabel).width;
          const dPadX = 4 * zoom;
          const dPadY = 2 * zoom;
          const dPillW = dTextW + dPadX * 2;
          const dPillH = dFontSize + dPadY * 2;
          const dPillX = sp.x + nw / 2 - dPillW - 2 * zoom;
          const dPillY = sp.y + nh / 2 - dPillH - 2 * zoom;

          ctx.beginPath();
          ctx.roundRect(dPillX, dPillY, dPillW, dPillH, dPillH / 2);
          ctx.fillStyle = directColor;
          ctx.globalAlpha = isDark ? 0.12 : 0.08;
          ctx.fill();
          ctx.globalAlpha = 1;

          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = directColor;
          ctx.globalAlpha = isDark ? 0.6 : 0.5;
          ctx.font = `500 ${dFontSize}px "Space Grotesk", system-ui, sans-serif`;
          ctx.fillText(directLabel, dPillX + dPillW / 2, dPillY + dPillH / 2);
          ctx.globalAlpha = 1;
        }
      }

      // ── Kind badge (top-left corner) ──
      const badgeSize = Math.max(4, 5 * zoom);
      const badgeX = sp.x - nw / 2 + badgeSize + 2;
      const badgeY = sp.y - nh / 2 + badgeSize + 2;
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, badgeSize, 0, Math.PI * 2);
      ctx.fillStyle = kindStyle.accentColor;
      ctx.globalAlpha = 0.8;
      ctx.fill();
      ctx.globalAlpha = 1;

      // Kind initial in badge
      const badgeInitial = node.kind === "microfrontend" ? "M" : node.kind === "database" ? "D" : node.kind === "event-bus" ? "E" : node.kind === "infrastructure" ? "I" : node.kind === "external" ? "X" : "S";
      ctx.font = `700 ${Math.max(5, badgeSize * 1.1)}px "Space Grotesk", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.fillText(badgeInitial, badgeX, badgeY + 0.5);

      // ── Label ──
      const fontSize = Math.max(8, (mobile ? 8 : 10) * zoom);
      ctx.font = `${isHov ? 600 : 500} ${fontSize}px "Space Grotesk", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = isHov ? PAL.text : PAL.textDim;
      const maxTextW = nw - 12 * zoom;
      let displayLabel = node.label;
      if (ctx.measureText(displayLabel).width > maxTextW) {
        while (displayLabel.length > 1 && ctx.measureText(displayLabel + "…").width > maxTextW) {
          displayLabel = displayLabel.slice(0, -1);
        }
        displayLabel += "…";
      }
      ctx.fillText(displayLabel, sp.x, sp.y + (node.kind === "database" ? 3 * zoom : 0));

      // Owner label (below node — always visible in Ownership mode, on hover otherwise)
      const showOwner = node.owner && (activeLayer === "ownership" || isHov);
      if (showOwner) {
        const ownerFontSize = Math.max(7, (activeLayer === "ownership" ? 9 : 8) * zoom);
        ctx.font = `${activeLayer === "ownership" ? 600 : 400} ${ownerFontSize}px "Space Grotesk", system-ui, sans-serif`;
        const ownerText = node.owner!;
        const ownerW = ctx.measureText(ownerText).width;

        if (activeLayer === "ownership") {
          // Use team colors from TEAM_COLORS mapping
          const teamColor = getTeamColor(ownerText);
          const ownerColor = teamColor.text;
          const pillPadX = 6 * zoom;
          const pillPadY = 3 * zoom;
          const pillW = ownerW + pillPadX * 2;
          const pillH = ownerFontSize + pillPadY * 2;
          const pillX = sp.x - pillW / 2;
          const pillY = sp.y + nh / 2 + 3 * zoom;

          // Pill background
          ctx.beginPath();
          ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
          ctx.fillStyle = ownerColor;
          ctx.globalAlpha = isDark ? 0.25 : 0.18;
          ctx.fill();
          ctx.globalAlpha = 1;

          // Pill border
          ctx.beginPath();
          ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
          ctx.strokeStyle = ownerColor;
          ctx.globalAlpha = isDark ? 0.5 : 0.4;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.globalAlpha = 1;

          // Text
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = isDark ? ownerColor : ownerColor;
          ctx.globalAlpha = isDark ? 0.9 : 0.85;
          ctx.fillText(ownerText, sp.x, pillY + pillH / 2);
          ctx.globalAlpha = 1;
        } else {
          // Simple text on hover (original behavior)
          ctx.fillStyle = PAL.textMuted;
          ctx.globalAlpha = 0.7;
          ctx.fillText(ownerText, sp.x, sp.y + nh / 2 + ownerFontSize + 2);
          ctx.globalAlpha = 1;
        }
      }

      ctx.restore();
    }

    // ── Vignette edges ──
    const vignetteT = ctx.createLinearGradient(0, 0, 0, 40);
    vignetteT.addColorStop(0, PAL.vignetteColor);
    vignetteT.addColorStop(1, "transparent");
    ctx.fillStyle = vignetteT;
    ctx.fillRect(0, 0, w, 40);

    const vignetteB = ctx.createLinearGradient(0, h - 50, 0, h);
    vignetteB.addColorStop(0, "transparent");
    vignetteB.addColorStop(1, PAL.vignetteColor);
    ctx.fillStyle = vignetteB;
    ctx.fillRect(0, h - 50, w, 50);
  }, [visibleNodes, visibleConns, worldToScreen, activeTrail, activeLayer, trailConnIds, trailNodeIds, trailData, isMobile, PAL, CONN_STYLES, isDark, activeTeam, teamNodeIds, teamConnIds]);

  // ── Hit testing ──
  const hitTest = useCallback((sx: number, sy: number) => {
    const { w, h } = sizeRef.current;
    const vw = w, vh = h;
    const wp = screenToWorld(sx, sy);
    const mobile = w < MOBILE_BREAKPOINT;

    for (const node of visibleNodes) {
      const nx = node.x * vw, ny = node.y * vh;
      const sz = (mobile ? 28 : 38) * (node.size ?? 1);
      const nw = node.kind === "event-bus" ? sz * 1.2 : sz * 1.6;
      const nh = node.kind === "database" ? sz * 1.2 : sz;
      if (Math.abs(wp.x - nx) < nw / 2 + 8 && Math.abs(wp.y - ny) < nh / 2 + 8) {
        return { type: "node" as const, id: node.id, node };
      }
    }

    for (const conn of visibleConns) {
      const n1 = NODE_MAP.get(conn.from);
      const n2 = NODE_MAP.get(conn.to);
      if (!n1 || !n2) continue;
      const n1World = { ...n1, x: n1.x * vw, y: n1.y * vh } as unknown as ColonyNode;
      const n2World = { ...n2, x: n2.x * vw, y: n2.y * vh } as unknown as ColonyNode;
      const cpW = getControlPoint(n1World, n2World, 1, 1);
      const d = distToQuadBezier(wp.x, wp.y, n1.x * vw, n1.y * vh, cpW.cx, cpW.cy, n2.x * vw, n2.y * vh);
      if (d < 14) return { type: "connection" as const, id: conn.id, conn };
    }

    return null;
  }, [visibleNodes, visibleConns, screenToWorld]);

  // ── Event handlers ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    resize();
    window.addEventListener("resize", resize);

    let mouseDown = false;
    let dragStartX = 0, dragStartY = 0;
    let isDragging = false;

    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      if (mouseDown && !isDragging) {
        if (Math.abs(e.clientX - dragStartX) > 3 || Math.abs(e.clientY - dragStartY) > 3) {
          isDragging = true;
          dragRef.current = { dragging: true, lastX: e.clientX, lastY: e.clientY };
        }
      }

      if (isDragging) {
        const dx = e.clientX - dragRef.current.lastX;
        const dy = e.clientY - dragRef.current.lastY;
        camRef.current.x -= dx / camRef.current.zoom;
        camRef.current.y -= dy / camRef.current.zoom;
        dragRef.current.lastX = e.clientX;
        dragRef.current.lastY = e.clientY;
        canvas.style.cursor = "grabbing";
        return;
      }

      const hit = hitTest(mx, my);
      if (hit?.type === "node") {
        hoveredNodeRef.current = hit.id;
        hoveredConnRef.current = null;
        canvas.style.cursor = "pointer";
        const trails = getNodeTrails(hit.id);
        const inbound = CONNECTIONS.filter(c => c.to === hit.id);
        const outbound = CONNECTIONS.filter(c => c.from === hit.id);
        const kindStyle = getKindStyle(PAL, hit.node.kind);
        setTooltip({
          visible: true,
          x: mx,
          y: my - 16,
          text: hit.node.label,
          entityType: "node",
          kind: hit.node.kind,
          owner: hit.node.owner,
          description: hit.node.description,
          tech: hit.node.details?.techStack?.slice(0, 4),
          trails: trails.length > 0 ? trails.map(t => t.name) : undefined,
          connectionsIn: inbound.length,
          connectionsOut: outbound.length,
          accentColor: kindStyle.accentColor,
        });
      } else if (hit?.type === "connection") {
        hoveredConnRef.current = hit.id;
        hoveredNodeRef.current = null;
        canvas.style.cursor = "pointer";
        const fromNode = NODE_MAP.get(hit.conn.from);
        const toNode = NODE_MAP.get(hit.conn.to);
        const connStyle = CONN_STYLES[hit.conn.kind as keyof typeof CONN_STYLES];
        setTooltip({
          visible: true,
          x: mx,
          y: my - 16,
          text: hit.conn.label,
          entityType: "connection",
          connKind: hit.conn.kind,
          fromLabel: fromNode?.label,
          toLabel: toNode?.label,
          direction: hit.conn.direction,
          accentColor: connStyle?.color,
        });
      } else {
        hoveredNodeRef.current = null;
        hoveredConnRef.current = null;
        canvas.style.cursor = "grab";
        setTooltip(prev => prev.visible ? { ...prev, visible: false } : prev);
      }
    };

    const onClick = (e: MouseEvent) => {
      if (isDragging) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const hit = hitTest(mx, my);
      if (hit?.type === "node") {
        setSelectedNode(hit.node);
      } else {
        setSelectedNode(null);
      }
    };

    const onDown = (e: MouseEvent) => {
      mouseDown = true;
      isDragging = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
    };
    const onUp = () => {
      mouseDown = false;
      isDragging = false;
      dragRef.current.dragging = false;
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const cam = camRef.current;
        const zoomDelta = -e.deltaY * 0.01;
        const newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * (1 + zoomDelta)));
        const wx = (mx - sizeRef.current.w / 2) / cam.zoom + cam.x;
        const wy = (my - sizeRef.current.h / 2) / cam.zoom + cam.y;
        cam.zoom = newZoom;
        cam.x = wx - (mx - sizeRef.current.w / 2) / newZoom;
        cam.y = wy - (my - sizeRef.current.h / 2) / newZoom;
      }
    };

    const onLeave = () => {
      hoveredNodeRef.current = null;
      hoveredConnRef.current = null;
      dragRef.current.dragging = false;
      setTooltip(prev => prev.visible ? { ...prev, visible: false } : prev);
    };

    let lastTouchDist = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        dragRef.current = { dragging: true, lastX: e.touches[0].clientX, lastY: e.touches[0].clientY };
      } else if (e.touches.length === 2) {
        lastTouchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      if (e.touches.length === 1 && dragRef.current.dragging) {
        const dx = e.touches[0].clientX - dragRef.current.lastX;
        const dy = e.touches[0].clientY - dragRef.current.lastY;
        camRef.current.x -= dx / camRef.current.zoom;
        camRef.current.y -= dy / camRef.current.zoom;
        dragRef.current.lastX = e.touches[0].clientX;
        dragRef.current.lastY = e.touches[0].clientY;
      } else if (e.touches.length === 2) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (lastTouchDist > 0) {
          const scale = dist / lastTouchDist;
          camRef.current.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, camRef.current.zoom * scale));
        }
        lastTouchDist = dist;
      }
    };
    const onTouchEnd = () => { dragRef.current.dragging = false; lastTouchDist = 0; };

    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("mousedown", onDown);
    canvas.addEventListener("mouseup", onUp);
    canvas.addEventListener("click", onClick);
    canvas.addEventListener("mouseleave", onLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("touchstart", onTouchStart, { passive: true });
    canvas.addEventListener("touchmove", onTouchMove, { passive: false });
    canvas.addEventListener("touchend", onTouchEnd);

    for (let i = 0; i < 12; i++) spawnAnt();
    const spawnTimer = setInterval(() => spawnAnt(), 500);

    const loop = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      timeRef.current += 0.016;
      draw(ctx, timeRef.current);
      animRef.current = requestAnimationFrame(loop);
    };
    animRef.current = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(animRef.current);
      clearInterval(spawnTimer);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("mousedown", onDown);
      canvas.removeEventListener("mouseup", onUp);
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("mouseleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("touchstart", onTouchStart);
      canvas.removeEventListener("touchmove", onTouchMove);
      canvas.removeEventListener("touchend", onTouchEnd);
    };
  }, [resize, draw, hitTest, spawnAnt, getNodeTrails]);

  // ── Zoom controls ──
  const zoomIn = () => { camRef.current.zoom = Math.min(MAX_ZOOM, camRef.current.zoom * 1.3); };
  const zoomOut = () => { camRef.current.zoom = Math.max(MIN_ZOOM, camRef.current.zoom / 1.3); };
  const resetView = () => { const { w, h } = sizeRef.current; centerCamera(w, h); };

  const LAYER_OPTIONS: { key: LayerType; label: string }[] = [
    { key: "architecture", label: "Architecture" },
    { key: "api", label: "API" },
    { key: "events", label: "Events" },
    { key: "ownership", label: "Ownership" },
  ];

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden border border-border rounded-xl">
      <canvas ref={canvasRef} className="block w-full h-full" style={{ touchAction: "none" }} />

      {/* Tooltip */}
      {tooltip.visible && (
        <div
          className="absolute pointer-events-none z-30 rounded-xl border border-border/80 bg-card/95 backdrop-blur-md shadow-2xl transition-all duration-150 ease-out"
          style={{
            left: Math.min(Math.max(tooltip.x, 160), sizeRef.current.w - 160),
            top: tooltip.y,
            transform: "translate(-50%, -100%)",
            maxWidth: 320,
            minWidth: 200,
          }}
        >
          {/* Accent top bar */}
          {tooltip.accentColor && (
            <div className="h-[3px] rounded-t-xl" style={{ background: tooltip.accentColor }} />
          )}

          <div className="px-3.5 py-2.5">
            {/* Header row */}
            <div className="flex items-center gap-2 mb-1">
              {tooltip.accentColor && (
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: tooltip.accentColor }} />
              )}
              <span className="text-xs font-bold text-foreground leading-tight">{tooltip.text}</span>
            </div>

            {tooltip.entityType === "node" && (
              <>
                {/* Kind + Owner badges */}
                <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                  {tooltip.kind && (
                    <span className="text-[9px] px-1.5 py-[2px] rounded-md bg-secondary/80 text-muted-foreground font-medium capitalize">
                      {tooltip.kind.replace("-", " ")}
                    </span>
                  )}
                  {tooltip.owner && (() => {
                    const teamColor = getTeamColor(tooltip.owner);
                    return (
                      <span 
                        className="text-[9px] px-1.5 py-[2px] rounded-md font-medium"
                        style={{ 
                          background: teamColor.bg, 
                          color: teamColor.text,
                          border: `1px solid ${teamColor.border}`
                        }}
                      >
                        {tooltip.owner}
                      </span>
                    );
                  })()}
                </div>

                {/* Description */}
                {tooltip.description && (
                  <p className="text-[10px] text-muted-foreground leading-relaxed mb-2 line-clamp-2">
                    {tooltip.description}
                  </p>
                )}

                {/* Tech stack pills */}
                {tooltip.tech && tooltip.tech.length > 0 && (
                  <div className="flex flex-wrap gap-1 mb-2">
                    {tooltip.tech.map((t, i) => (
                      <span key={i} className="text-[8px] px-1.5 py-[1px] rounded-full bg-secondary/60 text-foreground/70 font-medium border border-border/30">
                        {t}
                      </span>
                    ))}
                  </div>
                )}

                {/* Stats row */}
                <div className="flex items-center gap-3 text-[9px] text-muted-foreground">
                  {(tooltip.connectionsIn !== undefined || tooltip.connectionsOut !== undefined) && (
                    <span className="flex items-center gap-1">
                      <span className="opacity-60">⇄</span>
                      {(tooltip.connectionsIn ?? 0) + (tooltip.connectionsOut ?? 0)} connections
                    </span>
                  )}
                  {tooltip.trails && tooltip.trails.length > 0 && (
                    <span className="flex items-center gap-1">
                      <span className="opacity-60">◈</span>
                      {tooltip.trails.length} trail{tooltip.trails.length > 1 ? "s" : ""}
                    </span>
                  )}
                </div>

                {/* Click hint */}
                <div className="mt-2 pt-1.5 border-t border-border/40 text-[8px] text-muted-foreground/60 text-center">
                  Click for full details
                </div>
              </>
            )}

            {tooltip.entityType === "connection" && (
              <>
                {/* Flow visualization */}
                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground mb-1.5">
                  <span className="font-medium text-foreground/80">{tooltip.fromLabel}</span>
                  <span className="text-accent">{tooltip.direction === "bi" ? "⇄" : "→"}</span>
                  <span className="font-medium text-foreground/80">{tooltip.toLabel}</span>
                </div>
                {/* Connection meta */}
                <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
                  {tooltip.connKind && (
                    <span className="px-1.5 py-[1px] rounded-md bg-secondary/60 font-medium uppercase tracking-wide">
                      {tooltip.connKind}
                    </span>
                  )}
                  <span>{tooltip.direction === "bi" ? "Bidirectional" : "Unidirectional"}</span>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Node detail panel */}
      {selectedNode && (
        <div className="absolute top-3 left-3 z-40 w-80 max-h-[90%] overflow-y-auto rounded-xl border border-border bg-card/95 backdrop-blur-md shadow-2xl animate-in slide-in-from-left-2 fade-in-0 duration-200 scrollbar-thin">
          {/* Header */}
          <div className="sticky top-0 bg-card/95 backdrop-blur-md px-4 py-3 border-b border-border flex items-center justify-between z-10">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: getKindStyle(PAL, selectedNode.kind).accentColor }} />
                <h3 className="text-sm font-bold text-foreground">{selectedNode.label}</h3>
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 ml-[18px]">
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-secondary text-muted-foreground font-medium">{selectedNode.kind}</span>
                {selectedNode.owner && (() => {
                  const teamColor = getTeamColor(selectedNode.owner);
                  return (
                    <span 
                      className="text-[10px] px-1.5 py-0.5 rounded-md font-medium"
                      style={{ 
                        background: teamColor.bg, 
                        color: teamColor.text,
                        border: `1px solid ${teamColor.border}`
                      }}
                    >
                      {selectedNode.owner}
                    </span>
                  );
                })()}
              </div>
            </div>
            <button
              onClick={() => setSelectedNode(null)}
              className="w-6 h-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Description */}
          {selectedNode.description && (
            <div className="px-4 py-3 border-b border-border/50">
              <p className="text-[11px] text-muted-foreground leading-relaxed">{selectedNode.description}</p>
            </div>
          )}

          {/* Responsibilities */}
          {selectedNode.details?.responsibilities && selectedNode.details.responsibilities.length > 0 && (
            <div className="px-4 py-3 border-b border-border/50">
              <div className="flex items-center gap-1.5 mb-2">
                <Zap className="w-3 h-3 text-accent" />
                <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Responsibilities</p>
              </div>
              <ul className="space-y-1">
                {selectedNode.details.responsibilities.map((r, i) => (
                  <li key={i} className="flex items-start gap-2 text-[11px] text-muted-foreground leading-relaxed">
                    <span className="w-1 h-1 rounded-full bg-accent/60 mt-[6px] shrink-0" />
                    {r}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Tech Stack */}
          {selectedNode.details?.techStack && selectedNode.details.techStack.length > 0 && (
            <div className="px-4 py-3 border-b border-border/50">
              <div className="flex items-center gap-1.5 mb-2">
                <Server className="w-3 h-3 text-blue-400" />
                <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Tech Stack</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {selectedNode.details.techStack.map((tech, i) => (
                  <span key={i} className="text-[10px] px-2 py-0.5 rounded-full bg-secondary/80 text-foreground/80 font-medium border border-border/30">
                    {tech}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Design Patterns */}
          {selectedNode.details?.patterns && selectedNode.details.patterns.length > 0 && (
            <div className="px-4 py-3 border-b border-border/50">
              <div className="flex items-center gap-1.5 mb-2">
                <Cpu className="w-3 h-3 text-purple-400" />
                <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Patterns</p>
              </div>
              <ul className="space-y-1">
                {selectedNode.details.patterns.map((p, i) => (
                  <li key={i} className="text-[11px] text-muted-foreground flex items-start gap-2">
                    <span className="text-purple-400/70 shrink-0">◆</span> {p}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Protocols */}
          {selectedNode.details?.protocols && selectedNode.details.protocols.length > 0 && (
            <div className="px-4 py-3 border-b border-border/50">
              <div className="flex items-center gap-1.5 mb-2">
                <Globe className="w-3 h-3 text-teal-400" />
                <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Protocols</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {selectedNode.details.protocols.map((proto, i) => (
                  <span key={i} className="text-[10px] px-2 py-0.5 rounded-full bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20 font-medium">
                    {proto}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Metrics */}
          {selectedNode.details?.metrics && selectedNode.details.metrics.length > 0 && (
            <div className="px-4 py-3 border-b border-border/50">
              <div className="flex items-center gap-1.5 mb-2">
                <Activity className="w-3 h-3 text-green-400" />
                <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Key Metrics</p>
              </div>
              <div className="grid grid-cols-1 gap-1">
                {selectedNode.details.metrics.map((m, i) => (
                  <div key={i} className="text-[11px] text-muted-foreground flex items-center gap-2">
                    <span className="text-green-400/70">▸</span> {m}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Scaling, Security, Resilience */}
          {(selectedNode.details?.scaling || selectedNode.details?.security || selectedNode.details?.resilience) && (
            <div className="px-4 py-3 border-b border-border/50 space-y-2">
              {selectedNode.details?.scaling && (
                <div>
                  <div className="flex items-center gap-1.5 mb-1">
                    <Database className="w-3 h-3 text-blue-400" />
                    <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Scaling</p>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed ml-[18px]">{selectedNode.details.scaling}</p>
                </div>
              )}
              {selectedNode.details?.security && (
                <div>
                  <div className="flex items-center gap-1.5 mb-1">
                    <Shield className="w-3 h-3 text-amber-400" />
                    <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Security</p>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed ml-[18px]">{selectedNode.details.security}</p>
                </div>
              )}
              {selectedNode.details?.resilience && (
                <div>
                  <div className="flex items-center gap-1.5 mb-1">
                    <RefreshCw className="w-3 h-3 text-red-400" />
                    <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Resilience</p>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed ml-[18px]">{selectedNode.details.resilience}</p>
                </div>
              )}
            </div>
          )}

          {/* Connections */}
          {(() => {
            const inbound = CONNECTIONS.filter(c => c.to === selectedNode.id);
            const outbound = CONNECTIONS.filter(c => c.from === selectedNode.id);
            return (inbound.length > 0 || outbound.length > 0) ? (
              <div className="px-4 py-3 border-b border-border/50">
                <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider mb-2">Connections</p>
                {outbound.length > 0 && (
                  <div className="mb-2">
                    <p className="text-[10px] text-muted-foreground mb-1">Outbound ({outbound.length})</p>
                    {outbound.map(c => {
                      const target = NODE_MAP.get(c.to);
                      return (
                        <div key={c.id} className="flex items-center gap-1.5 py-0.5 cursor-pointer hover:bg-secondary/30 rounded px-1 -mx-1 transition-colors" onClick={() => { const n = NODE_MAP.get(c.to); if (n) setSelectedNode(n); }}>
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{
                            background: c.kind === "api" ? PAL.accent : c.kind === "event" ? PAL.teal : PAL.blue
                          }} />
                          <span className="text-[10px] text-foreground/80 truncate">{c.label}</span>
                          <span className="text-[9px] text-muted-foreground ml-auto shrink-0">→ {target?.label}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {inbound.length > 0 && (
                  <div>
                    <p className="text-[10px] text-muted-foreground mb-1">Inbound ({inbound.length})</p>
                    {inbound.map(c => {
                      const source = NODE_MAP.get(c.from);
                      return (
                        <div key={c.id} className="flex items-center gap-1.5 py-0.5 cursor-pointer hover:bg-secondary/30 rounded px-1 -mx-1 transition-colors" onClick={() => { const n = NODE_MAP.get(c.from); if (n) setSelectedNode(n); }}>
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{
                            background: c.kind === "api" ? PAL.accent : c.kind === "event" ? PAL.teal : PAL.blue
                          }} />
                          <span className="text-[10px] text-foreground/80 truncate">{c.label}</span>
                          <span className="text-[9px] text-muted-foreground ml-auto shrink-0">← {source?.label}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null;
          })()}

          {/* Feature Trails */}
          {(() => {
            const trails = getNodeTrails(selectedNode.id);
            return trails.length > 0 ? (
              <div className="px-4 py-3">
                <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider mb-2">Feature Trails</p>
                {trails.map(trail => (
                  <button
                    key={trail.id}
                    onClick={() => { setActiveTrail(trail.id === activeTrail ? null : trail.id); }}
                    className={`w-full text-left flex items-center gap-2 py-1.5 px-2 rounded-md text-[11px] transition-colors mb-1 ${
                      activeTrail === trail.id
                        ? "bg-accent/10 text-accent font-semibold"
                        : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: trail.color }} />
                    <span>{trail.name}</span>
                    <span className="text-[9px] ml-auto opacity-60">{trail.path.length} nodes</span>
                  </button>
                ))}
              </div>
            ) : null;
          })()}
        </div>
      )}

      {/* Map controls */}
      <div className="absolute top-3 right-3 flex flex-col gap-1.5 z-20">
        <button onClick={zoomIn} className="w-8 h-8 rounded-md bg-card/80 backdrop-blur-sm border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-card transition-colors" aria-label="Zoom in">
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button onClick={zoomOut} className="w-8 h-8 rounded-md bg-card/80 backdrop-blur-sm border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-card transition-colors" aria-label="Zoom out">
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button onClick={resetView} className="w-8 h-8 rounded-md bg-card/80 backdrop-blur-sm border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-card transition-colors" aria-label="Reset view">
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Layer toggle */}
      <div className="absolute top-3 left-3 z-20 flex gap-1.5">
        {!selectedNode && (
          <>
            <div className="relative">
              <button
                onClick={() => { setShowLayerMenu(!showLayerMenu); setShowTrailMenu(false); setShowTeamMenu(false); }}
                className="h-8 px-3 rounded-md bg-card/80 backdrop-blur-sm border border-border flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-card transition-colors"
              >
                <Layers className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{LAYER_OPTIONS.find(l => l.key === activeLayer)?.label}</span>
              </button>
              {showLayerMenu && (
                <div className="absolute top-full left-0 mt-1 py-1 rounded-lg bg-card/95 backdrop-blur-sm border border-border shadow-xl min-w-[140px]">
                  {LAYER_OPTIONS.map(opt => (
                    <button
                      key={opt.key}
                      onClick={() => { setActiveLayer(opt.key); setShowLayerMenu(false); if (opt.key !== "ownership") { setActiveTeam(null); setShowTeamMenu(false); } }}
                      className={`w-full text-left px-3 py-1.5 text-[11px] transition-colors ${
                        activeLayer === opt.key ? "text-accent font-semibold bg-accent/5" : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                onClick={() => { setShowTrailMenu(!showTrailMenu); setShowLayerMenu(false); setShowTeamMenu(false); }}
                className={`h-8 px-3 rounded-md backdrop-blur-sm border flex items-center gap-1.5 text-[11px] font-medium transition-colors ${
                  !activeTrail ? "bg-card/80 border-border text-muted-foreground hover:text-foreground hover:bg-card" : ""
                }`}
                style={trailData?.color ? {
                  borderColor: trailData.color.replace(/\)$/, ", 0.35)").replace(/^hsl\(/, "hsla("),
                  backgroundColor: trailData.color.replace(/\)$/, ", 0.12)").replace(/^hsl\(/, "hsla("),
                } : undefined}
              >
                <Route className="w-3.5 h-3.5 shrink-0" style={trailData?.color ? { color: trailData.color } : undefined} />
                <span className="hidden sm:inline" style={trailData?.color ? { color: trailData.color } : undefined}>Trails</span>
              </button>
              {showTrailMenu && (
                <div className="absolute top-full left-0 mt-1 py-1 rounded-lg bg-card/95 backdrop-blur-sm border border-border shadow-xl min-w-[160px]">
                  <button
                    onClick={() => { setActiveTrail(null); setShowTrailMenu(false); }}
                    className={`w-full text-left px-3 py-1.5 text-[11px] transition-colors ${
                      !activeTrail ? "text-foreground font-semibold" : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                    }`}
                  >
                    All connections
                  </button>
                  {FEATURE_TRAILS.map(trail => (
                    <button
                      key={trail.id}
                      onClick={() => { setActiveTrail(trail.id); setShowTrailMenu(false); }}
                      className={`w-full text-left px-3 py-1.5 text-[11px] flex items-center gap-2 transition-colors ${
                        activeTrail === trail.id ? "font-semibold" : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: trail.color }} />
                      {trail.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {activeLayer === "ownership" && (
              <div className="relative">
                <button
                  onClick={() => { setShowTeamMenu(!showTeamMenu); setShowLayerMenu(false); setShowTrailMenu(false); }}
                  className={`h-8 px-3 rounded-md backdrop-blur-sm border flex items-center gap-1.5 text-[11px] font-medium transition-colors ${
                    !activeTeam ? "bg-card/80 border-border text-muted-foreground hover:text-foreground hover:bg-card" : ""
                  }`}
                  style={activeTeam ? {
                    borderColor: getTeamColor(activeTeam).border,
                    backgroundColor: getTeamColor(activeTeam).bg,
                  } : undefined}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" style={activeTeam ? { color: getTeamColor(activeTeam).text } : undefined} />
                  <span className="hidden sm:inline" style={activeTeam ? { color: getTeamColor(activeTeam).text } : undefined}>
                    {activeTeam ?? "Teams"}
                  </span>
                </button>
                {showTeamMenu && (
                  <div className="absolute top-full left-0 mt-1 py-1 rounded-lg bg-card/95 backdrop-blur-sm border border-border shadow-xl min-w-[180px] max-h-[300px] overflow-y-auto">
                    <button
                      onClick={() => { setActiveTeam(null); setShowTeamMenu(false); }}
                      className={`w-full text-left px-3 py-1.5 text-[11px] transition-colors ${
                        !activeTeam ? "text-foreground font-semibold" : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                      }`}
                    >
                      All teams
                    </button>
                    {uniqueTeams.map(team => {
                      const teamColor = getTeamColor(team);
                      return (
                        <button
                          key={team}
                          onClick={() => { setActiveTeam(team); setShowTeamMenu(false); }}
                          className={`w-full text-left px-3 py-1.5 text-[11px] flex items-center gap-2 transition-colors ${
                            activeTeam === team ? "font-semibold" : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: teamColor.text }} />
                          <span style={activeTeam === team ? { color: teamColor.text } : undefined}>{team}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Enhanced legend — clickable */}
      <div className="absolute bottom-3 right-3 z-20 hidden sm:block">
        {!showLegend ? (
          <button
            onClick={() => setShowLegend(true)}
            className="h-8 px-3 rounded-lg bg-card/80 backdrop-blur-sm border border-border/50 flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground hover:text-foreground hover:bg-card transition-colors"
          >
            <MapIcon className="w-3.5 h-3.5" />
            Legend
          </button>
        ) : (
          <div className="flex flex-col gap-1.5 px-3 py-2.5 rounded-lg bg-card/70 backdrop-blur-sm border border-border/50 animate-in slide-in-from-bottom-2 fade-in-0 duration-150">
            <div className="flex items-center justify-between mb-0.5">
              <p className="text-[8px] font-semibold text-muted-foreground uppercase tracking-wider">Nodes</p>
              <button onClick={() => setShowLegend(false)} className="w-4 h-4 rounded flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors">
                <X className="w-3 h-3" />
              </button>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-muted-foreground flex-wrap">
              <button onClick={() => setSelectedKind(selectedKind === "microfrontend" ? null : "microfrontend")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "microfrontend" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <svg viewBox="0 0 16 12" className="w-4 h-3"><rect x="1" y="1" width="14" height="10" rx="2" fill="none" stroke={PAL.teal} strokeWidth="1.2" /><line x1="1" y1="4" x2="15" y2="4" stroke={PAL.teal} strokeWidth="0.8" opacity="0.5" /><circle cx="3.5" cy="2.5" r="0.8" fill="hsl(0,70%,55%)" /><circle cx="5.5" cy="2.5" r="0.8" fill="hsl(45,80%,55%)" /><circle cx="7.5" cy="2.5" r="0.8" fill="hsl(130,55%,45%)" /></svg> MFE
              </button>
              <button onClick={() => setSelectedKind(selectedKind === "service" ? null : "service")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "service" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <svg viewBox="0 0 14 12" className="w-3.5 h-3"><polygon points="7,0.5 13.5,3.5 13.5,8.5 7,11.5 0.5,8.5 0.5,3.5" fill="none" stroke={PAL.rose} strokeWidth="1.2" /></svg> Service
              </button>
              <button onClick={() => setSelectedKind(selectedKind === "database" ? null : "database")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "database" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <svg viewBox="0 0 12 16" className="w-3 h-4"><ellipse cx="6" cy="5" rx="5" ry="3.5" fill="none" stroke={PAL.blue} strokeWidth="1.2" /><path d="M1 5v6c0 2 2.2 3.5 5 3.5s5-1.5 5-3.5V5" fill="none" stroke={PAL.blue} strokeWidth="1.2" /></svg> DB
              </button>
              <button onClick={() => setSelectedKind(selectedKind === "event-bus" ? null : "event-bus")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "event-bus" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <svg viewBox="0 0 16 10" className="w-4 h-2.5"><polygon points="2,1 12,1 15,5 12,9 2,9 5,5" fill="none" stroke={PAL.accent} strokeWidth="1.2" /></svg> Event Bus
              </button>
              <button onClick={() => setSelectedKind(selectedKind === "infrastructure" ? null : "infrastructure")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "infrastructure" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <svg viewBox="0 0 14 14" className="w-3.5 h-3.5"><polygon points="7,0.5 13,2 13.5,7.5 10,13 4,13 0.5,7.5 1,2" fill="none" stroke={PAL.purple} strokeWidth="1.2" /></svg> Infra
              </button>
              <button onClick={() => setSelectedKind(selectedKind === "external" ? null : "external")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "external" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <svg viewBox="0 0 16 12" className="w-4 h-3"><ellipse cx="8" cy="8" rx="6.5" ry="3.5" fill="none" stroke={PAL.amber} strokeWidth="1" /><circle cx="8" cy="4" r="3.5" fill="none" stroke={PAL.amber} strokeWidth="1" /><circle cx="4" cy="6.5" r="2.5" fill="none" stroke={PAL.amber} strokeWidth="0.8" /><circle cx="12" cy="6.5" r="2.5" fill="none" stroke={PAL.amber} strokeWidth="0.8" /></svg> External
              </button>
            </div>
            <p className="text-[8px] font-semibold text-muted-foreground uppercase tracking-wider mt-1 mb-0.5">Connections</p>
            <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
              <button onClick={() => setSelectedKind(selectedKind === "conn-api" ? null : "conn-api")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "conn-api" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <span className="w-4 h-0 border-t" style={{ borderColor: CONN_STYLES.api.color }} /> API
              </button>
              <button onClick={() => setSelectedKind(selectedKind === "conn-event" ? null : "conn-event")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "conn-event" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <span className="w-4 h-0 border-t border-dashed" style={{ borderColor: CONN_STYLES.event.color }} /> Event
              </button>
              <button onClick={() => setSelectedKind(selectedKind === "conn-data" ? null : "conn-data")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "conn-data" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <span className="w-4 h-0 border-t border-dotted" style={{ borderColor: CONN_STYLES.data.color }} /> Data
              </button>
            </div>
            <p className="text-[8px] font-semibold text-muted-foreground uppercase tracking-wider mt-1 mb-0.5">Direction</p>
            <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
              <button onClick={() => setSelectedKind(selectedKind === "dir-uni" ? null : "dir-uni")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "dir-uni" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <svg viewBox="0 0 20 8" className="w-5 h-2"><line x1="2" y1="4" x2="18" y2="4" stroke="currentColor" strokeWidth="1.2" /><polygon points="18,4 14,2 14,6" fill="currentColor" /></svg> Uni
              </button>
              <button onClick={() => setSelectedKind(selectedKind === "dir-bi" ? null : "dir-bi")} className={`flex items-center gap-1.5 cursor-pointer transition-colors rounded px-1 py-0.5 -mx-1 ${selectedKind === "dir-bi" ? "bg-secondary text-foreground" : "hover:text-foreground"}`}>
                <svg viewBox="0 0 20 8" className="w-5 h-2"><line x1="5" y1="4" x2="15" y2="4" stroke="currentColor" strokeWidth="1.2" /><polygon points="18,4 14,2 14,6" fill="currentColor" /><polygon points="2,4 6,2 6,6" fill="currentColor" /></svg> Bi
              </button>
            </div>
          </div>
        )}
      </div>



      {/* Entity kind explanation panel */}
      {selectedKind && (() => {
        const ENTITY_EXPLANATIONS: Record<string, { title: string; shape: string; standard: string; color: string; definition: string; responsibilities: string[]; patterns: string[]; examples: string[]; whyThisShape: string }> = {
          microfrontend: {
            title: "Micro-Frontend (MFE)",
            shape: "Rounded Rectangle with Browser Bar",
            standard: "C4 Model / UML Component Diagram",
            color: PAL.teal,
            definition: "An independently deployable frontend module that owns a specific business domain's UI. Each MFE is developed, tested, and deployed by an autonomous team, composed at runtime via Module Federation or iframe isolation.",
            responsibilities: [
              "Own a vertical slice of the UI (e.g., Checkout, Catalog, Account)",
              "Independent deployment without affecting other MFEs",
              "Share common dependencies via the App Shell",
              "Communicate with other MFEs via custom events or shared state",
            ],
            patterns: ["Module Federation (Webpack 5)", "Single-SPA", "Web Components", "iFrame isolation", "App Shell pattern"],
            examples: ["Checkout MFE", "Catalog MFE", "Account MFE", "Admin Panel"],
            whyThisShape: "The rounded rectangle with a browser tab bar (three colored dots) visually represents a browser window — the natural home of a frontend component. This is the C4 Model convention for UI components.",
          },
          service: {
            title: "Service (Microservice)",
            shape: "Hexagon",
            standard: "Hexagonal Architecture (Ports & Adapters)",
            color: PAL.rose,
            definition: "A self-contained backend service that encapsulates a specific business capability. Each service owns its data, exposes APIs, and communicates with other services via synchronous (REST/gRPC) or asynchronous (events) protocols.",
            responsibilities: [
              "Encapsulate a single business domain (e.g., Orders, Payments, Auth)",
              "Own its database — no shared DB across services",
              "Expose well-defined API contracts (REST, gRPC, GraphQL)",
              "Publish domain events for eventual consistency",
            ],
            patterns: ["Hexagonal Architecture (Ports & Adapters)", "Domain-Driven Design (DDD)", "CQRS", "Saga pattern", "Circuit Breaker", "Outbox pattern"],
            examples: ["Auth Service", "Order Service", "Payment Service", "Notification Service"],
            whyThisShape: "The hexagon comes from Alistair Cockburn's Hexagonal Architecture (2005). Each side of the hexagon represents a port — an entry/exit point for the service. This is the de facto standard for visualizing microservices.",
          },
          database: {
            title: "Database / Data Store",
            shape: "Cylinder",
            standard: "UML / ER Diagram (since 1970s)",
            color: PAL.blue,
            definition: "A persistent data store responsible for durable storage of domain data. Each service owns its database (Database-per-Service pattern). Different data stores are chosen based on access patterns: RDBMS for ACID transactions, NoSQL for flexible schemas, caches for low-latency reads.",
            responsibilities: [
              "Persistent data storage with ACID guarantees (RDBMS) or BASE (NoSQL)",
              "Query optimization via indexes, materialized views",
              "Data replication for high availability",
              "Backup, point-in-time recovery, and disaster recovery",
            ],
            patterns: ["Database-per-Service", "CQRS Read Models", "Event Store", "Cache-Aside", "Sharding", "Read Replicas"],
            examples: ["PostgreSQL (Orders DB)", "MongoDB (Reviews)", "Redis (Cache)", "Elasticsearch (Search Index)", "S3 (Object Storage)"],
            whyThisShape: "The cylinder has been the universal symbol for databases since Peter Chen's ER diagrams in the 1970s. It represents a physical disk/storage device — instantly recognizable across all system design notations.",
          },
          "event-bus": {
            title: "Event Bus / Message Broker",
            shape: "Arrow-Tube (Pipeline)",
            standard: "AWS Architecture / AsyncAPI",
            color: PAL.accent,
            definition: "An asynchronous messaging infrastructure that decouples producers from consumers. Events flow through topics/queues, enabling eventual consistency, event sourcing, and reactive architectures. The arrow-tube shape represents the directional flow of messages.",
            responsibilities: [
              "Decouple services via publish/subscribe messaging",
              "Guarantee message ordering within partitions",
              "Enable event sourcing and CQRS patterns",
              "Handle backpressure and dead-letter routing",
            ],
            patterns: ["Pub/Sub", "Event Sourcing", "CQRS", "Competing Consumers", "Dead Letter Queue", "Saga (choreography)", "Outbox pattern"],
            examples: ["Apache Kafka (50K events/sec)", "AWS SQS (async jobs)", "Dead Letter Queue", "Schema Registry"],
            whyThisShape: "The arrow-tube/pipeline shape (from AWS architecture diagrams) visually communicates directional message flow — data enters one side, gets processed, and exits the other. The pointed ends indicate unidirectional streaming.",
          },
          infrastructure: {
            title: "Infrastructure / Platform",
            shape: "Octagon",
            standard: "ArchiMate 3.x (Technology Layer)",
            color: PAL.purple,
            definition: "Cross-cutting platform components that provide foundational capabilities to all services. Infrastructure nodes handle concerns like networking, security, observability, and service discovery — they are not business-domain specific but enable the entire system to function.",
            responsibilities: [
              "Service discovery and health checking",
              "Mutual TLS and zero-trust networking",
              "Secret management and rotation",
              "Observability (metrics, tracing, logging)",
            ],
            patterns: ["Service Mesh (Sidecar)", "Infrastructure as Code", "GitOps", "Zero-Trust Security", "Observability stack (RED/USE methods)"],
            examples: ["Service Mesh (Istio)", "WAF", "Load Balancer", "Secret Manager", "Monitoring (Prometheus)"],
            whyThisShape: "The octagon comes from ArchiMate's Technology Layer notation. Its gear-like appearance suggests infrastructure machinery — the underlying platform that powers everything. Stop-sign shape also implies 'gatekeeper' (security, access control).",
          },
          external: {
            title: "External System",
            shape: "Cloud",
            standard: "C4 Model / UML Deployment Diagram",
            color: PAL.amber,
            definition: "A third-party system or actor outside the system boundary. External systems include end users, partner APIs, SaaS integrations (Stripe, Twilio), and CDN providers. They are outside your control and require defensive programming (timeouts, retries, circuit breakers).",
            responsibilities: [
              "Provide or consume APIs across trust boundaries",
              "Enforce SLA agreements and rate limits",
              "Handle authentication (API keys, OAuth, mTLS)",
              "Monitor third-party availability and latency",
            ],
            patterns: ["Anti-Corruption Layer", "Circuit Breaker", "Adapter pattern", "Webhook with retry", "Idempotency keys"],
            examples: ["Stripe (payments)", "Twilio (SMS)", "SendGrid (email)", "CDN Edge", "Partner APIs"],
            whyThisShape: "The cloud shape is the C4 Model and UML standard for external systems — something outside your system boundary that you interact with but don't control. Cloud = 'out there, beyond your infrastructure.'",
          },
          "conn-api": {
            title: "API Connection (Synchronous)",
            shape: "Solid Line",
            standard: "C4 Model / UML Sequence Diagram",
            color: CONN_STYLES.api.color,
            definition: "A synchronous request/response communication channel between services. The caller sends a request and blocks (or awaits) until the callee returns a response. This is the most common integration pattern, using REST, gRPC, or GraphQL protocols. It creates temporal coupling — both services must be available simultaneously.",
            responsibilities: [
              "Request routing and load balancing",
              "Contract enforcement (OpenAPI, Protobuf schemas)",
              "Authentication & authorization per request",
              "Timeout management and retry policies",
              "API versioning and backward compatibility",
            ],
            patterns: ["Request/Response", "API Gateway", "Backend for Frontend (BFF)", "Service Mesh (mTLS)", "Circuit Breaker", "Bulkhead Isolation", "Retry with exponential backoff"],
            examples: ["REST API calls", "gRPC service-to-service", "GraphQL queries", "BFF aggregation"],
            whyThisShape: "The solid line represents a direct, reliable connection — like a phone call where both parties are present. Solid = synchronous, guaranteed delivery attempt. This is the UML standard for synchronous messages.",
          },
          "conn-event": {
            title: "Event Connection (Asynchronous)",
            shape: "Dashed Line",
            standard: "AsyncAPI / EDA (Event-Driven Architecture)",
            color: CONN_STYLES.event.color,
            definition: "An asynchronous, fire-and-forget communication channel where the producer publishes an event to a message broker (Kafka, SQS) without waiting for consumers. This decouples services temporally and spatially — the producer doesn't need to know who consumes the event or when.",
            responsibilities: [
              "Event publishing with guaranteed delivery",
              "Consumer group management and offset tracking",
              "Schema evolution and backward compatibility",
              "Dead-letter routing for failed processing",
              "Ordering guarantees within partitions",
            ],
            patterns: ["Pub/Sub", "Event Sourcing", "CQRS", "Saga (Choreography)", "Outbox Pattern", "Competing Consumers", "Event Replay", "Dead Letter Queue"],
            examples: ["OrderPlaced → Notification", "PaymentProcessed → Fulfillment", "UserUpdated → Analytics", "StockUpdated → Price recalculation"],
            whyThisShape: "The dashed line represents asynchronous, non-blocking communication — like sending a letter vs making a phone call. Dashes = gaps in time between send and receive. This is the UML convention for asynchronous messages.",
          },
          "conn-data": {
            title: "Data Connection (Persistence)",
            shape: "Dotted Line",
            standard: "UML / ER Diagram / C4 Model",
            color: CONN_STYLES.data.color,
            definition: "A data access connection between a service and its data store. Each service owns its database (Database-per-Service pattern). Data connections represent reads, writes, and cache operations. They are the most latency-sensitive connections in the system.",
            responsibilities: [
              "CRUD operations with ACID or BASE guarantees",
              "Connection pooling and query optimization",
              "Read replica routing for scalability",
              "Cache invalidation strategies",
              "Migration management and schema evolution",
            ],
            patterns: ["Database-per-Service", "Cache-Aside", "Write-Through Cache", "CQRS Read Models", "Sharding", "Read Replicas", "Connection Pooling (pgBouncer)", "Change Data Capture (CDC)"],
            examples: ["Order Service → Orders DB", "Auth → Session Store (Redis)", "Catalog → Search Index (Elasticsearch)", "Analytics → Data Warehouse (BigQuery)"],
            whyThisShape: "The dotted line represents data flow to/from persistence — a lower-level, infrastructure concern distinct from business logic communication. Dots = granular data operations (individual reads/writes). This differentiates data access from API and event flows.",
          },
          "dir-uni": {
            title: "Unidirectional (One-Way)",
            shape: "Single Arrow →",
            standard: "UML / C4 Model / Flow Diagrams",
            color: PAL.text,
            definition: "A one-way communication where data flows from source to destination without a direct response on the same channel. Common in fire-and-forget commands, event publishing, write-only data flows, and webhook delivery. The sender doesn't expect or wait for a response.",
            responsibilities: [
              "Fire-and-forget message delivery",
              "Event publishing to message brokers",
              "Write-only data persistence (append-only logs)",
              "Webhook/notification delivery",
              "ETL data loading (source → warehouse)",
            ],
            patterns: ["Command pattern (fire-and-forget)", "Event notification", "Webhook delivery", "Stream processing", "Write-ahead log", "Append-only storage"],
            examples: ["OrderPlaced → Kafka (event publish)", "Shipping → Orders DB (tracking update)", "ETL → Data Warehouse (load)", "Notification → Email/SMS (send)"],
            whyThisShape: "The single arrow (→) is the universal symbol for one-way flow in every diagramming standard (UML, BPMN, flowcharts). It indicates that the initiator does not receive a response on this connection — data only moves in one direction.",
          },
          "dir-bi": {
            title: "Bidirectional (Request/Response)",
            shape: "Double Arrow ↔",
            standard: "UML / C4 Model / Sequence Diagrams",
            color: PAL.text,
            definition: "A two-way communication where both parties send and receive data. The most common pattern is request/response: the client sends a request and receives a response. Also used for WebSocket connections, gRPC bidirectional streaming, and read/write database access.",
            responsibilities: [
              "Request/response lifecycle management",
              "Bidirectional data synchronization",
              "Read and write operations on data stores",
              "Real-time communication (WebSocket, SSE)",
              "gRPC bidirectional streaming",
            ],
            patterns: ["Request/Response", "Bidirectional streaming (gRPC)", "WebSocket (full-duplex)", "Read/Write splitting", "Optimistic locking", "Two-phase commit"],
            examples: ["API Gateway ↔ Auth Service (auth check)", "Cart Service ↔ Pricing Engine (price lookup)", "Service ↔ Database (read/write)", "Shell ↔ BFF (queries)"],
            whyThisShape: "The double arrow (↔) with arrowheads on both ends indicates data flows in both directions. In UML sequence diagrams, this represents a synchronous call with a return message. It's the visual shorthand for 'I send, you respond.'",
          },
        };
        const info = ENTITY_EXPLANATIONS[selectedKind];
        if (!info) return null;
        return (
          <div className="absolute bottom-3 left-3 z-40 w-[340px] max-h-[80%] overflow-y-auto rounded-xl border border-border bg-card/95 backdrop-blur-md shadow-2xl animate-in slide-in-from-bottom-2 fade-in-0 duration-200">
            {/* Header */}
            <div className="sticky top-0 bg-card/95 backdrop-blur-md px-4 py-3 border-b border-border flex items-center justify-between z-10">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full" style={{ background: info.color }} />
                  <h3 className="text-sm font-bold text-foreground">{info.title}</h3>
                </div>
                <p className="text-[10px] text-muted-foreground mt-0.5 ml-5">
                  Shape: {info.shape} · {info.standard}
                </p>
              </div>
              <button onClick={() => setSelectedKind(null)} className="w-6 h-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Definition */}
            <div className="px-4 py-3 border-b border-border/50">
              <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider mb-1.5">Definition</p>
              <p className="text-[11px] text-muted-foreground leading-relaxed">{info.definition}</p>
            </div>

            {/* Responsibilities */}
            <div className="px-4 py-3 border-b border-border/50">
              <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider mb-1.5">Core Responsibilities</p>
              <ul className="space-y-1">
                {info.responsibilities.map((r, i) => (
                  <li key={i} className="flex items-start gap-2 text-[11px] text-muted-foreground leading-relaxed">
                    <span className="w-1 h-1 rounded-full mt-[6px] shrink-0" style={{ background: info.color }} />
                    {r}
                  </li>
                ))}
              </ul>
            </div>

            {/* Design Patterns */}
            <div className="px-4 py-3 border-b border-border/50">
              <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider mb-1.5">Related Patterns</p>
              <div className="flex flex-wrap gap-1">
                {info.patterns.map((p, i) => (
                  <span key={i} className="text-[10px] px-2 py-0.5 rounded-full bg-secondary/80 text-foreground/80 font-medium border border-border/30">{p}</span>
                ))}
              </div>
            </div>

            {/* Examples on this map */}
            <div className="px-4 py-3 border-b border-border/50">
              <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider mb-1.5">Examples on This Map</p>
              <div className="flex flex-wrap gap-1">
                {info.examples.map((ex, i) => (
                  <span key={i} className="text-[10px] px-2 py-0.5 rounded-full border font-medium" style={{ borderColor: info.color + "40", color: info.color }}>{ex}</span>
                ))}
              </div>
            </div>

            {/* Why this shape */}
            <div className="px-4 py-3">
              <p className="text-[10px] font-semibold text-foreground uppercase tracking-wider mb-1.5">Why This Shape?</p>
              <p className="text-[11px] text-muted-foreground leading-relaxed italic">{info.whyThisShape}</p>
            </div>
          </div>
        );
      })()}

      {/* Ambient glow */}
      <div className="absolute -inset-4 -z-10 bg-accent/6 blur-3xl rounded-full pointer-events-none" />
      <div className="absolute -inset-8 -z-20 bg-accent/3 blur-[80px] rounded-full pointer-events-none" />
    </div>
  );
};

export default AntColonyHero;
