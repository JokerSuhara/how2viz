import type {
  AppEdge,
  AppNode,
  ChunkSize,
  HeapInstruction,
  HeapSnapshot,
  MemoryWord,
  ReqSize,
  SimChunk,
  SimTarget,
  SimTcacheBin,
  SimTopChunk,
} from '../types/heap';

export const HEAP_FIRST_CHUNK_ADDR = 0x5555555592a0n;
export const TCACHE_STRUCT_KEY = 0x555555559010n;
export const INITIAL_TOP_SIZE = 0x20d60n;
export const STACK_TARGET_ADDR = 0x7fffffffe000n;

export const NODE_IDS = {
  topChunk: 'top-chunk',
  targetStack: 'target-stack',
  chunk: (addr: bigint) => `chunk-0x${addr.toString(16)}`,
  ptrVar: (name: string) => `ptr-${name}`,
  tcacheBin: (size: ChunkSize) => `tcache-0x${size.toString(16)}`,
} as const;

export const HANDLE_IDS = {
  ptrOut: 'ptr-out',
  memIn: 'mem-in',
  fdOut: 'fd-out',
  targetIn: 'target-in',
} as const;

export function reqToChunkSize(req: ReqSize): ChunkSize {
  if (req <= 0x18) return 0x20;
  if (req <= 0x28) return 0x30;
  return 0x40;
}

export function toHex(val: bigint, pad = 0): string {
  const raw = val < 0n ? (BigInt.asUintN(64, val)).toString(16) : val.toString(16);
  return `0x${pad > 0 ? raw.padStart(pad, '0') : raw}`;
}

export function safeLinkEncode(chunkMemAddr: bigint, targetPtr: bigint): bigint {
  return BigInt.asUintN(64, targetPtr ^ (chunkMemAddr >> 12n));
}

export function formatInstructionCode(
  inst: HeapInstruction,
  protectionEnabled: boolean
): string {
  switch (inst.kind) {
    case 'malloc':
      return `void *${inst.varName} = malloc(0x${inst.reqSize.toString(16)});`;
    case 'free':
      return `free(${inst.varName});`;
    case 'edit': {
      if (inst.mode === 'fd_target') {
        const targetHex = toHex(STACK_TARGET_ADDR);
        if (protectionEnabled) {
          return `*(uint64_t *)${inst.varName} = ${targetHex} ^ ((uint64_t)${inst.varName} >> 12);`;
        }
        return `*(uint64_t *)${inst.varName} = ${targetHex};`;
      }
      if (inst.mode === 'clear_key') {
        return `*((uint64_t *)${inst.varName} + 1) = 0;`;
      }
      const val = inst.hexValue ?? '0x4141414141414141';
      return `*(uint64_t *)${inst.varName} = ${val};`;
    }
  }
}

function cloneChunks(chunks: SimChunk[]): SimChunk[] {
  return chunks.map((c) => ({ ...c }));
}

function cloneBins(
  bins: Record<ChunkSize, SimTcacheBin>
): Record<ChunkSize, SimTcacheBin> {
  return {
    0x20: { ...bins[0x20], entries: [...bins[0x20].entries] },
    0x30: { ...bins[0x30], entries: [...bins[0x30].entries] },
    0x40: { ...bins[0x40], entries: [...bins[0x40].entries] },
  };
}

function createInitialSnapshot(): HeapSnapshot {
  const bins: Record<ChunkSize, SimTcacheBin> = {
    0x20: { chunkSize: 0x20, entries: [], headAddr: 0n, count: 0 },
    0x30: { chunkSize: 0x30, entries: [], headAddr: 0n, count: 0 },
    0x40: { chunkSize: 0x40, entries: [], headAddr: 0n, count: 0 },
  };

  const topChunk: SimTopChunk = {
    id: NODE_IDS.topChunk,
    addr: HEAP_FIRST_CHUNK_ADDR,
    size: INITIAL_TOP_SIZE,
    prevInUse: 1,
  };

  const target: SimTarget = {
    id: NODE_IDS.targetStack,
    name: 'stack_target',
    addr: STACK_TARGET_ADDR,
    value: 0n,
    hijacked: false,
  };

  return {
    stepIndex: 0,
    chunks: [],
    vars: [],
    tcacheBins: bins,
    topChunk,
    target,
    touchedNodeIds: [],
    error: null,
  };
}

