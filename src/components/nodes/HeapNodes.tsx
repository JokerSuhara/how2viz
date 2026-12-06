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
  SentinelNodeData,
  TargetNodeData,
  TopChunkNodeData,
} from '../../types/heap';

type ChunkRFNode = Node<ChunkNodeData, 'chunkNode'>;
type PointerRFNode = Node<PointerNodeData, 'pointerNode'>;
type SentinelRFNode = Node<SentinelNodeData, 'sentinelNode'>;
type TopChunkRFNode = Node<TopChunkNodeData, 'topChunkNode'>;
type TargetRFNode = Node<TargetNodeData, 'targetNode'>;

const selectShowLod = (state: { transform: [number, number, number] }) =>
  state.transform[2] >= 1.15;

const BIN_TAG_LABEL: Record<string, string> = {
  tcache: 'TCACHE',
  fastbin: 'FASTBIN',
  unsorted: 'UNSORTED',
  small: 'SMALL',
  large: 'LARGE',
};

const VISUAL_TAG_LABEL: Record<string, string> = {
  coalesced: 'COALESCED',
  split: 'SPLIT',
  reused: 'REUSED',
};

export const ChunkNode = memo(function ChunkNode({
  id,
  data,
}: NodeProps<ChunkRFNode>) {
  const showLod = useStore(selectShowLod);
  const isHighlighted = useIsNodeHighlighted(id);
  const isFree = data.state === 'FREE';
  const hasGreenTag = Boolean(data.visualTag);

  const rootCls = [
    'heap-chunk-node',
    isFree ? 'is-free' : 'is-inuse',
    hasGreenTag ? `is-green-event event-${data.visualTag}` : '',
    isHighlighted ? 'is-highlighted' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rootCls}>
      {/* Top Status Bar (+0x00 Chunk Header) */}
      <div className="chunk-topbar">
        <Handle
          id={HANDLE_IDS.chunkIn}
          type="target"
          position={Position.Left}
          className="rf-handle-chunk"
        />
        <Handle
          id={HANDLE_IDS.chunkRightIn}
          type="target"
          position={Position.Right}
          className="rf-handle-chunk-right"
        />
        <span className="mono chunk-addr">{data.addrHex}</span>
        <div className="chunk-badges">
          {data.visualTag && (
            <span className="chunk-state-badge green-event">
              {VISUAL_TAG_LABEL[data.visualTag]}
            </span>
          )}
          {isFree && data.binKind !== 'none' && (
            <span className="chunk-bin-chip">
              {BIN_TAG_LABEL[data.binKind] ?? data.binKind}
            </span>
          )}
          <span className={`chunk-state-badge ${isFree ? 'free' : 'inuse'}`}>
            {data.state}
          </span>
        </div>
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
            <em className={`flag-chip ${data.prevInUse === 0 ? 'p-zero' : ''}`}>
              P:{data.prevInUse}
            </em>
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

            {data.binKind === 'tcache' && (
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
            )}

            {data.showBk && (
              <div className="chunk-row bk-row">
                <Handle
                  id={HANDLE_IDS.bkOut}
                  type="source"
                  position={Position.Left}
                  className="rf-handle-bk"
                />
                <span className="field-name">bk</span>
                <span className="mono field-val">{data.bkDisplayHex}</span>
              </div>
            )}

            {data.showNextSize && (
              <>
                <div className="chunk-row nextsize-row">
                  <span className="field-name">fd_nextsize</span>
                  <span className="mono field-val">{data.fdNextSizeHex}</span>
                  <Handle
                    id={HANDLE_IDS.nextSizeOut}
                    type="source"
                    position={Position.Right}
                    className="rf-handle-nextsize"
                  />
                </div>
                <div className="chunk-row nextsize-row">
                  <span className="field-name">bk_nextsize</span>
                  <span className="mono field-val">{data.bkNextSizeHex}</span>
                </div>
              </>
            )}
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
  const isFastbin = data.variant === 'fastbin';
  const isVar = data.variant === 'var';
  const isTcacheFull =
    isTcache && typeof data.maxCount === 'number' && data.count === data.maxCount;

  const cls = [
    'pointer-node',
    `variant-${data.variant}`,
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
        {(isTcache || isFastbin) && typeof data.count === 'number' && (
          <span
            className={`pointer-badge ${
              isTcacheFull ? 'tcache-full' : 'tcache-cnt'
            }`}
          >
            {isTcache && data.maxCount
              ? `${data.count}/${data.maxCount}`
              : `n=${data.count}`}
          </span>
        )}
        {isVar && data.isDangling && (
          <span className="pointer-badge dangling-badge">DANGLING</span>
        )}
        {isVar && data.isHijackPtr && (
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
            : isTcache || isFastbin
              ? 'amber'
              : 'blue'
        }`}
      />
    </div>
  );
});

export const SentinelNode = memo(function SentinelNode({
  id,
  data,
}: NodeProps<SentinelRFNode>) {
  const isHighlighted = useIsNodeHighlighted(id);
  return (
    <div
      className={`sentinel-node kind-${data.kind} ${
        isHighlighted ? 'is-highlighted' : ''
      }`}
    >
      <Handle
        id={HANDLE_IDS.sentinelIn}
        type="target"
        position={Position.Right}
        className="rf-handle-sentinel-in"
      />
      <div className="sentinel-topbar">
        <span className="mono">{data.label}</span>
        <span className="sentinel-badge">SENTINEL</span>
      </div>
      <div className="sentinel-body">
        <div className="sentinel-kv">
          <span className="field-name">addr</span>
          <span className="mono field-val">{data.addrHex}</span>
        </div>
        <div className="sentinel-kv sentinel-fd-row">
          <span className="field-name">fd</span>
          <span className="mono field-val">
            {data.isEmpty ? 'self (empty)' : data.fdHex}
          </span>
          <Handle
            id={HANDLE_IDS.sentinelFdOut}
            type="source"
            position={Position.Right}
            className="rf-handle-sentinel-out"
          />
        </div>
        <div className="sentinel-kv sentinel-bk-row">
          <span className="field-name">bk</span>
          <span className="mono field-val">
            {data.isEmpty ? 'self (empty)' : data.bkHex}
          </span>
          <Handle
            id={HANDLE_IDS.sentinelBkOut}
            type="source"
            position={Position.Right}
            className="rf-handle-sentinel-bk-out"
          />
        </div>
      </div>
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
  sentinelNode: SentinelNode,
  topChunkNode: TopChunkNode,
  targetNode: TargetNode,
};
