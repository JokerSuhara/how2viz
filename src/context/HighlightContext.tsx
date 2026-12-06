import { createContext, useContext } from 'react';

export const HighlightContext = createContext<ReadonlySet<string>>(
  new Set<string>()
);

export function useIsNodeHighlighted(nodeId: string): boolean {
  const set = useContext(HighlightContext);
  return set.has(nodeId);
}

export function useIsEdgeHighlighted(
  sourceId: string,
  targetId: string
): boolean {
  const set = useContext(HighlightContext);
  return set.has(sourceId) || set.has(targetId);
}
