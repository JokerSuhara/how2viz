import { memo } from 'react';
import { getBezierPath, type EdgeProps } from '@xyflow/react';
import { useIsEdgeHighlighted } from '../../context/HighlightContext';
import type { AppEdge } from '../../types/heap';

const EDGE_PALETTE = {
  tcache: { stroke: '#d97706', dash: '6 4', width: 2.2 },
  'var-active': { stroke: '#2563eb', dash: undefined, width: 2.1 },
  'var-dangling': { stroke: '#dc2626', dash: '5 4', width: 2.2 },
  'var-hijack': { stroke: '#dc2626', dash: undefined, width: 2.6 },
  'fd-normal': { stroke: '#d97706', dash: '6 4', width: 2.2 },
  'fd-poison': { stroke: '#dc2626', dash: '6 3', width: 2.6 },
} as const;

export const PointerEdge = memo(function PointerEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<AppEdge>) {
  const kind = data?.edgeKind ?? 'var-active';
  const highlighted = useIsEdgeHighlighted(source, target);
  const spec = EDGE_PALETTE[kind];

  const markerId = `arrow-${id}`;
  const strokeWidth = highlighted ? spec.width + 1 : spec.width;

  let edgePath = '';

  if (source === target) {
    // Self-loop arc (e.g. p1 -> p1)
    const loopW = 68;
    const loopH = 92;
    edgePath = `M ${sourceX} ${sourceY} C ${sourceX + loopW} ${sourceY - loopH}, ${targetX - loopW} ${targetY - loopH}, ${targetX} ${targetY}`;
  } else if (targetX < sourceX - 20) {
    // Backward cycle arc (e.g. Double Free p1 -> p2 -> p1) routed cleanly underneath chunks
    const span = Math.min(180, Math.max(95, (sourceX - targetX) * 0.36));
    const lowY = Math.max(sourceY, targetY) + span;
    edgePath = `M ${sourceX} ${sourceY} C ${sourceX + 76} ${lowY}, ${targetX - 76} ${lowY}, ${targetX} ${targetY}`;
  } else {
    const [bezier] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      curvature: 0.28,
    });
    edgePath = bezier;
  }

  return (
    <g
      className={spec.dash ? 'rf-animated-edge' : undefined}
      pointerEvents="none"
    >
      <defs>
        <marker
          id={markerId}
          markerWidth="9"
          markerHeight="9"
          refX="7.5"
          refY="4.5"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M 0 1 L 8 4.5 L 0 8 z" fill={spec.stroke} />
        </marker>
      </defs>
      {highlighted && (
        <path
          d={edgePath}
          fill="none"
          stroke={spec.stroke}
          strokeOpacity={0.22}
          strokeWidth={strokeWidth + 5}
          strokeLinecap="round"
        />
      )}
      <path
        id={id}
        d={edgePath}
        fill="none"
        stroke={spec.stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={spec.dash}
        markerEnd={`url(#${markerId})`}
        className={spec.dash ? 'edge-dash-flow' : undefined}
      />
    </g>
  );
});
