import { memo } from 'react';
import {
  Handle,
  Position,
  useStore,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { useIsNodeHighlighted } from '../../context/HighlightContext';
import { HANDLE_IDS } from '../../engine/simulator';
import type {
  ChunkNodeData,
  PointerNodeData,
  TargetNodeData,
  TopChunkNodeData,
} from '../../types/heap';

type ChunkRFNode = Node<ChunkNodeData, 'chunkNode'>;
type PointerRFNode = Node<PointerNodeData, 'pointerNode'>;
type TopChunkRFNode = Node<TopChunkNodeData, 'topChunkNode'>;
type TargetRFNode = Node<TargetNodeData, 'targetNode'>;

const selectShowLod = (state: { transform: [number, number, number] }) =>
  state.transform[2] >= 1.15;

export const ChunkNode = memo(function ChunkNode({
  id,
  data,
}: NodeProps<ChunkRFNode>) {
  const showLod = useStore(selectShowLod);
  const isHighlighted = useIsNodeHighlighted(id);
  const isFree = data.state === 'FREE';

  const rootCls = [
    'heap-chunk-node',
    isFree ? 'is-free' : 'is-inuse',
    isHighlighted ? 'is-highlighted' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rootCls}>
      {/* Top Status Bar */}
      <div className="chunk-topbar">
        <span className="mono chunk-addr">{data.addrHex}</span>
        <span className={`chunk-state-badge ${isFree ? 'free' : 'inuse'}`}>
          {data.state}
        </span>
      </div>

      {/* 0x10 Header Metadata: prev_size & size | flags */}
      <div className="chunk-header-grid">
        <div className="chunk-header-cell">
          <span className="field-name">prev_size</span>
          <span className="mono field-val">{data.prevSizeHex}</span>
        </div>
        <div className="chunk-header-cell">
          <span className="field-name">size | flags</span>
          <span className="mono field-val">
            {data.sizeHex}{' '}
            <em className="flag-chip">P:{data.prevInUse}</em>
          </span>
        </div>
      </div>

      {/* Exact +0x10 Header/Body Boundary with Target Handle */}
      <div className="chunk-mem-divider">
        <Handle
          id={HANDLE_IDS.memIn}
          type="target"
          position={Position.Left}
          className="rf-handle-mem"
        />
        <span className="mono mem-anchor-label">
          +0x10 · mem {data.memAddrHex}
        </span>
      </div>

      {/* Chunk User Body */}
      <div className="chunk-body">
        {!isFree ? (
          <div className="chunk-row data-row">
            <span className="field-name">data</span>
            <span className="mono field-val">{data.dataHex}</span>
          </div>
        ) : (
          <>
            <div
              className={`chunk-row fd-row ${
                data.isFdPoisoned ? 'is-poisoned' : ''
              }`}
            >
              <span className="field-name">fd</span>
              <span className="mono field-val">{data.fdDisplayHex}</span>
              <Handle
                id={HANDLE_IDS.fdOut}
                type="source"
                position={Position.Right}
                className={`rf-handle-fd ${
                  data.isFdPoisoned ? 'poisoned' : ''
                }`}
              />
            </div>
            <div className="chunk-row key-row">
              <span className="field-name">key</span>
              <span
                className={`mono field-val ${
                  data.keyHex === '0x0' ? 'key-cleared' : ''
                }`}
              >
                {data.keyHex}
              </span>
            </div>
          </>
        )}
      </div>

      {/* LOD: 8-byte Memory Grid when zoom >= 1.15 */}
      {showLod && (
        <div className="chunk-lod-grid">
          {data.words.map((w) => (
            <div
              key={w.offsetHex}
              className={`lod-word-row ${w.tag ? `tag-${w.tag}` : ''}`}
            >
              <span className="mono lod-offset">{w.offsetHex}</span>
              <span className="mono lod-val">{w.valueHex}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

export const PointerNode = memo(function PointerNode({
  id,
  data,
}: NodeProps<PointerRFNode>) {
  const isHighlighted = useIsNodeHighlighted(id);
  const isTcache = data.variant === 'tcache';

  const cls = [
    'pointer-node',
    isTcache ? 'variant-tcache' : 'variant-var',
    data.isDangling ? 'is-dangling' : '',
    data.isHijackPtr ? 'is-hijack' : '',
    isHighlighted ? 'is-highlighted' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cls}>
      <div className="pointer-main-row">
        <span className="mono pointer-label">{data.label}</span>
        {isTcache && typeof data.count === 'number' && (
          <span className="pointer-badge tcache-cnt">n={data.count}</span>
        )}
        {!isTcache && data.isDangling && (
          <span className="pointer-badge dangling-badge">DANGLING</span>
        )}
        {!isTcache && data.isHijackPtr && (
          <span className="pointer-badge hijack-badge">HIJACK</span>
        )}
      </div>
      <div className="mono pointer-sub">{data.subLabel}</div>
      <Handle
        id={HANDLE_IDS.ptrOut}
        type="source"
        position={Position.Right}
        className={`rf-handle-ptr ${
          data.isDangling || data.isHijackPtr
            ? 'danger'
            : isTcache
              ? 'amber'
              : 'blue'
        }`}
      />
    </div>
  );
});

export const TopChunkNode = memo(function TopChunkNode({
  id,
  data,
}: NodeProps<TopChunkRFNode>) {
  const isHighlighted = useIsNodeHighlighted(id);
  return (
    <div
      className={`top-chunk-node ${isHighlighted ? 'is-highlighted' : ''}`}
    >
      <div className="top-chunk-bar">
        <span className="mono">{data.addrHex}</span>
        <span className="top-badge">TOP CHUNK</span>
      </div>
      <div className="top-chunk-body">
        <div className="top-kv">
          <span className="field-name">remaining</span>
          <span className="mono field-val">{data.sizeHex}</span>
        </div>
        <div className="top-kv">
          <span className="field-name">size | flags</span>
          <span className="mono field-val">{data.sizeWithFlagsHex}</span>
        </div>
      </div>
      <div className="top-wilderness-hatch" />
    </div>
  );
});

export const TargetNode = memo(function TargetNode({
  id,
  data,
}: NodeProps<TargetRFNode>) {
  const isHighlighted = useIsNodeHighlighted(id);
  return (
    <div
      className={`target-node ${data.hijacked ? 'is-hijacked' : ''} ${
        isHighlighted ? 'is-highlighted' : ''
      }`}
    >
      <Handle
        id={HANDLE_IDS.targetIn}
        type="target"
        position={Position.Left}
        className={`rf-handle-target ${data.hijacked ? 'hijacked' : ''}`}
      />
      <div className="target-topbar">
        <span className="mono">{data.addrHex}</span>
        <span className={`target-badge ${data.hijacked ? 'hijacked' : ''}`}>
          {data.hijacked ? 'HIJACKED' : 'STACK / BSS'}
        </span>
      </div>
      <div className="target-body">
        <div className="target-var-name mono">{data.name}</div>
        <div className="target-val-box">
          <span className="field-name">value</span>
          <span className="mono field-val">{data.valueHex}</span>
        </div>
      </div>
    </div>
  );
});

export const heapNodeTypes = {
  chunkNode: ChunkNode,
  pointerNode: PointerNode,
  topChunkNode: TopChunkNode,
  targetNode: TargetNode,
};
