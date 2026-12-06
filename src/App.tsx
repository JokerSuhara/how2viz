import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { CodePanel } from './components/CodePanel';
import { HeapCanvas } from './components/HeapCanvas';
import { PRESET_SCENARIOS } from './engine/presets';
import { buildSnapshots } from './engine/simulator';
import type { EditMode, HeapInstruction, ReqSize } from './types/heap';

const PAYLOAD_POOL = [
  '0x4141414141414141',
  '0x4242424242424242',
  '0xdeadbeefcafebabe',
  '0xcafebabedeadbeef',
];

export default function App() {
  const initialPreset = PRESET_SCENARIOS[0];
  const [activePresetId, setActivePresetId] = useState<string | null>(
    initialPreset.id
  );
  const [instructions, setInstructions] = useState<HeapInstruction[]>(() =>
    initialPreset.instructions.map((i) => ({ ...i }))
  );
  const [currentStep, setCurrentStep] = useState<number>(
    initialPreset.instructions.length
  );
  const [protectionEnabled, setProtectionEnabled] = useState<boolean>(false);
  const [hoveredStep, setHoveredStep] = useState<number | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [layoutVersion, setLayoutVersion] = useState<number>(1);

  const uidCounterRef = useRef<number>(100);
  const writeCounterRef = useRef<number>(0);

  const disableTcache = useMemo(() => {
    if (!activePresetId) return false;
    return Boolean(
      PRESET_SCENARIOS.find((p) => p.id === activePresetId)?.disableTcache
    );
  }, [activePresetId]);

  const snapshots = useMemo(
    () => buildSnapshots(instructions, protectionEnabled, disableTcache),
    [instructions, protectionEnabled, disableTcache]
  );

  const clampedStep = Math.min(currentStep, snapshots.length - 1);
  const activeSnapshot = snapshots[clampedStep] ?? snapshots[0];

  // Collect all pointer variable names seen up to currentStep (retaining freed vars for Double Free / UAF)
  const availableVars = useMemo(() => {
    const seen: string[] = [];
    for (let i = 0; i < clampedStep; i++) {
      const inst = instructions[i];
      if (inst && inst.kind === 'malloc' && !seen.includes(inst.varName)) {
        seen.push(inst.varName);
      }
    }
    return seen;
  }, [instructions, clampedStep]);

  // Bidirectional highlight set for canvas nodes
  const highlightedNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (hoveredNodeId) {
      set.add(hoveredNodeId);
    }
    if (hoveredStep !== null && snapshots[hoveredStep]) {
      for (const id of snapshots[hoveredStep].touchedNodeIds) {
        set.add(id);
      }
    }
    return set;
  }, [hoveredNodeId, hoveredStep, snapshots]);

  const bumpLayout = useCallback(() => {
    setLayoutVersion((v) => v + 1);
  }, []);

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      const found = PRESET_SCENARIOS.find((p) => p.id === presetId);
      if (!found) return;
      const cloned = found.instructions.map((inst) => ({ ...inst }));
      setActivePresetId(found.id);
      setInstructions(cloned);
      setCurrentStep(cloned.length);
      setHoveredStep(null);
      setHoveredNodeId(null);
      bumpLayout();
    },
    [bumpLayout]
  );

  const handleSelectStep = useCallback(
    (step: number) => {
      const target = Math.max(0, Math.min(step, instructions.length));
      setCurrentStep(target);
      bumpLayout();
    },
    [instructions.length, bumpLayout]
  );

  const handleDeleteInstruction = useCallback(
    (instIndex: number) => {
      setActivePresetId(null);
      setInstructions((prev) => {
        const next = prev.filter((_, i) => i !== instIndex);
        setCurrentStep((curr) => {
          if (curr > instIndex) return Math.max(0, curr - 1);
          return Math.min(curr, next.length);
        });
        return next;
      });
      setHoveredStep(null);
      bumpLayout();
    },
    [bumpLayout]
  );

  const nextVarName = useCallback((list: HeapInstruction[]) => {
    let maxIdx = 0;
    for (const inst of list) {
      if (inst.kind === 'malloc') {
        const m = /^p(\d+)$/.exec(inst.varName);
        if (m) {
          const num = Number(m[1]);
          if (num > maxIdx) maxIdx = num;
        }
      }
    }
    return `p${maxIdx + 1}`;
  }, []);

  const insertInstructionAfterCurrent = useCallback(
    (makeInst: (existing: HeapInstruction[], id: string) => HeapInstruction) => {
      uidCounterRef.current += 1;
      const newId = `dyn-${uidCounterRef.current}`;
      setActivePresetId(null);
      setInstructions((prev) => {
        const insertPos = Math.min(clampedStep, prev.length);
        const inst = makeInst(prev, newId);
        const next = [...prev];
        next.splice(insertPos, 0, inst);
        setCurrentStep(insertPos + 1);
        return next;
      });
      bumpLayout();
    },
    [clampedStep, bumpLayout]
  );

  const handleAddMalloc = useCallback(
    (reqSize: ReqSize) => {
      insertInstructionAfterCurrent((existing, id) => ({
        id,
        kind: 'malloc',
        varName: nextVarName(existing),
        reqSize,
      }));
    },
    [insertInstructionAfterCurrent, nextVarName]
  );

  const handleAddFree = useCallback(
    (varName: string) => {
      insertInstructionAfterCurrent((_existing, id) => ({
        id,
        kind: 'free',
        varName,
      }));
    },
    [insertInstructionAfterCurrent]
  );

  const handleAddEdit = useCallback(
    (varName: string, mode: EditMode) => {
      let hexValue: string | undefined;
      if (mode === 'write_data') {
        hexValue =
          PAYLOAD_POOL[writeCounterRef.current % PAYLOAD_POOL.length];
        writeCounterRef.current += 1;
      }
      insertInstructionAfterCurrent((_existing, id) => ({
        id,
        kind: 'edit',
        varName,
        mode,
        hexValue,
      }));
    },
    [insertInstructionAfterCurrent]
  );

  // Keyboard Left / Right arrow time travel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentStep((curr) => {
          const next = Math.max(0, curr - 1);
          if (next !== curr) bumpLayout();
          return next;
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentStep((curr) => {
          const next = Math.min(instructions.length, curr + 1);
          if (next !== curr) bumpLayout();
          return next;
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [instructions.length, bumpLayout]);

  return (
    <div className="app-shell">
      <CodePanel
        activePresetId={activePresetId}
        instructions={instructions}
        snapshots={snapshots}
        currentStep={clampedStep}
        protectionEnabled={protectionEnabled}
        hoveredNodeId={hoveredNodeId}
        availableVars={availableVars}
        onSelectPreset={handleSelectPreset}
        onSelectStep={handleSelectStep}
        onDeleteInstruction={handleDeleteInstruction}
        onHoverStep={setHoveredStep}
        onAddMalloc={handleAddMalloc}
        onAddFree={handleAddFree}
        onAddEdit={handleAddEdit}
      />
      <ReactFlowProvider>
        <HeapCanvas
          snapshot={activeSnapshot}
          layoutVersion={layoutVersion}
          protectionEnabled={protectionEnabled}
          highlightedNodeIds={highlightedNodeIds}
          onToggleProtection={() => setProtectionEnabled((p) => !p)}
          onHoverNode={setHoveredNodeId}
        />
      </ReactFlowProvider>
    </div>
  );
}
