import type { Edge, Node } from '@xyflow/react';

export type ReqSize = 0x18 | 0x28 | 0x38;
export type ChunkSize = 0x20 | 0x30 | 0x40;

export type EditMode = 'fd_target' | 'clear_key' | 'write_data';

export type HeapInstruction =
  | {
      id: string;
      kind: 'malloc';
      varName: string;
      reqSize: ReqSize;
    }
  | {
      id: string;
      kind: 'free';
      varName: string;
    }
  | {
      id: string;
      kind: 'edit';
      varName: string;
      mode: EditMode;
      hexValue?: string;
    };

export interface PresetScenario {
  id: string;
  label: string;
  instructions: HeapInstruction[];
}

export interface MemoryWord {
  offsetHex: string;
  valueHex: string;
  tag?: 'header' | 'fd' | 'key' | 'data' | 'poison';
}

export interface SimChunk {
  id: string;
  addr: bigint;
  memAddr: bigint;
  size: ChunkSize;
  prevSize: bigint;
  prevInUse: 0 | 1;
  state: 'IN-USE' | 'FREE';
  dataValue: bigint;
  fdTargetAddr: bigint;
  fdRawOverride: bigint | null;
  key: bigint;
}

export interface SimPointerVar {
  name: string;
  addr: bigint;
  dangling: boolean;
}

export interface SimTcacheBin {
  chunkSize: ChunkSize;
  entries: bigint[];
  headAddr: bigint;
  count: number;
}

export interface SimTarget {
  id: string;
  name: string;
  addr: bigint;
  value: bigint;
  hijacked: boolean;
}

export interface SimTopChunk {
  id: string;
  addr: bigint;
  size: bigint;
  prevInUse: 0 | 1;
}

export interface SimError {
  stepIndex: number;
  message: string;
}

export interface HeapSnapshot {
  stepIndex: number;
  chunks: SimChunk[];
  vars: SimPointerVar[];
  tcacheBins: Record<ChunkSize, SimTcacheBin>;
  topChunk: SimTopChunk;
  target: SimTarget;
  touchedNodeIds: string[];
  error: SimError | null;
}

export type ChunkNodeData = {
  chunkId: string;
  addrHex: string;
  memAddrHex: string;
  prevSizeHex: string;
  sizeHex: string;
  sizeWithFlagsHex: string;
  prevInUse: 0 | 1;
  state: 'IN-USE' | 'FREE';
  dataHex: string;
  fdDisplayHex: string;
  fdTargetLabel: string | null;
  isFdPoisoned: boolean;
  keyHex: string;
  words: MemoryWord[];
};

export type PointerNodeData = {
  variant: 'tcache' | 'var';
  label: string;
  subLabel: string;
  count?: number;
  isDangling: boolean;
  isHijackPtr: boolean;
  hasTarget: boolean;
};

export type TopChunkNodeData = {
  addrHex: string;
  sizeHex: string;
  sizeWithFlagsHex: string;
};

export type TargetNodeData = {
  name: string;
  addrHex: string;
  valueHex: string;
  hijacked: boolean;
};

export type AppNode =
  | Node<ChunkNodeData, 'chunkNode'>
  | Node<PointerNodeData, 'pointerNode'>
  | Node<TopChunkNodeData, 'topChunkNode'>
  | Node<TargetNodeData, 'targetNode'>;

export type PointerEdgeData = {
  edgeKind: 'tcache' | 'var-active' | 'var-dangling' | 'var-hijack' | 'fd-normal' | 'fd-poison';
};

export type AppEdge = Edge<PointerEdgeData>;