function syncPrevInUseFlags(chunks: SimChunk[], topChunk: SimTopChunk): void {
  const sorted = [...chunks].sort((a, b) =>
    a.addr < b.addr ? -1 : a.addr > b.addr ? 1 : 0
  );
  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    if (i === 0) {
      curr.prevInUse = 1;
      curr.prevSize = 0n;
    } else {
      const prev = sorted[i - 1];
      // Note: tcache chunks keep P=1 in ptmalloc2 (no consolidation), so P stays 1
      curr.prevInUse = 1;
      curr.prevSize = prev.state === 'FREE' ? 0n : 0n;
    }
  }
  topChunk.prevInUse = 1;
}

export function buildSnapshots(
  instructions: HeapInstruction[],
  protectionEnabled: boolean
): HeapSnapshot[] {
  const snapshots: HeapSnapshot[] = [createInitialSnapshot()];

  for (let i = 0; i < instructions.length; i++) {
    const prev = snapshots[snapshots.length - 1];
    const stepIndex = i + 1;

    // If a fatal SIGABRT already happened on an earlier step, preserve halted state
    if (prev.error !== null) {
      snapshots.push({
        ...prev,
        stepIndex,
        chunks: cloneChunks(prev.chunks),
        vars: prev.vars.map((v) => ({ ...v })),
        tcacheBins: cloneBins(prev.tcacheBins),
        topChunk: { ...prev.topChunk },
        target: { ...prev.target },
        touchedNodeIds: [],
      });
      continue;
    }

    const inst = instructions[i];
    const chunks = cloneChunks(prev.chunks);
    const vars = prev.vars.map((v) => ({ ...v }));
    const bins = cloneBins(prev.tcacheBins);
    const topChunk: SimTopChunk = { ...prev.topChunk };
    const target: SimTarget = { ...prev.target };
    const touched = new Set<string>();
    let error = null;

    const findVar = (name: string) => vars.find((v) => v.name === name);
    const setVar = (name: string, addr: bigint) => {
      const existing = findVar(name);
      if (existing) {
        existing.addr = addr;
        existing.dangling = false;
      } else {
        vars.push({ name, addr, dangling: false });
      }
    };
    const findChunkByMem = (memAddr: bigint) =>
      chunks.find((c) => c.memAddr === memAddr);

    if (inst.kind === 'malloc') {
      const csize = reqToChunkSize(inst.reqSize);
      const bin = bins[csize];
      touched.add(NODE_IDS.ptrVar(inst.varName));

      const canPopFromTcache = protectionEnabled
        ? bin.count > 0 && bin.headAddr !== 0n
        : bin.headAddr !== 0n;

      if (canPopFromTcache) {
        touched.add(NODE_IDS.tcacheBin(csize));
        const headMem = bin.headAddr;

        if (headMem === target.addr) {
          // Hijacked external target returned by malloc!
          bin.headAddr = 0n;
          bin.count = Math.max(0, bin.count - 1);
          setVar(inst.varName, target.addr);
          target.hijacked = true;
          touched.add(target.id);
        } else {
          const chunk = findChunkByMem(headMem);
          if (chunk) {
            if (protectionEnabled && (headMem & 0xfn) !== 0n) {
              error = {
                stepIndex,
                message: 'SIGABRT: malloc(): unaligned tcache chunk detected',
              };
            } else {
              const nextMem = chunk.fdTargetAddr;
              bin.headAddr = nextMem;
              bin.count = Math.max(0, bin.count - 1);
              chunk.state = 'IN-USE';
              chunk.key = 0n;
              chunk.fdTargetAddr = 0n;
              chunk.fdRawOverride = null;
              setVar(inst.varName, chunk.memAddr);
              touched.add(chunk.id);
              if (nextMem === target.addr) {
                touched.add(target.id);
              }
            }
          } else {
            // Corrupted non-mapped address in tcache head
            error = {
              stepIndex,
              message: `SIGSEGV: malloc() dereferenced invalid tcache entry ${toHex(headMem)}`,
            };
          }
        }
      } else {
        // Carve new chunk from Top Chunk
        const chunkAddr = topChunk.addr;
        const memAddr = chunkAddr + 0x10n;
        const newChunk: SimChunk = {
          id: NODE_IDS.chunk(chunkAddr),
          addr: chunkAddr,
          memAddr,
          size: csize,
          prevSize: 0n,
          prevInUse: 1,
          state: 'IN-USE',
          dataValue: 0n,
          fdTargetAddr: 0n,
          fdRawOverride: null,
          key: 0n,
        };
        chunks.push(newChunk);
        topChunk.addr += BigInt(csize);
        topChunk.size -= BigInt(csize);
        setVar(inst.varName, memAddr);
        touched.add(newChunk.id);
        touched.add(topChunk.id);
      }
    } else if (inst.kind === 'free') {
      const ptr = findVar(inst.varName);
      touched.add(NODE_IDS.ptrVar(inst.varName));

      if (ptr) {
        const chunk = findChunkByMem(ptr.addr);
        if (chunk) {
          touched.add(chunk.id);
          touched.add(NODE_IDS.tcacheBin(chunk.size));

          if (
            protectionEnabled &&
            chunk.state === 'FREE' &&
            chunk.key === TCACHE_STRUCT_KEY
          ) {
            error = {
              stepIndex,
              message: 'SIGABRT: free(): double free detected in tcache 2',
            };
          } else {
            const bin = bins[chunk.size];
            if (bin.count < 7) {
              const prevHead = bin.headAddr;
              chunk.state = 'FREE';
              chunk.fdTargetAddr = prevHead;
              chunk.fdRawOverride = null;
              chunk.key = TCACHE_STRUCT_KEY;
              bin.headAddr = chunk.memAddr;
              bin.count += 1;
            }
            for (const v of vars) {
              if (v.addr === chunk.memAddr) {
                v.dangling = true;
              }
            }
          }
        } else if (ptr.addr === target.addr) {
          touched.add(target.id);
          error = {
            stepIndex,
            message: 'SIGABRT: free(): invalid pointer',
          };
        }
      }
    } else if (inst.kind === 'edit') {
      const ptr = findVar(inst.varName);
      touched.add(NODE_IDS.ptrVar(inst.varName));

      if (ptr) {
        if (ptr.addr === target.addr) {
          touched.add(target.id);
          if (inst.mode === 'write_data') {
            target.value = BigInt(inst.hexValue ?? '0xcafebabedeadbeef');
            target.hijacked = true;
          } else if (inst.mode === 'fd_target') {
            target.value = STACK_TARGET_ADDR;
          } else if (inst.mode === 'clear_key') {
            target.value = 0n;
          }
        } else {
          const chunk = findChunkByMem(ptr.addr);
          if (chunk) {
            touched.add(chunk.id);
            if (inst.mode === 'fd_target') {
              touched.add(target.id);
              if (chunk.state === 'FREE') {
                chunk.fdTargetAddr = target.addr;
                chunk.fdRawOverride = null;
              } else {
                chunk.dataValue = protectionEnabled
                  ? safeLinkEncode(chunk.memAddr, target.addr)
                  : target.addr;
              }
            } else if (inst.mode === 'clear_key') {
              chunk.key = 0n;
            } else if (inst.mode === 'write_data') {
              const val = BigInt(inst.hexValue ?? '0x4141414141414141');
              if (chunk.state === 'IN-USE') {
                chunk.dataValue = val;
              } else {
                chunk.fdRawOverride = val;
                chunk.fdTargetAddr = 0n;
              }
            }
          }
        }
      }
    }

    syncPrevInUseFlags(chunks, topChunk);

    snapshots.push({
      stepIndex,
      chunks,
      vars,
      tcacheBins: bins,
      topChunk,
      target,
      touchedNodeIds: Array.from(touched),
      error,
    });
  }

  return snapshots;
}

