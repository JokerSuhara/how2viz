import { useState } from 'react';
import { formatInstructionCode } from '../engine/simulator';
import { PRESET_SCENARIOS } from '../engine/presets';
import type {
  EditMode,
  HeapInstruction,
  HeapSnapshot,
  ReqSize,
} from '../types/heap';

interface CodePanelProps {
  activePresetId: string | null;
  instructions: HeapInstruction[];
  snapshots: HeapSnapshot[];
  currentStep: number;
  protectionEnabled: boolean;
  hoveredNodeId: string | null;
  availableVars: string[];
  onSelectPreset: (presetId: string) => void;
  onSelectStep: (step: number) => void;
  onDeleteInstruction: (instIndex: number) => void;
  onHoverStep: (step: number | null) => void;
  onAddMalloc: (reqSize: ReqSize) => void;
  onAddFree: (varName: string) => void;
  onAddEdit: (varName: string, mode: EditMode) => void;
}

export function CodePanel({
  activePresetId,
  instructions,
  snapshots,
  currentStep,
  protectionEnabled,
  hoveredNodeId,
  availableVars,
  onSelectPreset,
  onSelectStep,
  onDeleteInstruction,
  onHoverStep,
  onAddMalloc,
  onAddFree,
  onAddEdit,
}: CodePanelProps) {
  const [mallocSize, setMallocSize] = useState<ReqSize>(0x18);
  const [freeVar, setFreeVar] = useState<string>('');
  const [editVar, setEditVar] = useState<string>('');
  const [editMode, setEditMode] = useState<EditMode>('fd_target');

  const resolvedFreeVar =
    availableVars.includes(freeVar) ? freeVar : (availableVars[0] ?? '');
  const resolvedEditVar =
    availableVars.includes(editVar) ? editVar : (availableVars[0] ?? '');

  // Determine fatal error step index if any
  const firstErrorStep =
    snapshots.find((s) => s.error !== null)?.error?.stepIndex ?? null;

  return (
    <aside className="code-panel">
      {/* 1. Top Preset Bar */}
      <div className="preset-bar">
        {PRESET_SCENARIOS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`preset-btn ${
              activePresetId === preset.id ? 'active' : ''
            }`}
            onClick={() => onSelectPreset(preset.id)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* 2. Middle C Code Timeline */}
      <div
        className="code-list"
        role="listbox"
        aria-label="C Code Timeline"
        onMouseLeave={() => onHoverStep(null)}
      >
        {/* Step 0: Initial Heap State */}
        <div
          className="code-line-hit"
          onClick={() => onSelectStep(0)}
          onMouseEnter={() => onHoverStep(0)}
        >
          <div
            className={`code-line init-line ${
              currentStep === 0 ? 'is-current' : ''
            }`}
          >
            <span className="line-gutter">
              <span className="step-dot" />
              <span className="mono line-num">00</span>
            </span>
            <code className="mono line-code comment-code">
              /* heap init (top = 0x5555555592a0) */
            </code>
          </div>
        </div>

        {instructions.map((inst, idx) => {
          const stepNum = idx + 1;
          const snap = snapshots[stepNum];
          const isCurrent = currentStep === stepNum;
          const isPast = stepNum < currentStep;
          const isFuture = stepNum > currentStep;
          const isErrorLine = firstErrorStep === stepNum;
          const isNodeLinked =
            hoveredNodeId !== null &&
            Boolean(snap?.touchedNodeIds.includes(hoveredNodeId));

          const rowCls = [
            'code-line',
            isCurrent ? 'is-current' : '',
            isPast ? 'is-past' : '',
            isFuture ? 'is-future' : '',
            isErrorLine ? 'is-error' : '',
            isNodeLinked ? 'is-node-hovered' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <div
              key={inst.id}
              className="code-line-hit"
              onClick={() => onSelectStep(stepNum)}
              onMouseEnter={() => onHoverStep(stepNum)}
            >
              <div className={rowCls}>
                <span className="line-gutter">
                  <span className="step-dot" />
                  <span className="mono line-num">
                    {String(stepNum).padStart(2, '0')}
                  </span>
                </span>
                <code className="mono line-code">
                  {formatInstructionCode(inst, protectionEnabled)}
                </code>
                <button
                  type="button"
                  className="line-del-btn"
                  aria-label="Delete line"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteInstruction(idx);
                  }}
                >
                  ×
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* 3. Bottom Dynamic Command Bar */}
      <div className="cmd-dock">
        {/* + malloc */}
        <div className="cmd-row">
          <select
            className="cmd-select mono"
            value={mallocSize}
            onChange={(e) => setMallocSize(Number(e.target.value) as ReqSize)}
          >
            <option value={0x18}>0x18 → chunk 0x20</option>
            <option value={0x28}>0x28 → chunk 0x30</option>
            <option value={0x38}>0x38 → chunk 0x40</option>
            <option value={0x88}>0x88 → chunk 0x90</option>
            <option value={0x108}>0x108 → chunk 0x110</option>
            <option value={0x418}>0x418 → chunk 0x420</option>
          </select>
          <button
            type="button"
            className="cmd-btn btn-malloc"
            onClick={() => onAddMalloc(mallocSize)}
          >
            + malloc
          </button>
        </div>

        {/* + free */}
        <div className="cmd-row">
          <select
            className="cmd-select mono"
            value={resolvedFreeVar}
            disabled={availableVars.length === 0}
            onChange={(e) => setFreeVar(e.target.value)}
          >
            {availableVars.length === 0 ? (
              <option value="">--</option>
            ) : (
              availableVars.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            className="cmd-btn btn-free"
            disabled={!resolvedFreeVar}
            onClick={() => resolvedFreeVar && onAddFree(resolvedFreeVar)}
          >
            + free
          </button>
        </div>

        {/* + edit */}
        <div className="cmd-row cmd-row-edit">
          <select
            className="cmd-select cmd-select-var mono"
            value={resolvedEditVar}
            disabled={availableVars.length === 0}
            onChange={(e) => setEditVar(e.target.value)}
          >
            {availableVars.length === 0 ? (
              <option value="">--</option>
            ) : (
              availableVars.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))
            )}
          </select>
          <select
            className="cmd-select cmd-select-mode mono"
            value={editMode}
            onChange={(e) => setEditMode(e.target.value as EditMode)}
          >
            <option value="fd_target">fd = &amp;target</option>
            <option value="clear_key">key = 0</option>
            <option value="write_data">写入数据</option>
          </select>
          <button
            type="button"
            className="cmd-btn btn-edit"
            disabled={!resolvedEditVar}
            onClick={() =>
              resolvedEditVar && onAddEdit(resolvedEditVar, editMode)
            }
          >
            + edit
          </button>
        </div>
      </div>
    </aside>
  );
}
