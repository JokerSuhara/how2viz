import type { Edge, Node } from '@xyflow/react';

export type ReqSize = number;
export type ChunkSize = number;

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
  disableTcache?: boolean;
  instructions: HeapInstruction[];
}

export interface MemoryWord {
  offsetHex: string;
  valueHex: string;
  tag?: 'header' | 'fd' | 'bk' | 'key' | 'data' | 'poison' | 'nextsize';
}

export type BinKind = 'none' | 'tcache' | 'fastbin' | 'unsorted' | 'small' | 'large';
export type VisualTag = 'coalesced' | 'split' | 'reused';

export interface SimChunk {
  id: string;
  addr: bigint;
  memAddr: bigint;
  size: ChunkSize;
  prevSize: bigint;
  prevInUse: 0 | 1;
  state: 'IN-USE' | 'FREE';
  binKind: BinKind;
  visualTag?: VisualTag;
  dataValue: bigint;
  fdTargetAddr: bigint;
  bkTargetAddr: bigint;
  fdNextSizeAddr: bigint;
  bkNextSizeAddr: bigint;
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

export interface SimFastbin {
  chunkSize: ChunkSize;
  headAddr: bigint;
  count: number;
}

export interface SimBinSentinel {
  id: string;
  kind: 'unsorted' | 'small' | 'large';
  label: string;
  sizeClass: number;
  addr: bigint;
  fdAddr: bigint;
  bkAddr: bigint;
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
  tcacheDisabled: boolean;
  chunks: SimChunk[];
  vars: SimPointerVar[];
  tcacheBins: Record<number, SimTcacheBin>;
  fastbins: Record<number, SimFastbin>;
  sentinels: SimBinSentinel[];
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
  binKind: BinKind;
  visualTag?: VisualTag;
  dataHex: string;
  fdDisplayHex: string;
  bkDisplayHex: string;
  fdNextSizeHex: string;
  bkNextSizeHex: string;
  showBk: boolean;
  showNextSize: boolean;
  isFdPoisoned: boolean;
  keyHex: string;
  words: MemoryWord[];
};

export type PointerNodeData = {
  variant: 'tcache' | 'fastbin' | 'var';
  label: string;
  subLabel: string;
  count?: number;
  maxCount?: number;
  isDangling: boolean;
  isHijackPtr: boolean;
  hasTarget: boolean;
};

export type SentinelNodeData = {
  kind: 'unsorted' | 'small' | 'large';
  label: string;
  addrHex: string;
  fdHex: string;
  bkHex: string;
  isEmpty: boolean;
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
  | Node<SentinelNodeData, 'sentinelNode'>
  | Node<TopChunkNodeData, 'topChunkNode'>
  | Node<TargetNodeData, 'targetNode'>;

export type PointerEdgeData = {
  edgeKind:
    | 'tcache'
    | 'fastbin'
    | 'var-active'
    | 'var-dangling'
    | 'var-hijack'
    | 'fd-normal'
    | 'bk-normal'
    | 'fd-poison'
    | 'large-nextsize'
    | 'coalesce-reuse';
};

export type AppEdge = Edge<PointerEdgeData>;