function buildChunkWords(
  chunk: SimChunk,
  fdStoredWord: bigint
): MemoryWord[] {
  const totalWords = chunk.size / 8;
  const words: MemoryWord[] = [];
  const sizeWithFlags = BigInt(chunk.size) | BigInt(chunk.prevInUse);

  for (let w = 0; w < totalWords; w++) {
    const offset = w * 8;
    const offsetHex = `+0x${offset.toString(16).padStart(2, '0')}`;

    if (w === 0) {
      words.push({
        offsetHex,
        valueHex: toHex(chunk.prevSize, 16),
        tag: 'header',
      });
    } else if (w === 1) {
      words.push({
        offsetHex,
        valueHex: toHex(sizeWithFlags, 16),
        tag: 'header',
      });
    } else if (w === 2) {
      if (chunk.state === 'FREE') {
        words.push({
          offsetHex,
          valueHex: toHex(fdStoredWord, 16),
          tag: chunk.fdTargetAddr === STACK_TARGET_ADDR ? 'poison' : 'fd',
        });
      } else {
        words.push({
          offsetHex,
          valueHex: toHex(chunk.dataValue, 16),
          tag: 'data',
        });
      }
    } else if (w === 3) {
      if (chunk.state === 'FREE') {
        words.push({
          offsetHex,
          valueHex: toHex(chunk.key, 16),
          tag: 'key',
        });
      } else {
        words.push({
          offsetHex,
          valueHex: toHex(0n, 16),
          tag: 'data',
        });
      }
    } else {
      words.push({
        offsetHex,
        valueHex: toHex(0n, 16),
        tag: 'data',
      });
    }
  }

  return words;
}

