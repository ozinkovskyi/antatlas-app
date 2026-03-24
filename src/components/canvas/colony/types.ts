// ─── Node & Connection Types ─────────────────────────────────────────────────

export type NodeKind = "service" | "microfrontend" | "database" | "event-bus" | "infrastructure" | "external";
export type ConnectionKind = "api" | "event" | "data";
export type LayerType = "architecture" | "api" | "events" | "ownership";

export interface NodeDetails {
  /** Key responsibilities */
  responsibilities?: string[];
  /** Tech stack used */
  techStack?: string[];
  /** Design patterns applied */
  patterns?: string[];
  /** Key metrics / SLAs */
  metrics?: string[];
  /** Communication protocols */
  protocols?: string[];
  /** Scaling strategy */
  scaling?: string;
  /** Security considerations */
  security?: string;
  /** Failure / resilience strategy */
  resilience?: string;
}

export interface ColonyNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** Normalised position 0..1 */
  x: number;
  y: number;
  /** Which layers this node appears on */
  layers: LayerType[];
  /** Team / owner label */
  owner?: string;
  /** Short description for tooltip */
  description?: string;
  /** Size multiplier (1 = default) */
  size?: number;
  /** Rich detail info shown on click */
  details?: NodeDetails;
  /** Which BFF this MFE routes through (if any) */
  bff?: "bff-web" | "bff-mobile" | "direct";
}

export type ConnectionDirection = "uni" | "bi";

export interface ColonyConnection {
  id: string;
  from: string;
  to: string;
  kind: ConnectionKind;
  label: string;
  layers: LayerType[];
  /** "uni" = one-way (from→to), "bi" = bidirectional. Defaults to "uni" */
  direction?: ConnectionDirection;
}

export interface FeatureTrail {
  id: string;
  name: string;
  /** Ordered list of node ids */
  path: string[];
  color: string;
}

// ─── Runtime state ───────────────────────────────────────────────────────────

export interface Ant {
  connectionIdx: number;
  progress: number;
  speed: number;
  size: number;
  reverse: boolean;
}

export interface PheromoneSegment {
  x: number;
  y: number;
  opacity: number;
  size: number;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface TooltipState {
  visible: boolean;
  x: number;
  y: number;
  text: string;
  entityType?: "node" | "connection";
  kind?: string;
  owner?: string;
  description?: string;
  tech?: string[];
  trails?: string[];
  connectionsIn?: number;
  connectionsOut?: number;
  accentColor?: string;
  connKind?: string;
  fromLabel?: string;
  toLabel?: string;
  direction?: ConnectionDirection;
}
