import type {
  AppEdge,
  AppNode,
  ChunkSize,
  HeapInstruction,
  HeapSnapshot,
  MemoryWord,
  ReqSize,
  SimBinSentinel,
  SimChunk,
  SimFastbin,
  SimTarget,
  SimTcacheBin,
  SimTopChunk,
} from '../types/heap';

export const HEAP_FIRST_CHUNK_ADDR = 0x5555555592a0n;
export const TCACHE_STRUCT_KEY = 0x555555559010n;
export const INITIAL_TOP_SIZE = 0x20d60n;
export const STACK_TARGET_ADDR = 0x7fffffffe000n;

export const UNSORTED_SENTINEL_ADDR = 0x7ffff7dd0b78n;
export const SMALLBIN_BASE_ADDR = 0x7ffff7dd0c00n;
export const LARGEBIN_BASE_ADDR = 0x7ffff7dd1000n;

export const NODE_IDS = {
  topChunk: 'top-chunk',
  targetStack: 'target-stack',
  chunk: (addr: bigint) => `chunk-0x${addr.toString(16)}`,
  ptrVar: (name: string) => `ptr-${name}`,
  tcacheBin: (size: ChunkSize) => `tcache-0x${size.toString(16)}`,
  fastBin: (size: ChunkSize) => `fastbin-0x${size.toString(16)}`,
  unsortedSentinel: 'sentinel-unsorted',
  smallSentinel: (size: ChunkSize) => `sentinel-small-0x${size.toString(16)}`,
  largeSentinel: 'sentinel-large-0x400',
} as const;

export const HANDLE_IDS = {
  ptrOut: 'ptr-out',
  chunkIn: 'chunk-in',
  chunkRightIn: 'chunk-right-in',
  memIn: 'mem-in',
  fdOut: 'fd-out',
  bkOut: 'bk-out',
  nextSizeOut: 'nextsize-out',
  targetIn: 'target-in',
  sentinelFdOut: 'sentinel-fd-out',
  sentinelBkOut: 'sentinel-bk-out',
  sentinelIn: 'sentinel-in',
} as const;

export function reqToChunkSize(req: ReqSize): ChunkSize {
  const aligned = (req + 8 + 0xf) & ~0xf;
  return Math.max(0x20, aligned);
}

export function toHex(val: bigint, pad = 0): string {
  const raw = val < 0n ? BigInt.asUintN(64, val).toString(16) : val.toString(16);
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
  return chunks.map((c) => ({ ...c, visualTag: undefined }));
}

function cloneTcacheBins(
  bins: Record<number, SimTcacheBin>
): Record<number, SimTcacheBin> {
  const res: Record<number, SimTcacheBin> = {};
  for (const [k, v] of Object.entries(bins)) {
    res[Number(k)] = { ...v, entries: [...v.entries] };
  }
  return res;
}

function cloneFastbins(
  bins: Record<number, SimFastbin>
): Record<number, SimFastbin> {
  const res: Record<number, SimFastbin> = {};
  for (const [k, v] of Object.entries(bins)) {
    res[Number(k)] = { ...v };
  }
  return res;
}

function cloneSentinels(sentinels: SimBinSentinel[]): SimBinSentinel[] {
  return sentinels.map((s) => ({ ...s }));
}

function createInitialSnapshot(disableTcache: boolean): HeapSnapshot {
  const tcacheBins: Record<number, SimTcacheBin> = {
    0x20: { chunkSize: 0x20, entries: [], headAddr: 0n, count: 0 },
  };
  const fastbins: Record<number, SimFastbin> = {};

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
    tcacheDisabled: disableTcache,
    chunks: [],
    vars: [],
    tcacheBins,
    fastbins,
    sentinels: [],
    topChunk,
    target,
    touchedNodeIds: [],
    error: null,
  };
}

function syncPhysicalMetadata(chunks: SimChunk[], topChunk: SimTopChunk): void {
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
      const prevIsDoublyFree =
        prev.state === 'FREE' &&
        prev.binKind !== 'tcache' &&
        prev.binKind !== 'fastbin';
      curr.prevInUse = prevIsDoublyFree ? 0 : 1;
      curr.prevSize = prevIsDoublyFree ? BigInt(prev.size) : 0n;
    }
  }
  if (sorted.length > 0) {
    const last = sorted[sorted.length - 1];
    const lastIsDoublyFree =
      last.state === 'FREE' &&
      last.binKind !== 'tcache' &&
      last.binKind !== 'fastbin';
    topChunk.prevInUse = lastIsDoublyFree ? 0 : 1;
  } else {
    topChunk.prevInUse = 1;
  }
}

