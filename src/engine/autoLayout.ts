import type { XYPosition } from '@xyflow/react';
import type { AppEdge, AppNode } from '../types/heap';

const COL0_X = 40;
const COL1_X = 340;
const COL_STRIDE_X = 390;
const START_Y = 48;

function estimateNodeHeight(node: AppNode): number {
  switch (node.type) {
    case 'pointerNode':
      return 74;
    case 'chunkNode': {
      const wordCount = node.data.words.length;
      return 210 + wordCount * 16;
    }
    case 'targetNode':
      return 156;
    case 'topChunkNode':
      return 156;
  }
}

export function computeAutoLayout(
  nodes: AppNode[],
  edges: AppEdge[]
): Map<string, XYPosition> {
  const positions = new Map<string, XYPosition>();
  const nodeMap = new Map<string, AppNode>();
  for (const n of nodes) {
    nodeMap.set(n.id, n);
  }

  // Build adjacency list per source node
  const outgoing = new Map<string, AppEdge[]>();
  for (const e of edges) {
    const list = outgoing.get(e.source) ?? [];
    list.push(e);
    outgoing.set(e.source, list);
  }

  const assignedCol = new Map<string, number>();
  const colOrder = new Map<number, string[]>();

  const placeInCol = (nodeId: string, col: number) => {
    if (assignedCol.has(nodeId)) return;
    assignedCol.set(nodeId, col);
    const list = colOrder.get(col) ?? [];
    list.push(nodeId);
    colOrder.set(col, list);
  };

  // Column 0: all pointerNode entries (tcache heads first, then C pointer variables)
  const tcacheNodes = nodes.filter(
    (n) => n.type === 'pointerNode' && n.data.variant === 'tcache'
  );
  const varNodes = nodes.filter(
    (n) => n.type === 'pointerNode' && n.data.variant === 'var'
  );

  for (const t of tcacheNodes) {
    placeInCol(t.id, 0);
  }
  for (const v of varNodes) {
    placeInCol(v.id, 0);
  }

  // Cycle-safe BFS using visitedEdges
  const visitedEdges = new Set<string>();

  const runBfsFromSeeds = (seedIds: string[]) => {
    const queue: string[] = [...seedIds];
    while (queue.length > 0) {
      const currId = queue.shift()!;
      const currCol = assignedCol.get(currId) ?? 0;
      const edgesFromCurr = outgoing.get(currId) ?? [];

      for (const edge of edgesFromCurr) {
        if (visitedEdges.has(edge.id)) continue;
        visitedEdges.add(edge.id);

        const targetId = edge.target;
        if (!nodeMap.has(targetId)) continue;

        if (!assignedCol.has(targetId)) {
          placeInCol(targetId, currCol + 1);
          queue.push(targetId);
        }
      }
    }
  };

  // Traverse tcache singly-linked lists first so free chains expand horizontally left-to-right
  runBfsFromSeeds(tcacheNodes.map((n) => n.id));
  // Traverse C variable pointers next for active/dangling/hijacked allocations
  runBfsFromSeeds(varNodes.map((n) => n.id));

  // Determine rightmost column for isolated nodes (unreferenced target & Top Chunk)
  let maxCol = 0;
  for (const col of assignedCol.values()) {
    if (col > maxCol) maxCol = col;
  }
  const isolatedCol = maxCol + 1;

  // Keep targetNode above topChunkNode in the isolated column
  const remainingNodes = nodes
    .filter((n) => !assignedCol.has(n.id))
    .sort((a, b) => {
      const rank = (n: AppNode) =>
        n.type === 'chunkNode' ? 0 : n.type === 'targetNode' ? 1 : 2;
      return rank(a) - rank(b);
    });

  for (const rem of remainingNodes) {
    placeInCol(rem.id, isolatedCol);
  }

  // Assign X, Y coordinates column by column
  // Column 0 special layout: group tcache bins, small gap, then C variables
  let y0 = START_Y;
  for (const t of tcacheNodes) {
    positions.set(t.id, { x: COL0_X, y: y0 });
    y0 += 86;
  }
  if (tcacheNodes.length > 0 && varNodes.length > 0) {
    y0 += 22;
  }
  for (const v of varNodes) {
    positions.set(v.id, { x: COL0_X, y: y0 });
    y0 += 80;
  }

  // Columns 1..N
  const sortedCols = Array.from(colOrder.keys())
    .filter((c) => c >= 1)
    .sort((a, b) => a - b);

  for (const col of sortedCols) {
    const x = COL1_X + (col - 1) * COL_STRIDE_X;
    let y = START_Y;
    const ids = colOrder.get(col) ?? [];
    for (const id of ids) {
      const node = nodeMap.get(id);
      if (!node) continue;
      positions.set(id, { x, y });
      y += estimateNodeHeight(node) + 32;
    }
  }

  return positions;
}
