import { useMemo } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  Node,
  Edge,
  ConnectionLineType,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { RouterNode } from './nodes/RouterNode';
import { ProviderNode } from './nodes/ProviderNode';
import { ElectricEdge } from './edges/ElectricEdge';
import type { LiveFlowTrail } from './liveFlow';
import './FlowTopology.scss';

const nodeTypes = {
  router: RouterNode,
  provider: ProviderNode,
};

const edgeTypes = {
  topology: ElectricEdge,
};

export interface Provider {
  id: string;
  name: string;
  color?: string;
  isActive?: boolean;
  requestCount?: number;
  failures?: number;
  latestStatus?: number;
  latestLatencyMs?: number;
  activeRequests?: number;
  /** API key name of an in-flight request for this model. */
  currentApiKeyName?: string;
  /** API key name of the newest completed request for this model. */
  lastApiKeyName?: string;
}

interface FlowTopologyProps {
  providers: Provider[];
  trails?: Record<string, LiveFlowTrail>;
}

// React Flow zoom controls use a 1.2x increment, so 0.7 is approximately two
// zoom-out steps below the default 1.0 viewport.
export const liveFlowFitViewOptions = { padding: 0.42, minZoom: 0.35, maxZoom: 0.7 };

// Provider blocks start at 190px and grow to fit the longest model name so the
// full name is visible. The ring radius uses the widest block so neighbouring
// blocks keep a visible gap instead of overlapping.
const providerNodeMinWidth = 190;
const providerNodeHeight = 84;
// The center CLIProxyAPI block is roughly 210x52 once the icon, label, and
// badge are laid out. The router is centered on the ring origin so the
// clearance calculation below is symmetric.
const routerNodeWidth = 210;
const routerNodeHeight = 52;
const providerRingBaseRadius = 250;
const providerRingMinGap = 28;
// Horizontal chrome around the model name: padding, border, count, in-flight
// badge, active dot, and the flex gaps between them.
const providerNodeChromeWidth = 120;
const providerNodeNameFont = '500 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

let providerNameMeasureContext: CanvasRenderingContext2D | null | undefined;

function measureProviderNameWidth(name: string): number {
  if (providerNameMeasureContext === undefined) {
    providerNameMeasureContext = typeof document === 'undefined'
      ? null
      : document.createElement('canvas').getContext('2d');
  }
  if (!providerNameMeasureContext) return name.length * 8.5;
  providerNameMeasureContext.font = providerNodeNameFont;
  return providerNameMeasureContext.measureText(name).width;
}

// liveFlowNodeWidth returns the shared block width: the widest model name plus
// the fixed chrome, never below the base width.
export function liveFlowNodeWidth(providers: readonly Pick<Provider, 'name'>[]): number {
  let widest = 0;
  for (const provider of providers) {
    widest = Math.max(widest, measureProviderNameWidth(provider.name));
  }
  return Math.max(providerNodeMinWidth, Math.ceil(widest + providerNodeChromeWidth));
}

// liveFlowCenterClearance returns the smallest ring radius that keeps every
// model block clear of the center CLIProxyAPI block. Two axis-aligned boxes do
// not overlap when either their horizontal or their vertical gap is at least
// the requested gap, so each ring angle contributes the smaller of the two
// required radii and the ring uses the largest of those.
function liveFlowCenterClearance(nodeCount: number, nodeWidth: number): number {
  const halfWidth = (routerNodeWidth + nodeWidth) / 2 + providerRingMinGap;
  const halfHeight = (routerNodeHeight + providerNodeHeight) / 2 + providerRingMinGap;
  let required = 0;
  for (let index = 0; index < nodeCount; index++) {
    const angle = (index / nodeCount) * 2 * Math.PI - Math.PI / 2;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const horizontal = cos > 0 ? halfWidth / cos : Number.POSITIVE_INFINITY;
    const vertical = sin > 0 ? halfHeight / sin : Number.POSITIVE_INFINITY;
    required = Math.max(required, Math.min(horizontal, vertical));
  }
  return required;
}

export function liveFlowRingRadius(nodeCount: number, nodeWidth = providerNodeMinWidth): number {
  if (nodeCount <= 1) return 0;
  // Chord length between neighbours must cover one block plus a gap.
  const chord = nodeWidth + providerRingMinGap;
  const required = chord / (2 * Math.sin(Math.PI / nodeCount));
  return Math.max(
    providerRingBaseRadius,
    Math.ceil(required),
    Math.ceil(liveFlowCenterClearance(nodeCount, nodeWidth)),
  );
}

