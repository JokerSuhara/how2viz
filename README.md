# how2viz — ptmalloc2 Heap Visualizer

用于教学演示的 **Linux `ptmalloc2` 堆内存动态可视化 Web 应用**，基于 React 18 + TypeScript + Vite + `@xyflow/react` 构建，配合 `how2heap` 入门课程讲解堆结构、LIFO 单链表、UAF、Double Free 与 Tcache 投毒。

## 核心特性

- **双区联动架构**：左侧为深色 C 代码时间轴与动态指令执行栏（33%），右侧为浅色无限网格内存白板（67%）。
- **4 个内置 `how2heap` 入门剧本**：
  1. `1. 分配与单链`：两次 `malloc` + 两次 `free`，展示 tcache LIFO 单向链表。
  2. `2. First-Fit / UAF`：`malloc` → `free` → 同尺寸 `malloc` 复用地址 → 通过悬垂指针 `edit` 覆写数据。
  3. `3. Double Free`：`malloc` 两块 → `free(p1)` → `free(p2)` → 再次 `free(p1)` 形成 `p1 -> p2 -> p1` 闭环。
  4. `4. Tcache 投毒`：篡改空闲块 `fd` 指向外部目标 `stack_target` → 连续 `malloc` 劫持目标地址并写入。
- **确定性时间穿梭**：点击任意历史代码行（含第 0 行初始态）或使用键盘 `←` / `→` 方向键步进与回退；支持实时追加 `+ malloc` / `+ free` / `+ edit` 指令与单行删除。
- **双向悬停高亮**：悬停代码行高亮画布中受影响的 Chunk / 指针 / 目标块；悬停画布节点高亮操作过该节点的代码行。
- **精确内存布局与 LOD**：
  - Chunk 节点在 `0x10` Header 与 Body 交界处标注 `mem 0x...` 并精确锚定目标连接桩。
  - 画布缩放 `zoom >= 1.15` 时自动展开按 8 字节划分的内存刻度网格。
  - 支持开启/关闭现代 glibc 保护机制（`tcache key` 双重释放校验与 `Safe-Linking` 指针异或加密）。
  - 内置防成环死循环的左到右 BFS 自动排链布局（`autoLayout.ts`）。

## 本地运行

```bash
pnpm install
pnpm dev
```

## 构建与类型检查

```bash
pnpm run build
```