function getOrCreateSentinel(
  sentinels: SimBinSentinel[],
  kind: 'unsorted' | 'small' | 'large',
  sizeClass: number
): SimBinSentinel {
  const id =
    kind === 'unsorted'
      ? NODE_IDS.unsortedSentinel
      : kind === 'small'
        ? NODE_IDS.smallSentinel(sizeClass)
        : NODE_IDS.largeSentinel;
  let found = sentinels.find((s) => s.id === id);
  if (!found) {
    const addr =
      kind === 'unsorted'
        ? UNSORTED_SENTINEL_ADDR
        : kind === 'small'
          ? SMALLBIN_BASE_ADDR + BigInt(sizeClass)
          : LARGEBIN_BASE_ADDR;
    const label =
      kind === 'unsorted'
        ? 'unsorted_bin'
        : kind === 'small'
          ? `smallbin[0x${sizeClass.toString(16)}]`
          : 'largebin[0x400+]';
    found = {
      id,
      kind,
      label,
      sizeClass,
      addr,
      fdAddr: addr,
      bkAddr: addr,
    };
    sentinels.push(found);
  }
  return found;
}

export function buildSnapshots(
  instructions: HeapInstruction[],
  protectionEnabled: boolean,
  disableTcache = false
): HeapSnapshot[] {
  const snapshots: HeapSnapshot[] = [createInitialSnapshot(disableTcache)];

  for (let i = 0; i < instructions.length; i++) {
    const prev = snapshots[snapshots.length - 1];
    const stepIndex = i + 1;

    if (prev.error !== null) {
      snapshots.push({
        ...prev,
        stepIndex,
        chunks: cloneChunks(prev.chunks),
        vars: prev.vars.map((v) => ({ ...v })),
        tcacheBins: cloneTcacheBins(prev.tcacheBins),
        fastbins: cloneFastbins(prev.fastbins),
        sentinels: cloneSentinels(prev.sentinels),
        topChunk: { ...prev.topChunk },
        target: { ...prev.target },
        touchedNodeIds: [],
      });
      continue;
    }

    const inst = instructions[i];
    const chunks = cloneChunks(prev.chunks);
    const vars = prev.vars.map((v) => ({ ...v }));
    const tcacheBins = cloneTcacheBins(prev.tcacheBins);
    const fastbins = cloneFastbins(prev.fastbins);
    const sentinels = cloneSentinels(prev.sentinels);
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
    const findChunkByAddr = (addr: bigint) =>
      chunks.find((c) => c.addr === addr);

    const unlinkFromDoublyBin = (chunk: SimChunk) => {
      const sent = sentinels.find((s) => s.addr === chunk.fdTargetAddr)
        ?? sentinels.find((s) => s.addr === chunk.bkTargetAddr)
        ?? sentinels.find((s) => {
          if (chunk.binKind === 'unsorted') return s.kind === 'unsorted';
          if (chunk.binKind === 'small')
            return s.kind === 'small' && s.sizeClass === chunk.size;
          if (chunk.binKind === 'large') return s.kind === 'large';
          return false;
        });

      const fdAddr = chunk.fdTargetAddr;
      const bkAddr = chunk.bkTargetAddr;

      if (sent) {
        touched.add(sent.id);
        if (fdAddr === sent.addr && bkAddr === sent.addr) {
          sent.fdAddr = sent.addr;
          sent.bkAddr = sent.addr;
        } else {
          if (bkAddr === sent.addr) {
            sent.fdAddr = fdAddr;
          } else {
            const bkChunk = findChunkByAddr(bkAddr);
            if (bkChunk) bkChunk.fdTargetAddr = fdAddr;
          }
          if (fdAddr === sent.addr) {
            sent.bkAddr = bkAddr;
          } else {
            const fdChunk = findChunkByAddr(fdAddr);
            if (fdChunk) fdChunk.bkTargetAddr = bkAddr;
          }
        }
      }

      // Maintain largebin nextsize links if unlinking from largebin
      if (chunk.binKind === 'large') {
        const nextSz = findChunkByAddr(chunk.fdNextSizeAddr);
        const prevSz = findChunkByAddr(chunk.bkNextSizeAddr);
        if (nextSz && nextSz.id !== chunk.id) {
          nextSz.bkNextSizeAddr =
            prevSz && prevSz.id !== chunk.id ? prevSz.addr : nextSz.addr;
        }
        if (prevSz && prevSz.id !== chunk.id) {
          prevSz.fdNextSizeAddr =
            nextSz && nextSz.id !== chunk.id ? nextSz.addr : prevSz.addr;
        }
      }

      chunk.fdTargetAddr = 0n;
      chunk.bkTargetAddr = 0n;
      chunk.fdNextSizeAddr = 0n;
      chunk.bkNextSizeAddr = 0n;
      chunk.binKind = 'none';
    };

    const insertHeadIntoSentinel = (
      sent: SimBinSentinel,
      chunk: SimChunk,
      binKind: 'unsorted' | 'small'
    ) => {
      touched.add(sent.id);
      chunk.state = 'FREE';
      chunk.binKind = binKind;
      chunk.key = 0n;
      chunk.fdRawOverride = null;
      chunk.fdNextSizeAddr = 0n;
      chunk.bkNextSizeAddr = 0n;

      if (sent.fdAddr === sent.addr) {
        sent.fdAddr = chunk.addr;
        sent.bkAddr = chunk.addr;
        chunk.fdTargetAddr = sent.addr;
        chunk.bkTargetAddr = sent.addr;
      } else {
        const oldFirst = findChunkByAddr(sent.fdAddr);
        chunk.fdTargetAddr = sent.fdAddr;
        chunk.bkTargetAddr = sent.addr;
        sent.fdAddr = chunk.addr;
        if (oldFirst) {
          oldFirst.bkTargetAddr = chunk.addr;
        }
      }
    };

    const insertIntoLargeBin = (chunk: SimChunk) => {
      const sent = getOrCreateSentinel(sentinels, 'large', 0x400);
      touched.add(sent.id);
      chunk.state = 'FREE';
      chunk.binKind = 'large';
      chunk.key = 0n;
      chunk.fdRawOverride = null;

      // Collect existing chunks in largebin
      const existing: SimChunk[] = [];
      let curAddr = sent.fdAddr;
      let guard = 0;
      while (curAddr !== sent.addr && guard < 32) {
        const c = findChunkByAddr(curAddr);
        if (!c) break;
        existing.push(c);
        curAddr = c.fdTargetAddr;
        guard++;
      }

      existing.push(chunk);
      // Large bin sorts descending by size (largest at head)
      existing.sort((a, b) => b.size - a.size);

      for (let idx = 0; idx < existing.length; idx++) {
        const curr = existing[idx];
        const prevC = idx > 0 ? existing[idx - 1] : null;
        const nextC = idx < existing.length - 1 ? existing[idx + 1] : null;
        curr.fdTargetAddr = nextC ? nextC.addr : sent.addr;
        curr.bkTargetAddr = prevC ? prevC.addr : sent.addr;
        // Link nextsize chain (circular across distinct sizes)
        curr.fdNextSizeAddr = nextC ? nextC.addr : existing[0].addr;
        curr.bkNextSizeAddr = prevC
          ? prevC.addr
          : existing[existing.length - 1].addr;
      }

      sent.fdAddr = existing[0].addr;
      sent.bkAddr = existing[existing.length - 1].addr;
    };

    const sortUnsortedIntoBins = () => {
      const unsorted = sentinels.find((s) => s.kind === 'unsorted');
      if (!unsorted || unsorted.fdAddr === unsorted.addr) return;

      const toSort: SimChunk[] = [];
      let cur = unsorted.bkAddr;
      let guard = 0;
      while (cur !== unsorted.addr && guard < 32) {
        const c = findChunkByAddr(cur);
        if (!c) break;
        toSort.push(c);
        cur = c.bkTargetAddr;
        guard++;
      }

      for (const c of toSort) {
        unlinkFromDoublyBin(c);
        touched.add(c.id);
        if (c.size < 0x400) {
          const sb = getOrCreateSentinel(sentinels, 'small', c.size);
          insertHeadIntoSentinel(sb, c, 'small');
        } else {
          insertIntoLargeBin(c);
        }
      }
    };

    if (inst.kind === 'malloc') {
      const csize = reqToChunkSize(inst.reqSize);
      touched.add(NODE_IDS.ptrVar(inst.varName));

      const tbin = !disableTcache ? tcacheBins[csize] : undefined;
      const canPopTcache =
        !disableTcache &&
        tbin !== undefined &&
        (protectionEnabled
          ? tbin.count > 0 && tbin.headAddr !== 0n
          : tbin.headAddr !== 0n);

      const fbin = fastbins[csize];
      const canPopFastbin = fbin !== undefined && fbin.headAddr !== 0n;

      if (canPopTcache && tbin) {
        touched.add(NODE_IDS.tcacheBin(csize));
        const headMem = tbin.headAddr;

        if (headMem === target.addr) {
          tbin.headAddr = 0n;
          tbin.count = Math.max(0, tbin.count - 1);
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
              tbin.headAddr = nextMem;
              tbin.count = Math.max(0, tbin.count - 1);
              chunk.state = 'IN-USE';
              chunk.binKind = 'none';
              chunk.visualTag = 'reused';
              chunk.key = 0n;
              chunk.fdTargetAddr = 0n;
              chunk.fdRawOverride = null;
              setVar(inst.varName, chunk.memAddr);
              touched.add(chunk.id);
              if (nextMem === target.addr) touched.add(target.id);
            }
          } else {
            error = {
              stepIndex,
              message: `SIGSEGV: malloc() dereferenced invalid tcache entry ${toHex(headMem)}`,
            };
          }
        }
      } else if (canPopFastbin && fbin) {
        touched.add(NODE_IDS.fastBin(csize));
        const chunk = findChunkByAddr(fbin.headAddr);
        if (chunk) {
          fbin.headAddr = chunk.fdTargetAddr;
          fbin.count = Math.max(0, fbin.count - 1);
          chunk.state = 'IN-USE';
          chunk.binKind = 'none';
          chunk.visualTag = 'reused';
          chunk.fdTargetAddr = 0n;
          setVar(inst.varName, chunk.memAddr);
          touched.add(chunk.id);
        }
      } else {
        let allocated = false;

        // 3. Check exact Small Bin (< 0x400)
        if (csize < 0x400) {
          const sb = sentinels.find(
            (s) => s.kind === 'small' && s.sizeClass === csize
          );
          if (sb && sb.bkAddr !== sb.addr) {
            const victim = findChunkByAddr(sb.bkAddr);
            if (victim) {
              unlinkFromDoublyBin(victim);
              victim.state = 'IN-USE';
              victim.visualTag = 'reused';
              setVar(inst.varName, victim.memAddr);
              touched.add(victim.id);
              allocated = true;
            }
          }
        }

        // 4. Scan Unsorted Bin (FIFO from bk)
        if (!allocated) {
          const unsorted = sentinels.find((s) => s.kind === 'unsorted');
          if (unsorted && unsorted.bkAddr !== unsorted.addr) {
            const candidates: SimChunk[] = [];
            let cur = unsorted.bkAddr;
            let guard = 0;
            while (cur !== unsorted.addr && guard < 32) {
              const c = findChunkByAddr(cur);
              if (!c) break;
              candidates.push(c);
              cur = c.bkTargetAddr;
              guard++;
            }

            for (const cand of candidates) {
              unlinkFromDoublyBin(cand);
              touched.add(cand.id);

              if (cand.size === csize) {
                cand.state = 'IN-USE';
                cand.visualTag = 'reused';
                setVar(inst.varName, cand.memAddr);
                allocated = true;
                break;
              }

              // Remainder / exact-fit in unsorted when large enough and single or >= csize
              if (cand.size > csize) {
                const rem = cand.size - csize;
                if (rem >= 0x20) {
                  // Split into returned chunk + remainder chunk in unsorted_bin
                  const remAddr = cand.addr + BigInt(csize);
                  const remChunk: SimChunk = {
                    id: NODE_IDS.chunk(remAddr),
                    addr: remAddr,
                    memAddr: remAddr + 0x10n,
                    size: rem,
                    prevSize: 0n,
                    prevInUse: 1,
                    state: 'FREE',
                    binKind: 'unsorted',
                    visualTag: 'split',
                    dataValue: 0n,
                    fdTargetAddr: 0n,
                    bkTargetAddr: 0n,
                    fdNextSizeAddr: 0n,
                    bkNextSizeAddr: 0n,
                    fdRawOverride: null,
                    key: 0n,
                  };
                  cand.size = csize;
                  cand.state = 'IN-USE';
                  cand.visualTag = 'reused';
                  chunks.push(remChunk);
                  insertHeadIntoSentinel(unsorted, remChunk, 'unsorted');
                  touched.add(remChunk.id);
                  setVar(inst.varName, cand.memAddr);
                  allocated = true;
                  break;
                } else {
                  cand.state = 'IN-USE';
                  cand.visualTag = 'reused';
                  setVar(inst.varName, cand.memAddr);
                  allocated = true;
                  break;
                }
              }

              // Otherwise sort into smallbin or largebin
              if (cand.size < 0x400) {
                const sb = getOrCreateSentinel(sentinels, 'small', cand.size);
                insertHeadIntoSentinel(sb, cand, 'small');
              } else {
                insertIntoLargeBin(cand);
              }
            }
          }
        }

        // 5. Check Large Bin (>= 0x400)
        if (!allocated && csize >= 0x400) {
          const lb = sentinels.find((s) => s.kind === 'large');
          if (lb && lb.fdAddr !== lb.addr) {
            // Find smallest chunk in largebin with size >= csize
            let best: SimChunk | null = null;
            let cur = lb.bkAddr;
            let guard = 0;
            while (cur !== lb.addr && guard < 32) {
              const c = findChunkByAddr(cur);
              if (!c) break;
              if (c.size >= csize) {
                best = c;
                break;
              }
              cur = c.bkTargetAddr;
              guard++;
            }

            if (best) {
              unlinkFromDoublyBin(best);
              touched.add(best.id);
              const rem = best.size - csize;
              if (rem >= 0x20) {
                const remAddr = best.addr + BigInt(csize);
                const remChunk: SimChunk = {
                  id: NODE_IDS.chunk(remAddr),
                  addr: remAddr,
                  memAddr: remAddr + 0x10n,
                  size: rem,
                  prevSize: 0n,
                  prevInUse: 1,
                  state: 'FREE',
                  binKind: 'unsorted',
                  visualTag: 'split',
                  dataValue: 0n,
                  fdTargetAddr: 0n,
                  bkTargetAddr: 0n,
                  fdNextSizeAddr: 0n,
                  bkNextSizeAddr: 0n,
                  fdRawOverride: null,
                  key: 0n,
                };
                best.size = csize;
                chunks.push(remChunk);
                const unsorted = getOrCreateSentinel(sentinels, 'unsorted', 0);
                insertHeadIntoSentinel(unsorted, remChunk, 'unsorted');
                touched.add(remChunk.id);
              }
              best.state = 'IN-USE';
              best.visualTag = 'reused';
              setVar(inst.varName, best.memAddr);
              allocated = true;
            }
          }
        }

        // 6. Fallback: Carve from Top Chunk
        if (!allocated) {
          // If unsorted had chunks and we couldn't satisfy, they were already sorted above.
          sortUnsortedIntoBins();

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
            binKind: 'none',
            dataValue: 0n,
            fdTargetAddr: 0n,
            bkTargetAddr: 0n,
            fdNextSizeAddr: 0n,
            bkNextSizeAddr: 0n,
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
      }
    } else if (inst.kind === 'free') {
      const ptr = findVar(inst.varName);
      touched.add(NODE_IDS.ptrVar(inst.varName));

      if (ptr) {
        const chunk = findChunkByMem(ptr.addr);
        if (chunk) {
          touched.add(chunk.id);

          // Mark pointers referencing this chunk as dangling
          for (const v of vars) {
            if (v.addr === chunk.memAddr) {
              v.dangling = true;
            }
          }

          if (
            !disableTcache &&
            chunk.size <= 0x410 &&
            ((tcacheBins[chunk.size]?.count ?? 0) < 7 ||
              (protectionEnabled && chunk.key === TCACHE_STRUCT_KEY))
          ) {
            if (!tcacheBins[chunk.size]) {
              tcacheBins[chunk.size] = {
                chunkSize: chunk.size,
                entries: [],
                headAddr: 0n,
                count: 0,
              };
            }
            const tbin = tcacheBins[chunk.size];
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
              const prevHead = tbin.headAddr;
              chunk.state = 'FREE';
              chunk.binKind = 'tcache';
              chunk.fdTargetAddr = prevHead;
              chunk.fdRawOverride = null;
              chunk.key = TCACHE_STRUCT_KEY;
              tbin.headAddr = chunk.memAddr;
              tbin.count += 1;
            }
          } else if (chunk.size <= 0x80) {
            // Fastbin path (tcache full or disabled)
            if (!fastbins[chunk.size]) {
              fastbins[chunk.size] = {
                chunkSize: chunk.size,
                headAddr: 0n,
                count: 0,
              };
            }
            const fbin = fastbins[chunk.size];
            touched.add(NODE_IDS.fastBin(chunk.size));

            if (protectionEnabled && fbin.headAddr === chunk.addr) {
              error = {
                stepIndex,
                message: 'SIGABRT: free(): double free detected in fastbin',
              };
            } else {
              chunk.state = 'FREE';
              chunk.binKind = 'fastbin';
              chunk.key = 0n;
              chunk.fdTargetAddr = fbin.headAddr;
              chunk.fdRawOverride = null;
              fbin.headAddr = chunk.addr;
              fbin.count += 1;
            }
          } else {
            // Unsorted bin path with backward & forward coalescing
            const sorted = [...chunks].sort((a, b) =>
              a.addr < b.addr ? -1 : a.addr > b.addr ? 1 : 0
            );
            const pos = sorted.findIndex((c) => c.id === chunk.id);
            const prevChunk = pos > 0 ? sorted[pos - 1] : null;
            const nextChunk = pos >= 0 && pos < sorted.length - 1 ? sorted[pos + 1] : null;

            let targetChunk = chunk;
            let didCoalesce = false;

            if (
              prevChunk &&
              prevChunk.state === 'FREE' &&
              prevChunk.binKind !== 'tcache' &&
              prevChunk.binKind !== 'fastbin'
            ) {
              unlinkFromDoublyBin(prevChunk);
              prevChunk.size += targetChunk.size;
              // Remove targetChunk from chunks list
              const rmIdx = chunks.findIndex((c) => c.id === targetChunk.id);
              if (rmIdx !== -1) chunks.splice(rmIdx, 1);
              targetChunk = prevChunk;
              didCoalesce = true;
            }

            if (
              nextChunk &&
              nextChunk.state === 'FREE' &&
              nextChunk.binKind !== 'tcache' &&
              nextChunk.binKind !== 'fastbin'
            ) {
              unlinkFromDoublyBin(nextChunk);
              targetChunk.size += nextChunk.size;
              const rmIdx = chunks.findIndex((c) => c.id === nextChunk.id);
              if (rmIdx !== -1) chunks.splice(rmIdx, 1);
              didCoalesce = true;
            }

            if (didCoalesce) {
              targetChunk.visualTag = 'coalesced';
              touched.add(targetChunk.id);
            }

            const unsorted = getOrCreateSentinel(sentinels, 'unsorted', 0);
            insertHeadIntoSentinel(unsorted, targetChunk, 'unsorted');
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

    syncPhysicalMetadata(chunks, topChunk);

    snapshots.push({
      stepIndex,
      tcacheDisabled: disableTcache,
      chunks,
      vars,
      tcacheBins,
      fastbins,
      sentinels,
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
  const displayWords = Math.min(8, chunk.size / 8);
  const words: MemoryWord[] = [];
  const sizeWithFlags = BigInt(chunk.size) | BigInt(chunk.prevInUse);

  for (let w = 0; w < displayWords; w++) {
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
        if (chunk.binKind === 'tcache') {
          words.push({
            offsetHex,
            valueHex: toHex(chunk.key, 16),
            tag: 'key',
          });
        } else if (
          chunk.binKind === 'unsorted' ||
          chunk.binKind === 'small' ||
          chunk.binKind === 'large'
        ) {
          words.push({
            offsetHex,
            valueHex: toHex(chunk.bkTargetAddr, 16),
            tag: 'bk',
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
    } else if (w === 4 && chunk.state === 'FREE' && chunk.binKind === 'large') {
      words.push({
        offsetHex,
        valueHex: toHex(chunk.fdNextSizeAddr, 16),
        tag: 'nextsize',
      });
    } else if (w === 5 && chunk.state === 'FREE' && chunk.binKind === 'large') {
      words.push({
        offsetHex,
        valueHex: toHex(chunk.bkNextSizeAddr, 16),
        tag: 'nextsize',
      });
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
  const chunkByAddr = new Map<bigint, SimChunk>();
  for (const c of snapshot.chunks) {
    chunkByMem.set(c.memAddr, c);
    chunkByAddr.set(c.addr, c);
  }

  const sentinelByAddr = new Map<bigint, SimBinSentinel>();
  for (const s of snapshot.sentinels) {
    sentinelByAddr.set(s.addr, s);
  }

  const resolveMemTarget = (
    memAddr: bigint
  ): { nodeId: string; targetHandle: string } | null => {
    if (memAddr === 0n) return null;
    if (memAddr === snapshot.target.addr) {
      return { nodeId: snapshot.target.id, targetHandle: HANDLE_IDS.targetIn };
    }
    const c = chunkByMem.get(memAddr);
    if (c) {
      return { nodeId: c.id, targetHandle: HANDLE_IDS.memIn };
    }
    return null;
  };

  const resolveHeaderTarget = (
    addr: bigint,
    preferRight = false
  ): { nodeId: string; targetHandle: string } | null => {
    if (addr === 0n) return null;
    const sent = sentinelByAddr.get(addr);
    if (sent) {
      return { nodeId: sent.id, targetHandle: HANDLE_IDS.sentinelIn };
    }
    const c = chunkByAddr.get(addr);
    if (c) {
      return {
        nodeId: c.id,
        targetHandle: preferRight ? HANDLE_IDS.chunkRightIn : HANDLE_IDS.chunkIn,
      };
    }
    return null;
  };

  // 1. Tcache bin head nodes
  if (!snapshot.tcacheDisabled) {
    const tSizes = new Set<number>([0x20]);
    for (const c of snapshot.chunks) {
      if (c.size <= 0x410 && c.binKind === 'tcache') tSizes.add(c.size);
    }
    for (const [szStr, bin] of Object.entries(snapshot.tcacheBins)) {
      if (bin.count > 0 || bin.headAddr !== 0n) tSizes.add(Number(szStr));
    }

    for (const sz of Array.from(tSizes).sort((a, b) => a - b)) {
      const bin = snapshot.tcacheBins[sz] ?? {
        chunkSize: sz,
        entries: [],
        headAddr: 0n,
        count: 0,
      };
      const binNodeId = NODE_IDS.tcacheBin(sz);
      const resolved = resolveMemTarget(bin.headAddr);

      nodes.push({
        id: binNodeId,
        type: 'pointerNode',
        position: { x: 0, y: 0 },
        data: {
          variant: 'tcache',
          label: `tcache[0x${sz.toString(16)}]`,
          subLabel: bin.headAddr === 0n ? 'NULL' : toHex(bin.headAddr),
          count: bin.count,
          maxCount: 7,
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
  }

  // 2. Fastbin head nodes
  for (const [szStr, fbin] of Object.entries(snapshot.fastbins)) {
    const sz = Number(szStr);
    const fNodeId = NODE_IDS.fastBin(sz);
    const resolved = resolveHeaderTarget(fbin.headAddr, false);

    nodes.push({
      id: fNodeId,
      type: 'pointerNode',
      position: { x: 0, y: 0 },
      data: {
        variant: 'fastbin',
        label: `fastbin[0x${sz.toString(16)}]`,
        subLabel: fbin.headAddr === 0n ? 'NULL' : toHex(fbin.headAddr),
        count: fbin.count,
        isDangling: false,
        isHijackPtr: false,
        hasTarget: resolved !== null,
      },
    });

    if (resolved) {
      edges.push({
        id: `edge-${fNodeId}-to-${resolved.nodeId}`,
        source: fNodeId,
        sourceHandle: HANDLE_IDS.ptrOut,
        target: resolved.nodeId,
        targetHandle: resolved.targetHandle,
        type: 'pointerEdge',
        animated: true,
        data: {
          edgeKind: 'fastbin',
        },
      });
    }
  }

  // 3. Bin Sentinel nodes (unsorted_bin, smallbin, largebin)
  for (const sent of snapshot.sentinels) {
    const isEmpty = sent.fdAddr === sent.addr;
    nodes.push({
      id: sent.id,
      type: 'sentinelNode',
      position: { x: 0, y: 0 },
      data: {
        kind: sent.kind,
        label: sent.label,
        addrHex: toHex(sent.addr),
        fdHex: toHex(sent.fdAddr),
        bkHex: toHex(sent.bkAddr),
        isEmpty,
      },
    });

    if (!isEmpty) {
      const fdTarget = resolveHeaderTarget(sent.fdAddr, false);
      if (fdTarget) {
        edges.push({
          id: `edge-${sent.id}-fd-to-${fdTarget.nodeId}`,
          source: sent.id,
          sourceHandle: HANDLE_IDS.sentinelFdOut,
          target: fdTarget.nodeId,
          targetHandle: fdTarget.targetHandle,
          type: 'pointerEdge',
          animated: true,
          data: { edgeKind: 'fd-normal' },
        });
      }
      if (sent.bkAddr !== sent.fdAddr) {
        const bkTarget = resolveHeaderTarget(sent.bkAddr, false);
        if (bkTarget) {
          edges.push({
            id: `edge-${sent.id}-bk-to-${bkTarget.nodeId}`,
            source: sent.id,
            sourceHandle: HANDLE_IDS.sentinelBkOut,
            target: bkTarget.nodeId,
            targetHandle: bkTarget.targetHandle,
            type: 'pointerEdge',
            animated: true,
            data: { edgeKind: 'bk-normal' },
          });
        }
      }
    }
  }

  // 4. C Pointer variable nodes
  for (const v of snapshot.vars) {
    const ptrNodeId = NODE_IDS.ptrVar(v.name);
    const resolved = resolveMemTarget(v.addr);
    const targetChunk = chunkByMem.get(v.addr);
    const isDangling =
      v.dangling || (targetChunk ? targetChunk.state === 'FREE' : false);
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
          : targetChunk?.visualTag === 'reused'
            ? 'coalesce-reuse'
            : 'var-active';
      edges.push({
        id: `edge-${ptrNodeId}-to-${resolved.nodeId}`,
        source: ptrNodeId,
        sourceHandle: HANDLE_IDS.ptrOut,
        target: resolved.nodeId,
        targetHandle: resolved.targetHandle,
        type: 'pointerEdge',
        animated: isDangling || isHijackPtr,
        data: { edgeKind },
      });
    }
  }

  // 5. Heap Chunk nodes
  for (const c of snapshot.chunks) {
    const sizeWithFlags = BigInt(c.size) | BigInt(c.prevInUse);
    let fdStoredWord = 0n;
    if (c.state === 'FREE') {
      if (c.fdRawOverride !== null) {
        fdStoredWord = c.fdRawOverride;
      } else if (protectionEnabled && c.binKind === 'tcache') {
        fdStoredWord = safeLinkEncode(c.memAddr, c.fdTargetAddr);
      } else if (protectionEnabled && c.binKind === 'fastbin') {
        fdStoredWord = safeLinkEncode(c.memAddr, c.fdTargetAddr);
      } else {
        fdStoredWord = c.fdTargetAddr;
      }
    }

    const isDoubly =
      c.state === 'FREE' &&
      (c.binKind === 'unsorted' ||
        c.binKind === 'small' ||
        c.binKind === 'large');

    const resolvedFd =
      c.state === 'FREE' && c.fdRawOverride === null
        ? c.binKind === 'tcache'
          ? resolveMemTarget(c.fdTargetAddr)
          : resolveHeaderTarget(c.fdTargetAddr, false)
        : null;

    const resolvedBk = isDoubly
      ? resolveHeaderTarget(c.bkTargetAddr, true)
      : null;

    const resolvedNextSize =
      c.state === 'FREE' &&
      c.binKind === 'large' &&
      c.fdNextSizeAddr !== 0n &&
      c.fdNextSizeAddr !== c.addr
        ? resolveHeaderTarget(c.fdNextSizeAddr, false)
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
        binKind: c.binKind,
        visualTag: c.visualTag,
        dataHex: toHex(c.dataValue),
        fdDisplayHex: fdStoredWord === 0n ? '0x0 (NULL)' : toHex(fdStoredWord),
        bkDisplayHex: c.bkTargetAddr === 0n ? '0x0' : toHex(c.bkTargetAddr),
        fdNextSizeHex:
          c.fdNextSizeAddr === 0n ? '0x0' : toHex(c.fdNextSizeAddr),
        bkNextSizeHex:
          c.bkNextSizeAddr === 0n ? '0x0' : toHex(c.bkNextSizeAddr),
        showBk: isDoubly,
        showNextSize: c.state === 'FREE' && c.binKind === 'large',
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
          edgeKind: isFdPoisoned
            ? 'fd-poison'
            : c.binKind === 'fastbin'
              ? 'fastbin'
              : 'fd-normal',
        },
      });
    }

    if (isDoubly && resolvedBk) {
      edges.push({
        id: `edge-${c.id}-bk-to-${resolvedBk.nodeId}`,
        source: c.id,
        sourceHandle: HANDLE_IDS.bkOut,
        target: resolvedBk.nodeId,
        targetHandle: resolvedBk.targetHandle,
        type: 'pointerEdge',
        animated: true,
        data: {
          edgeKind: 'bk-normal',
        },
      });
    }

    if (resolvedNextSize) {
      edges.push({
        id: `edge-${c.id}-nextsize-to-${resolvedNextSize.nodeId}`,
        source: c.id,
        sourceHandle: HANDLE_IDS.nextSizeOut,
        target: resolvedNextSize.nodeId,
        targetHandle: resolvedNextSize.targetHandle,
        type: 'pointerEdge',
        animated: true,
        data: {
          edgeKind: 'large-nextsize',
        },
      });
    }
  }

  // 6. External stack_target node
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

  // 7. Top Chunk node
  const topSizeWithFlags =
    snapshot.topChunk.size | BigInt(snapshot.topChunk.prevInUse);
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
