# how2viz — ptmalloc2 Heap Visualizer

用于教学演示的 **Linux `ptmalloc2` 堆内存动态可视化 Web 应用**，基于 React 18 + TypeScript + Vite + `@xyflow/react` 构建，配合 `how2heap` 课程体系讲解堆结构、单向/双向链表、UAF、Double Free、Tcache 投毒、Fastbin 缓存溢出、物理合并与 Bin 分类机制。

## 核心特性

- **双区联动架构**：左侧为深色 C 代码时间轴与动态指令执行栏（33%），右侧为浅色无限网格内存白板（67%）。
- **8 个内置教学剧本**：
  1. `1. 分配与单链`：两次 `malloc` + 两次 `free`，展示 tcache LIFO 单向链表。
  2. `2. First-Fit / UAF`：`malloc` → `free` → 同尺寸 `malloc` 复用地址 → 通过悬垂指针 `edit` 覆写数据。
  3. `3. Double Free`：`malloc` 两块 → `free(p1)` → `free(p2)` → 再次 `free(p1)` 形成 `p1 -> p2 -> p1` 闭环。
  4. `4. Tcache 投毒`：篡改空闲块 `fd` 指向外部目标 `stack_target` → 连续 `malloc` 劫持目标地址并写入。
  5. `5. Fastbin 与缓存`：演示 `tcache` 7 块容量上限、第 8 块溢出进入 `fastbin`，以及两者在 `+0x10 (mem)` 与 `+0x00 (chunk header)` 指针偏移和 `key` 字段上的区别。
  6. `6. 合并与双向链表`：展示灰色哨兵节点、`fd`/`bk` 双向环形链表插入与摘链（`unlink`）、物理相邻空闲块合并动画与切分复用。
  7. `7. Unsorted Bin`：展示不同大小的空闲块进入 `unsorted_bin` 中转链表，并在后续 `malloc` 过程中触发遍历与归类变化。
  8. `8. Small / Large Bin`：展示固定尺寸 `smallbin` 与大小范围降序 `largebin`（含紫色 `fd_nextsize` / `bk_nextsize` 大小索引关系），可用于课堂预测分配器选择行为。
- **六色视觉规范**：
  - **蓝色**：已分配的 Chunk（`IN-USE`）与正常变量指针
  - **橙色**：空闲的 Chunk（`FREE`）与 `tcache` / `fastbin` / `fd` / `bk` 链表连线
  - **绿色**：合并（`COALESCED`）、切分（`SPLIT`）或正常复用（`REUSED`）
  - **紫色**：Large Bin 大小索引关系（`fd_nextsize` / `bk_nextsize`）
  - **红色**：悬空指针（`DANGLING`）或异常状态（投毒 `fd`、`HIJACKED`、`SIGABRT`）
  - **灰色**：`Top Chunk`、哨兵节点（`SENTINEL`）等特殊结构
- **确定性时间穿梭与交互**：点击任意历史代码行或使用 `←` / `→` 方向键步进与回退；支持实时追加 `+ malloc` / `+ free` / `+ edit` 指令、单行删除、双向悬停高亮、现代 glibc 保护开关（`tcache key` + `Safe-Linking`）、以及 `zoom >= 1.15` 自动展开 8 字节内存刻度网格。

---

## 环境准备与构建运行

### 1. 环境要求

- **Git**：用于克隆仓库
- **Node.js**：推荐 **v18.x / v20.x / v22.x LTS**（需包含 `npm`）
- **pnpm**（推荐，仓库内置 `pnpm-lock.yaml`）或使用 `npm`

#### 安装 Node.js 与 pnpm

- **Windows**：
  1. 前往 [Node.js 官网](https://nodejs.org/) 下载并安装 LTS 版本，或使用 `winget`：
     ```powershell
     winget install OpenJS.NodeJS.LTS
     ```
  2. 安装完成后重开终端，验证版本并全局安装 `pnpm`：
     ```powershell
     node -v
     npm -v
     npm install -g pnpm
     pnpm -v
     ```

- **macOS**：
  ```bash
  brew install node pnpm
  node -v && pnpm -v
  ```

- **Linux (Ubuntu / Debian)**：
  ```bash
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
  sudo npm install -g pnpm
  node -v && pnpm -v
  ```

### 2. 克隆仓库并安装依赖

```bash
git clone https://github.com/JokerSuhara/how2viz.git
cd how2viz
pnpm install
```

> 如果没有安装 `pnpm`，也可以直接使用 `npm install` 安装依赖。

### 3. 本地开发调试

```bash
pnpm dev
```

启动后终端会输出本地访问地址（默认 `http://localhost:5173/`），在浏览器中打开即可使用。

### 4. 类型检查与生产构建

```bash
# 仅执行 TypeScript 严格类型检查
pnpm run typecheck

# 执行类型检查并打包静态产物到 dist/
pnpm run build

# 本地预览 dist/ 生产构建结果
pnpm run preview
```

打包完成后，可将 `dist/` 目录直接部署到任意静态站点托管服务（如 GitHub Pages、Vercel、Netlify 或 Nginx）。