export function snapshotToGraph(
  snapshot: HeapSnapshot,
  protectionEnabled: boolean
): { nodes: AppNode[]; edges: AppEdge[] } {
  const nodes: AppNode[] = [];
  const edges: AppEdge[] = [];

  const chunkByMem = new Map<bigint, SimChunk>();
  for (const c of snapshot.chunks) {
    chunkByMem.set(c.memAddr, c);
  }

  const resolveMemTargetNode = (
    memAddr: bigint
  ): { nodeId: string; targetHandle: string; label: string } | null => {
    if (memAddr === 0n) return null;
    if (memAddr === snapshot.target.addr) {
      return {
        nodeId: snapshot.target.id,
        targetHandle: HANDLE_IDS.targetIn,
        label: snapshot.target.name,
      };
    }
    const c = chunkByMem.get(memAddr);
    if (c) {
      return {
        nodeId: c.id,
        targetHandle: HANDLE_IDS.memIn,
        label: toHex(c.memAddr),
      };
    }
    return null;
  };

  // 1. Tcache bin head nodes (always show 0x20, plus 0x30 / 0x40 if used or chunks of that size exist)
  const sizesToShow = new Set<ChunkSize>([0x20]);
  for (const c of snapshot.chunks) {
    sizesToShow.add(c.size);
  }
  for (const sz of [0x20, 0x30, 0x40] as ChunkSize[]) {
    if (snapshot.tcacheBins[sz].count > 0 || snapshot.tcacheBins[sz].headAddr !== 0n) {
      sizesToShow.add(sz);
    }
  }

  for (const sz of [0x20, 0x30, 0x40] as ChunkSize[]) {
    if (!sizesToShow.has(sz)) continue;
    const bin = snapshot.tcacheBins[sz];
    const binNodeId = NODE_IDS.tcacheBin(sz);
    const resolved = resolveMemTargetNode(bin.headAddr);

    nodes.push({
      id: binNodeId,
      type: 'pointerNode',
      position: { x: 0, y: 0 },
      data: {
        variant: 'tcache',
        label: `tcache[0x${sz.toString(16)}]`,
        subLabel: bin.headAddr === 0n ? 'NULL' : toHex(bin.headAddr),
        count: bin.count,
        isDangling: false,
        isHijackPtr: bin.headAddr === snapshot.target.addr,
        hasTarget: resolved !== null,
      },
    });

    if (resolved) {
      const isPoison = bin.headAddr === snapshot.target.addr;
      edges.push({
        id: `edge-${binNodeId}-to-${resolved.nodeId}`,
        source: binNodeId,
        sourceHandle: HANDLE_IDS.ptrOut,
        target: resolved.nodeId,
        targetHandle: resolved.targetHandle,
        type: 'pointerEdge',
        animated: true,
        data: {
          edgeKind: isPoison ? 'fd-poison' : 'tcache',
        },
      });
    }
  }

  // 2. C Pointer variable nodes (p1, p2, ...)
  for (const v of snapshot.vars) {
    const ptrNodeId = NODE_IDS.ptrVar(v.name);
    const resolved = resolveMemTargetNode(v.addr);
    const targetChunk = chunkByMem.get(v.addr);
    const isDangling = v.dangling || (targetChunk ? targetChunk.state === 'FREE' : false);
    const isHijackPtr = v.addr === snapshot.target.addr;

    nodes.push({
      id: ptrNodeId,
      type: 'pointerNode',
      position: { x: 0, y: 0 },
      data: {
        variant: 'var',
        label: v.name,
        subLabel: toHex(v.addr),
        isDangling,
        isHijackPtr,
        hasTarget: resolved !== null,
      },
    });

    if (resolved) {
      const edgeKind = isHijackPtr
        ? 'var-hijack'
        : isDangling
          ? 'var-dangling'
          : 'var-active';
      edges.push({
        id: `edge-${ptrNodeId}-to-${resolved.nodeId}`,
        source: ptrNodeId,
        sourceHandle: HANDLE_IDS.ptrOut,
        target: resolved.nodeId,
        targetHandle: resolved.targetHandle,
        type: 'pointerEdge',
        animated: isDangling || isHijackPtr,
        data: {
          edgeKind,
        },
      });
    }
  }

  // 3. Heap Chunk nodes
  for (const c of snapshot.chunks) {
    const sizeWithFlags = BigInt(c.size) | BigInt(c.prevInUse);
    let fdStoredWord = 0n;
    if (c.state === 'FREE') {
      if (c.fdRawOverride !== null) {
        fdStoredWord = c.fdRawOverride;
      } else if (protectionEnabled) {
        fdStoredWord = safeLinkEncode(c.memAddr, c.fdTargetAddr);
      } else {
        fdStoredWord = c.fdTargetAddr;
      }
    }

    const resolvedFd =
      c.state === 'FREE' && c.fdRawOverride === null
        ? resolveMemTargetNode(c.fdTargetAddr)
        : null;
    const isFdPoisoned =
      c.state === 'FREE' &&
      (c.fdTargetAddr === snapshot.target.addr || c.fdRawOverride !== null);

    nodes.push({
      id: c.id,
      type: 'chunkNode',
      position: { x: 0, y: 0 },
      data: {
        chunkId: c.id,
        addrHex: toHex(c.addr),
        memAddrHex: toHex(c.memAddr),
        prevSizeHex: toHex(c.prevSize),
        sizeHex: `0x${c.size.toString(16)}`,
        sizeWithFlagsHex: toHex(sizeWithFlags),
        prevInUse: c.prevInUse,
        state: c.state,
        dataHex: toHex(c.dataValue),
        fdDisplayHex:
          fdStoredWord === 0n ? '0x0 (NULL)' : toHex(fdStoredWord),
        fdTargetLabel: resolvedFd ? resolvedFd.label : null,
        isFdPoisoned,
        keyHex: c.key === 0n ? '0x0' : toHex(c.key),
        words: buildChunkWords(c, fdStoredWord),
      },
    });

    if (c.state === 'FREE' && resolvedFd) {
      edges.push({
        id: `edge-${c.id}-fd-to-${resolvedFd.nodeId}`,
        source: c.id,
        sourceHandle: HANDLE_IDS.fdOut,
        target: resolvedFd.nodeId,
        targetHandle: resolvedFd.targetHandle,
        type: 'pointerEdge',
        animated: true,
        data: {
          edgeKind: isFdPoisoned ? 'fd-poison' : 'fd-normal',
        },
      });
    }
  }

  // 4. External stack_target node
  nodes.push({
    id: snapshot.target.id,
    type: 'targetNode',
    position: { x: 0, y: 0 },
    data: {
      name: snapshot.target.name,
      addrHex: toHex(snapshot.target.addr),
      valueHex: toHex(snapshot.target.value, 16),
      hijacked: snapshot.target.hijacked,
    },
  });

  // 5. Top Chunk node
  const topSizeWithFlags = snapshot.topChunk.size | BigInt(snapshot.topChunk.prevInUse);
  nodes.push({
    id: snapshot.topChunk.id,
    type: 'topChunkNode',
    position: { x: 0, y: 0 },
    data: {
      addrHex: toHex(snapshot.topChunk.addr),
      sizeHex: toHex(snapshot.topChunk.size),
      sizeWithFlagsHex: toHex(topSizeWithFlags),
    },
  });

  return { nodes, edges };
}
