import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  applyNodeChanges,
  useReactFlow,
  type NodeChange,
  type NodeMouseHandler,
  type XYPosition,
} from '@xyflow/react';
import { LayoutGrid, Maximize2, Shield, ShieldAlert } from 'lucide-react';
import { HighlightContext } from '../context/HighlightContext';
import { computeAutoLayout } from '../engine/autoLayout';
import { snapshotToGraph } from '../engine/simulator';
import type { AppEdge, AppNode, HeapSnapshot } from '../types/heap';
import { PointerEdge } from './edges/PointerEdge';
import { heapNodeTypes } from './nodes/HeapNodes';

const edgeTypes = {
  pointerEdge: PointerEdge,
};

interface HeapCanvasProps {
  snapshot: HeapSnapshot;
  layoutVersion: number;
  protectionEnabled: boolean;
  highlightedNodeIds: Set<string>;
  onToggleProtection: () => void;
  onHoverNode: (nodeId: string | null) => void;
}

export function HeapCanvas({
  snapshot,
  layoutVersion,
  protectionEnabled,
  highlightedNodeIds,
  onToggleProtection,
  onHoverNode,
}: HeapCanvasProps) {
  const { fitView } = useReactFlow();
  const positionsRef = useRef<Map<string, XYPosition>>(new Map());
  const prevLayoutVersionRef = useRef<number>(-1);

  const rawGraph = useMemo(
    () => snapshotToGraph(snapshot, protectionEnabled),
    [snapshot, protectionEnabled]
  );

  const [rfNodes, setRfNodes] = useState<AppNode[]>([]);
  const [rfEdges, setRfEdges] = useState<AppEdge[]>([]);

  // Synchronize graph data and run auto-layout when layoutVersion advances
  useEffect(() => {
    const shouldRelayout = prevLayoutVersionRef.current !== layoutVersion;
    prevLayoutVersionRef.current = layoutVersion;

    if (shouldRelayout) {
      const computed = computeAutoLayout(rawGraph.nodes, rawGraph.edges);
      positionsRef.current = computed;
    } else {
      // Ensure any newly materialized node still gets a fallback coordinate
      const missing = rawGraph.nodes.some(
        (n) => !positionsRef.current.has(n.id)
      );
      if (missing) {
        const computed = computeAutoLayout(rawGraph.nodes, rawGraph.edges);
        for (const [id, pos] of computed.entries()) {
          if (!positionsRef.current.has(id)) {
            positionsRef.current.set(id, pos);
          }
        }
      }
    }

    setRfNodes((prevNodes) => {
      const prevMap = new Map(prevNodes.map((n) => [n.id, n]));
      return rawGraph.nodes.map((node) => {
        const prev = prevMap.get(node.id);
        return {
          ...node,
          position: positionsRef.current.get(node.id) ?? { x: 0, y: 0 },
          ...(prev?.measured ? { measured: prev.measured } : {}),
        };
      }) as AppNode[];
    });
    setRfEdges(rawGraph.edges);

    if (shouldRelayout) {
      const timer = window.setTimeout(() => {
        fitView({ padding: 0.18, duration: 220, maxZoom: 1.08 });
      }, 24);
      return () => window.clearTimeout(timer);
    }
  }, [rawGraph, layoutVersion, fitView]);

  const handleNodesChange = useCallback((changes: NodeChange<AppNode>[]) => {
    setRfNodes((nds) => {
      const updated = applyNodeChanges(changes, nds);
      for (const change of changes) {
        if (change.type === 'position' && change.position) {
          positionsRef.current.set(change.id, change.position);
        }
      }
      return updated;
    });
  }, []);

  const handleAutoLayoutClick = useCallback(() => {
    const computed = computeAutoLayout(rawGraph.nodes, rawGraph.edges);
    positionsRef.current = computed;
    setRfNodes((prevNodes) => {
      const prevMap = new Map(prevNodes.map((n) => [n.id, n]));
      return rawGraph.nodes.map((node) => {
        const prev = prevMap.get(node.id);
        return {
          ...node,
          position: computed.get(node.id) ?? { x: 0, y: 0 },
          ...(prev?.measured ? { measured: prev.measured } : {}),
        };
      }) as AppNode[];
    });
    window.setTimeout(() => {
      fitView({ padding: 0.18, duration: 240, maxZoom: 1.08 });
    }, 20);
  }, [rawGraph, fitView]);

  const handleFitViewClick = useCallback(() => {
    fitView({ padding: 0.18, duration: 240, maxZoom: 1.1 });
  }, [fitView]);

  const handleNodeMouseEnter: NodeMouseHandler<AppNode> = useCallback(
    (_event, node) => {
      onHoverNode(node.id);
    },
    [onHoverNode]
  );

  const handleNodeMouseLeave: NodeMouseHandler<AppNode> = useCallback(() => {
    onHoverNode(null);
  }, [onHoverNode]);

  return (
    <main className="canvas-area">
      {/* Top Floating Toolbar */}
      <div className="canvas-toolbar">
        <button
          type="button"
          className="toolbar-btn"
          onClick={handleAutoLayoutClick}
        >
          <LayoutGrid size={15} />
          <span>自动排链</span>
        </button>

        <button
          type="button"
          className={`toolbar-btn protection-toggle ${
            protectionEnabled ? 'is-on' : 'is-off'
          }`}
          onClick={onToggleProtection}
        >
          {protectionEnabled ? <ShieldAlert size={15} /> : <Shield size={15} />}
          <span>保护机制：{protectionEnabled ? '开启' : '关闭'}</span>
        </button>

        <button
          type="button"
          className="toolbar-btn"
          onClick={handleFitViewClick}
        >
          <Maximize2 size={15} />
          <span>适配视图</span>
        </button>
      </div>

      {/* Fatal Allocator Error Banner (e.g., SIGABRT double free) */}
      {snapshot.error && (
        <div className="abort-banner mono" role="alert">
          <span className="abort-dot" />
          <span>{snapshot.error.message}</span>
        </div>
      )}

      <HighlightContext.Provider value={highlightedNodeIds}>
        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={heapNodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={handleNodesChange}
          onNodeMouseEnter={handleNodeMouseEnter}
          onNodeMouseLeave={handleNodeMouseLeave}
          nodesConnectable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          minZoom={0.35}
          maxZoom={2.2}
          proOptions={{ hideAttribution: true }}
          fitView
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={20}
            size={1.3}
            color="#cbd5e1"
          />
        </ReactFlow>
      </HighlightContext.Provider>
    </main>
  );
}
