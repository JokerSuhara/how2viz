import type { PresetScenario } from '../types/heap';

export const PRESET_SCENARIOS: PresetScenario[] = [
  {
    id: 'lifo-singly-list',
    label: '1. 分配与单链',
    instructions: [
      { id: 's1-1', kind: 'malloc', varName: 'p1', reqSize: 0x18 },
      { id: 's1-2', kind: 'malloc', varName: 'p2', reqSize: 0x18 },
      { id: 's1-3', kind: 'free', varName: 'p1' },
      { id: 's1-4', kind: 'free', varName: 'p2' },
    ],
  },
  {
    id: 'first-fit-uaf',
    label: '2. First-Fit / UAF',
    instructions: [
      { id: 's2-1', kind: 'malloc', varName: 'p1', reqSize: 0x18 },
      { id: 's2-2', kind: 'free', varName: 'p1' },
      { id: 's2-3', kind: 'malloc', varName: 'p2', reqSize: 0x18 },
      { id: 's2-4', kind: 'edit', varName: 'p1', mode: 'write_data', hexValue: '0xdeadbeefcafebabe' },
    ],
  },
  {
    id: 'double-free',
    label: '3. Double Free',
    instructions: [
      { id: 's3-1', kind: 'malloc', varName: 'p1', reqSize: 0x18 },
      { id: 's3-2', kind: 'malloc', varName: 'p2', reqSize: 0x18 },
      { id: 's3-3', kind: 'free', varName: 'p1' },
      { id: 's3-4', kind: 'free', varName: 'p2' },
      { id: 's3-5', kind: 'free', varName: 'p1' },
    ],
  },
  {
    id: 'tcache-poisoning',
    label: '4. Tcache 投毒',
    instructions: [
      { id: 's4-1', kind: 'malloc', varName: 'p1', reqSize: 0x18 },
      { id: 's4-2', kind: 'malloc', varName: 'p2', reqSize: 0x18 },
      { id: 's4-3', kind: 'free', varName: 'p1' },
      { id: 's4-4', kind: 'free', varName: 'p2' },
      { id: 's4-5', kind: 'edit', varName: 'p2', mode: 'fd_target' },
      { id: 's4-6', kind: 'malloc', varName: 'p3', reqSize: 0x18 },
      { id: 's4-7', kind: 'malloc', varName: 'p4', reqSize: 0x18 },
      { id: 's4-8', kind: 'edit', varName: 'p4', mode: 'write_data', hexValue: '0xcafebabedeadbeef' },
    ],
  },
];