// In-flight blocks are raised above idle ones so a busy block is never hidden
// behind a neighbour and its label stays readable.
const providerNodeBaseZIndex = 1;
const providerNodeActiveZIndex = 10;

export function liveFlowNodeZIndex(isActive: boolean): number {
  return isActive ? providerNodeActiveZIndex : providerNodeBaseZIndex;
}

export type LiveFlowAnchorSide = 'top' | 'bottom' | 'left' | 'right';

// Anchor each edge on the side that faces the other block. The router sits at
// the ring center, so the provider's ring angle decides which sides connect:
// a provider above the router connects router-top to provider-bottom, and so on.
export function liveFlowAnchorSides(angle: number): { sourceHandle: LiveFlowAnchorSide; targetHandle: LiveFlowAnchorSide } {
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  if (Math.abs(sin) >= Math.abs(cos)) {
    return sin < 0
      ? { sourceHandle: 'top', targetHandle: 'bottom' }
      : { sourceHandle: 'bottom', targetHandle: 'top' };
  }
  return cos < 0
    ? { sourceHandle: 'left', targetHandle: 'right' }
    : { sourceHandle: 'right', targetHandle: 'left' };
}

export function FlowTopology({ providers, trails = {} }: FlowTopologyProps) {
  const activeRequests = providers.reduce((total, provider) => total + (provider.activeRequests ?? 0), 0)
  const nodes: Node[] = useMemo(() => {
    const routerNode: Node = {
      id: 'router',
      type: 'router',
      // Center the router on the ring origin so the model blocks keep the same
      // clearance in every direction.
      position: { x: -routerNodeWidth / 2, y: -routerNodeHeight / 2 },
      data: {
        label: 'CLIProxyAPI',
        count: providers.length,
        activeRequests,
      },
      zIndex: activeRequests > 0 ? providerNodeActiveZIndex : providerNodeBaseZIndex,
    };

    const nodeWidth = liveFlowNodeWidth(providers);
    const radius = liveFlowRingRadius(providers.length, nodeWidth);
    // A block is active while it has in-flight requests or a live trail, so its
    // label is never covered by a neighbouring block.
    const activeTrailModels = new Set(
      Object.values(trails)
        .filter((trail) => trail.state === 'pending')
        .map((trail) => trail.modelID),
    );

    const providerNodes: Node[] = providers.map((provider, index) => {
      const total = providers.length;
      const angle = (index / total) * 2 * Math.PI - Math.PI / 2;
      // Center each block on its ring point; otherwise every block hangs to the
      // right of its anchor and neighbouring labels collide.
      const x = Math.cos(angle) * radius - nodeWidth / 2;
      const y = Math.sin(angle) * radius;
      const isActive = (provider.activeRequests ?? 0) > 0 || activeTrailModels.has(provider.id);

      return {
        id: `provider-${provider.id}`,
        type: 'provider',
        position: { x, y },
        zIndex: liveFlowNodeZIndex(isActive),
        className: isActive ? 'live-flow-node-active' : undefined,
        data: {
          name: provider.name,
          color: provider.color,
          isActive,
          requestCount: provider.requestCount,
          failures: provider.failures,
          latestStatus: provider.latestStatus,
          latestLatencyMs: provider.latestLatencyMs,
          activeRequests: provider.activeRequests,
          currentApiKeyName: provider.currentApiKeyName,
          lastApiKeyName: provider.lastApiKeyName,
          nodeWidth,
        },
      };
    });

    return [routerNode, ...providerNodes];
  }, [providers, trails, activeRequests]);

  const edges: Edge[] = useMemo(() => {
    return providers.map((provider, index) => {
      const providerTrails = Object.values(trails).filter((trail) => trail.modelID === provider.id)
      const angle = (index / providers.length) * 2 * Math.PI - Math.PI / 2
      const { sourceHandle, targetHandle } = liveFlowAnchorSides(angle)
      return {
        id: `e-provider-${provider.id}`,
        source: 'router',
        target: `provider-${provider.id}`,
        sourceHandle,
        targetHandle,
        type: 'topology',
        data: {
          isActive: (provider.activeRequests ?? 0) > 0,
          color: provider.color,
          trails: providerTrails,
        },
      };
    });
  }, [providers, trails]);

  return (
    <div className="flow-topology">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        connectionLineType={ConnectionLineType.SmoothStep}
        fitView
        fitViewOptions={liveFlowFitViewOptions}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        panOnScroll={false}
        preventScrolling={false}
        minZoom={0.5}
        maxZoom={1.5}
      >
        <Background />
        <Controls />
      </ReactFlow>
    </div>
  );
}
