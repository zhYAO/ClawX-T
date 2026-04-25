# ClawX 多 Agent 编排与团队协作 PRD

> 版本：v0.2 · 日期：2026-04-24 · 范围：ClawX v1.x 扩展方案
> 关键词：插件化 / 多 Agent 预设编排 / 零心智新增
> v0.2 变更：① v1 只做预设编排，不开放手动拓扑编辑 ② Team Office 移至 v2 ③ 编辑器左栏改为顶部下拉

---

## 一、背景与目标

### 1.1 现状

ClawX 当前（ValueCell-ai/ClawX）是 OpenClaw 的桌面 GUI 壳，提供 Chat / Channels / Skills / Cron / Settings 等核心页面，所有功能都围绕 **单 agent** 组织。多 agent 场景只有两条路径：

- OpenClaw 底层的 `sessions_spawn`（由 LLM 决策何时 spawn，非确定性）
- 手动编辑 `~/.openclaw/openclaw.json` 的 `agents.list` + `bindings`

对非开发用户基本不可用。

### 1.2 本期目标

| 目标 | 说明 |
|---|---|
| 左侧菜单新增 **Orchestration** 入口 | 基于**预设模板**实例化多 agent 协作流（v1 不开放手动拓扑编辑） |
| 编排产物 = 一个"虚拟 Agent" | 在 Chat / Channels / Cron 处零心智使用 |
| 插件化架构 | 为 Team Office（v2）与后续社区扩展打好底 |

> **v1 明确收敛**：只允许"选模板 → 填参数 → 保存"，不允许增删节点或改连线。这是为了：
> ① 把 v1 的范围压到最小，保证质量；② 让用户的心智从"画流程图"降到"填表单"；③ 把所有可执行拓扑锁在 OpenClaw 能跑的子集内，杜绝跑不起来的编排。

### 1.3 北极星指标

> **新用户 15 分钟内完成："创建一个编排 → 在 Chat 里跟它对话 → 拿到合理响应"。**

---

## 二、能力边界对齐（必读）

设计前先锁死 OpenClaw 原生能力，避免画了 UI 跑不起来。

| 协作模式 | OpenClaw 支持 | 实现机制 | 关键限制 |
|---|---|---|---|
| 多 Agent 独立路由 | ✅ 原生 | `agents.list` + `bindings` | agent 间完全隔离 |
| Orchestrator → Sub-agents | ✅ 原生 | `sessions_spawn` | `maxSpawnDepth` 默认 1 最大 2；`maxConcurrent` 默认 8；**LLM 决策何时 spawn**；子 agent 只向父汇报 |
| 确定性流水线 (A→B→C) | ✅ 间接 | Lobster YAML workflow | 需最低 Lobster 版本 |
| 循环/评审闭环 | ⚠️ 部分 | Lobster sub-workflow loop | 仅 Lobster 近期版本支持 |
| 多对多直接通信 | ❌ | RFC `Agent Teams` 未发布 | 只能 ClawX 自建 Runtime 模拟 |

**v1 只放原生 + Lobster 支持的模式，多对多进 v2。**

---

## 三、设计原则

1. **一个编排 = 一个虚拟 Agent** — 用户在 ClawX 其他地方调用编排的方式，必须与调用普通 agent **完全一致**。
2. **预设优先（v1 唯一入口）** — 用户只能从模板实例化编排，**不能增删节点或改连线**，只能编辑节点参数。这让 v1 用户的心智从"画拓扑"降到"填表单"。
3. **渐进式暴露** — 能用默认不让用户填参数；能隐藏不显示。
4. **密钥永不明文落盘** — 统一走 OS Keychain，导出编排配置时用占位符替换。
5. **参数校验前置** — 任何编排必须通过编译器校验才允许保存/运行。
6. **不 fork 主仓** — Orchestration 做成 ClawX Plugin，Plugin 机制本身向上游提 PR。

---

## 四、信息架构

### 4.1 左侧菜单改动

| 顺序 | 菜单项 | 变更 |
|---|---|---|
| 1 | Dashboard | 不变 |
| 2 | Chat | 新增"团队"分组 + @team 路由 |
| 3 | Channels | 绑定下拉新增 team 选项 |
| 4 | Skills | 不变 |
| 5 | Cron | Target 下拉新增 team 选项 |
| 6 | **🆕 Orchestration** | 预设编排（v1） |
| 7 | _Team Office_ | **v2 再做**，本期不上线 |
| 8 | Settings | 新增"编排"Tab（全局默认 / Lobster 版本） |

### 4.2 页面关系

```mermaid
graph LR
    A[Orchestration<br/>预设编排编辑] -->|保存| B[(编排仓库<br/>~/.openclaw/orchestrations)]
    B -->|编译| C[OpenClaw Gateway]
    D[Chat] -->|@team| C
    E[Channels] -->|bindings| C
    F[Cron] -->|scheduled| C
    C -->|事件流 WS| A
```

_v2 会在 Gateway 之后再挂一个 Team Office 节点做运行时可视化。_

---

## 五、编排页面设计

### 5.1 布局：顶部下拉栏 + 画布 + 右侧编辑面板

**砍掉左栏**，把功能折进顶部悬浮下拉菜单，画布横向利用率提升约 25%。

```
┌──────────────────────────────────────────────────────────────────────┐
│ [←] research-team  │  [模板 ▾] [已有编排 ▾] [新建 ▾]  │  [Validate] [测试对话] [保存] [发布 ▾] │
├───────────────────────────────────────────────┬──────────────────────┤
│                                               │                      │
│                                               │ 右栏：节点编辑面板    │
│          画布 (React Flow)                     │ （选中节点时从右滑入） │
│          只读拓扑 + 可参数化节点                 │                      │
│                                               │ [Basic]   ▼          │
│                                               │ [Model]   ▼          │
│                                               │ [Persona] ▶          │
│                                               │ [Tools]   ▶          │
│                                               │ [Channel] ▶          │
│                                               │ [Runtime] ▶          │
│                                               │                      │
└───────────────────────────────────────────────┴──────────────────────┘
                                                     右下浮动: 💬 测试对话
```

**顶部下拉菜单说明**：

| 下拉 | 内容 | 作用 |
|---|---|---|
| **模板 ▾** | 🏢 独立职能 / 👔 直线管理 / 🏭 流水线 / 🔄 评审闭环 | 切换当前画布为该模板实例（未保存会提示） |
| **已有编排 ▾** | 列出所有已保存编排 | 快速切到其它编排编辑 |
| **新建 ▾** | 4 个模板的快捷入口 | 基于模板新建 |
| **发布 ▾** | 发布为 @team / 绑定到 Channel / 创建 Cron 任务 | 保存后直接跳转到对应页面，带参返回 |

**顶部栏折叠规则**：
- 小屏（< 1280px）三个下拉合并成 `[编排 ▾]` 一个入口，展开后内部分 3 组
- `[测试对话]` 按钮在任何尺寸都保留

### 5.2 画布交互约束（v1 核心收敛）

| 用户操作 | v1 是否允许 | 说明 |
|---|---|---|
| 查看节点 & 连线 | ✅ | React Flow 只读渲染 |
| 缩放、平移画布 | ✅ | 基础体验 |
| 点击节点 → 右栏编辑参数 | ✅ | 唯一的编辑入口 |
| 拖拽节点位置 | ✅（但不持久化） | 仅视觉调整，刷新还原布局 |
| 增加节点 | ❌ | v2 开放 |
| 删除节点 | ❌ | v2 开放 |
| 修改连线 | ❌ | v2 开放 |
| 改变节点类型 | ❌ | v2 开放 |

> **设计意图**：v1 把拓扑锁成"参数化模板"，用户只填空不画图。心智等同于"给 4 个 agent 填表"，不是"做流程图"。

### 5.3 节点类型（模板固定使用，v1 不暴露给用户选择）

| 节点 | 图标 | 作用 | v1 暴露 |
|---|---|---|---|
| Trigger | ⚡ | 起点：Cron / Channel 消息 / 手动 / WebHook | 仅展示 |
| Agent | 🤖 | 一个 OpenClaw agent 实例（核心编辑对象） | ✅ 可编辑参数 |
| Decision | 🔀 | 条件分支 | 仅展示，分支条件内置 |
| Loop | 🔁 | 循环容器 | 仅展示，轮数可调 |
| Aggregator | 📥 | 汇总多路并行输出 | 仅展示 |
| Output | 📤 | 终点 | 仅展示 |

**连线语义**：实线 = 消息传递；虚线 = 仅传引用；红线 = on-fail。

### 5.4 v1 四个预设模板

每个模板明确标注底层执行路径与节点数，用户一眼判断能不能跑、复杂度够不够用。

| 模板 | 现实隐喻 | 固定节点数 | 执行路径 | v1 状态 |
|---|---|---|---|---|
| 🏢 **独立职能部门** | 市场/销售/客服各管一摊 | 1 Trigger + 3 Agent | `bindings` 原生 | ✅ |
| 👔 **直线管理** | 总监 → 下属 | 1 Trigger + 1 Orchestrator + 3 Worker + 1 Aggregator | `sessions_spawn` 原生 | ✅ |
| 🏭 **流水线** | 研发 → QA → 运维 | 1 Trigger + 3 Agent 串行 + 1 Output | Lobster YAML | ✅ |
| 🔄 **评审闭环** | 写稿 ↔ 评审 | 1 Trigger + 1 Producer + 1 Reviewer + 1 Loop 包裹 + 1 Output | Lobster workflow loop | ✅ |

**模板节点数 v1 固定**，不允许扩。例如直线管理就是 3 个 Worker，用户想要 5 个 Worker 得等 v2。

### 5.5 v2 预留（本期不做）

| 模板 | 需要自建 Runtime | 原因 |
|---|---|---|
| 🎯 矩阵型项目组 | 是 | 跨 Worker 共享上下文，sub-agent 做不到 |
| 🧠 专家会议 | 是 | 多 agent 并行 + 强 Aggregator，需事件流驱动 |
| 🎨 自定义拓扑 | 否 | 开放节点增删与连线编辑 |

---

## 六、右侧节点编辑面板

**折叠式分组，默认只显示 Basic + Model，其余按需展开。**

### 6.1 Basic
- **Agent ID**（强校验 `[a-z0-9_-]`、小写、≤64 字符、字母/数字开头 — OpenClaw 硬性要求）
- 显示名、头像（基于 ID 自动生成 SVG，可替换）
- 角色：`Orchestrator / Worker / Reviewer / Aggregator / Router`

### 6.2 大模型配置（覆盖全局）
- Provider：Anthropic / OpenAI / Google / DeepSeek / 自定义 OpenAI-compatible
- Model：根据 Provider 动态加载
- **API Key**：masked 输入，focus 时显示尾 4 位
- Base URL（仅自定义 Provider 时）
- 高级：temperature / max_tokens / timeout

> 存储：`agents.list[].model` + `~/.openclaw/agents/<id>/agent/auth-profiles.json`；**API Key 走 OS Keychain**。

### 6.3 身份与工具
- **SOUL.md / AGENTS.md / USER.md** 编辑器（落盘到 workspace）
- 工具权限 allow/deny checkbox
- `exec` 开关 + approval 模式

### 6.4 Channel 绑定（🔒 安全重点）

**单个 Agent 可绑定多个 Channel 账号**。每个绑定需填：

| Channel | 必填字段 |
|---|---|
| WeChat | （扫码，无需手填） |
| WhatsApp | accountId + 业务号 token |
| Telegram | Bot Token |
| Slack | **App Token + Bot Token + Signing Secret** |
| Discord | **App ID + Public Key + Bot Token** |
| 飞书/钉钉 | **App Key + App Secret + Verification Token** |
| WebHook | URL + HMAC Secret |

**所有 Key / Secret 走 OS Keychain**，UI 仅显示 `***abc` 指纹。

### 6.5 Runtime
- 超时（默认 60s）
- 重试次数 + 退避
- 成本上限（单次 token / $，超出自动中止）
- 可见上游输出白名单（多节点场景）

---

## 七、编排后：怎么用、怎么对话

### 核心哲学：**编排完 = 多了一个新 Agent**

用户不需要记"编排怎么调用"。**它就是一个 agent，只是实力更强。**

### 7.1 四条使用路径

| 路径 | 入口 | 何时用 | 新增学习成本 |
|---|---|---|---|
| **A. 测试对话** | Orchestration 页右下浮动按钮 | 调试、迭代时 | 低（等同普通 chat） |
| **B. Chat 页 @team** | Chat 页 @ 选择器 | 日常对话主用 | **无**（team 和普通 agent 体验一致） |
| **C. Channel 绑定** | Channels 页 | 生产投产 | **无**（team 混入 agent 列表） |
| **D. Cron 定时** | Cron 页 | 自动化任务 | **无**（team 混入 target 列表） |

### 7.2 路径 A：画布内"测试对话"

**位置**：Orchestration 页右下角浮动按钮 → 展开成抽屉式迷你 Chat。

**交互**：
1. 输入首条消息 → 画布节点实时染色（灰→蓝→绿→紫/红）
2. 响应分层：默认只显示最终 Aggregator 输出；点"展开推理过程"看各 agent 中间产物
3. 失败节点红色高亮，点击看原始错误
4. 工具栏有"重置会话"一键清零，方便试 prompt

**为什么这样做**：调试时用户盯的是画布和对话的联动，不是对话本身 — 所以做迷你抽屉，不抢画布焦点。

### 7.3 路径 B：Chat 页 @team 对话（主场景）

**设计前提**：这是 80% 用户会用的路径，必须最像"和一个普通 agent 聊天"。

**UI 变动（Chat 页）**：

| 位置 | 变动 |
|---|---|
| 左侧会话列表 | 顶部新增"团队"分组，和"Agents"并列 |
| 消息输入框 `@` 选择器 | team 选项带特殊图标（多人头像组）与 agent 区分 |
| 消息气泡头 | 如果发给 team，气泡上方显示 "由 X 个 agent 组成 · 查看编排" 入口（v2 再追加 Team Office 入口） |
| 响应气泡底 | "展开推理过程" 可选按钮，点开看子 agent 贡献 |

**消息流**：

```
用户: @team:research-team 帮我调研 LLM 路由框架
  ↓
[ChatStore]: resolve team:research-team → 取 canvas.json → 编译 → 调用 chat.send
  ↓
Gateway: sessions_spawn / workflow run
  ↓
事件流回来: 
  - lifecycle: spawn(researcher-1)
  - assistant stream: researcher-1 输出 ...
  - lifecycle: spawn(summarizer)
  - assistant stream: 最终汇总
  ↓
Chat 页: 只把 Aggregator 的最终输出作为主气泡；中间过程折叠在"展开"按钮内
```

**对话上下文**：team 有自己的持久 session，和成员 agent 的个人 session **隔离**，避免污染。

### 7.4 路径 C：Channels 绑定

**UI 变动（Channels 页）**：
- "绑定 Agent" 下拉变成"绑定 Target"，里面 team 和 agent 混排，team 项有徽章标识
- 底层：把 team 编译出的 orchestrator agent id 写入 `bindings[]`
- WhatsApp 收到消息 → orchestrator agent 接收 → 触发 `sessions_spawn` → 完成后回复

**冲突处理**：如果该 account 已绑 agent A 再绑 team B，弹窗明确提示"将覆盖现有绑定"。

### 7.5 路径 D：Cron 定时

**UI 变动（Cron 页）**：
- Target 下拉混排 team 和 agent
- Prompt 模板支持变量 `{{now}}` `{{yesterday}}` `{{lastResult}}`
- 投递目标沿用现有 sender/recipient 选择器

**示例**：每天 9 点，用 `research-team` 生成日报 → 投递到 Slack `#reports` 频道。

---

## 八、技术方案

### 8.1 Plugin 契约

Orchestration 和 Team Office 都是 ClawX Plugin。先搞插件底座，再做功能。

```ts
// src/plugins/types.ts
export interface ClawXPlugin {
  id: string;
  name: { zh: string; en: string };
  icon: LucideIcon;
  sidebar?: { order: number; group?: string };
  routes: RouteObject[];
  store?: () => ZustandStore;          // 命名空间 store
  ipcHandlers?: IpcHandler[];           // 主进程扩展
  gatewayRpc?: string[];                // 声明用到的 RPC
  onMount?: () => void;
  onUnmount?: () => void;
}

// 原有 Chat / Channels / Cron 等也逐步改造成 plugin
export const OrchestrationPlugin: ClawXPlugin = {
  id: 'orchestration',
  name: { zh: '编排', en: 'Orchestration' },
  icon: Workflow,
  sidebar: { order: 60 },
  routes: [
    { path: '/orchestration', element: <OrchestrationList /> },
    { path: '/orchestration/:id', element: <CanvasEditor /> },
  ],
  store: () => useOrchestrationStore,
  gatewayRpc: ['agents.list', 'chat.send', 'chat.abort', 'tools.catalog'],
  ipcHandlers: [keychainHandler, compilerHandler],
};
```

注册表统一渲染 sidebar 和路由，新老功能走同一套入口。

### 8.2 存储结构

```
~/.openclaw/orchestrations/
  ├── index.json                         # 所有编排索引
  └── research-team/
      ├── canvas.json                    # DAG 原貌（React Flow 序列化）
      ├── compiled/                      # 编译产物（每次保存重生成）
      │   ├── agents.patch.json
      │   ├── bindings.patch.json
      │   └── workflow.yaml              # 仅 pipeline/loop 模板
      └── runs/
          └── 2026-04-24T09-15-02.jsonl  # 执行轨迹（事件流落盘）
```

**为什么画布和编译产物分开**：便于 diff、回滚；如果未来 OpenClaw 发布了原生 `team_*` 工具，只需改编译器，画布和用户数据零迁移。

### 8.3 编译器（Compiler）

画布 DAG 按模板类型编译成三种目标之一：

```
Canvas DAG
  │
  ├─ 独立职能   → openclaw.json patch
  │              • agents.list[] 合并
  │              • bindings[] 追加
  │              • 热重载
  │
  ├─ 直线管理   → orchestrator 配置 + system prompt 注入
  │              "你可以 sessions_spawn 以下子 agent：[...]"
  │              "遇到 X 场景必须 spawn Y"
  │
  ├─ 流水线     → Lobster workflow.yaml
  │              steps: [agent_a, agent_b, agent_c]
  │
  └─ 评审闭环   → Lobster workflow with loop
                 max_iterations: 5
                 break_condition: reviewer.approved == true
```

**校验规则**（保存前强制）：
- 必须有且仅有一个 Trigger
- 所有 Agent 必须配齐 Model + API Key
- Channel 绑定不能冲突
- Loop 必须设最大轮数
- Pipeline 模板要求 Lobster ≥ 某版本，否则保存按钮禁用并提示升级

### 8.4 三态执行（v1 不自建 Runtime）

| 状态 | 触发 | 实现 |
|---|---|---|
| **路由态** | 消息到 Channel | Gateway bindings 自动分发 |
| **Spawn 态** | @team 或 Channel 触发 | 发给 orchestrator，它自主 `sessions_spawn`，ClawX 只订阅事件流 |
| **Workflow 态** | Cron / 手动 / @team (pipeline 模板) | `openclaw workflow run <path>`，监听 stdout + 事件流 |

### 8.5 密钥安全

```
┌──────────────────┐
│ Renderer 表单    │  输入 API Key
└────────┬─────────┘
         │ IPC: secret.set(scope, key, value)
         ▼
┌──────────────────┐
│ Electron Main    │
└────────┬─────────┘
         │ keytar.setPassword('clawx:<orchId>:<agentId>:<provider>', accountId, value)
         ▼
┌──────────────────┐
│ OS Keychain      │  macOS Keychain / Windows Credential Manager / Linux libsecret
└──────────────────┘
```

**规则**：
- API Key / APP Secret **从不进入** Zustand store
- 发 RPC 前一次性从 keychain 取出，组装请求后立即释放
- 导出编排 JSON 时，密钥字段替换为占位符 `{{secret:scope:key}}`
- ClawX 已有 `electron/utils/keychain`，直接复用

### 8.6 事件订阅与画布染色联动

Orchestration 画布订阅 Gateway 事件流，实现运行时节点染色（v2 的 Team Office 会复用这同一套订阅）：

```ts
// 共享订阅
gateway.subscribe({ runId }, (event) => {
  switch (event.stream) {
    case 'lifecycle':  // agent 启动/终止
      updateNodeStatus(event.data.agentId, event.data.state);
      break;
    case 'tool':       // 工具调用
      showToolBubble(event.data.agentId, event.data.tool);
      break;
    case 'assistant':  // 文本流
      streamToNode(event.data.agentId, event.data.delta);
      break;
    case 'error':
      markNodeError(event.data.agentId, event.data.message);
      break;
  }
});
```

画布节点染色状态机：`idle → pending → running → completed / error`。

### 8.7 v2 预告：Team Office 插件（借鉴 openclaw-office）

**本期不实现，此处仅保留设计意图，避免 v1 的事件订阅层结构偏离 v2 需求。**

| 借鉴模块 | v2 处理方式 |
|---|---|
| `gateway/event-parser.ts` | 复制，适配 ClawX 的 WS 客户端 |
| `store/agent-reducer.ts` | 复制，namespace 成 `useTeamOfficeStore` |
| `components/office-2d/` | 复制 SVG 等距办公室 |
| `components/overlays/SpeechBubble` | 复制 |
| `components/office-3d/` (R3F) | 不引入（包体太大） |
| 侧边 Token 折线 / 成本饼图 | 用 ClawX 现有图表能力重写 |

**v1 需要提前预留的接口**：
- `gateway.subscribe({ runId })` 事件分发层做成可多播（8.6 已满足）
- Zustand store 使用命名空间（plugin 契约已满足）
- **不**起第二条 WS 连接（v1 遵守，v2 直接复用）

---

## 九、关键用户动线

### 动线 1：第一次创建并对话（北极星动线，目标 15 分钟）

```
1. 打开 ClawX，左菜单点 "Orchestration"
2. 空态页 → 顶部 [新建 ▾] → 选 "直线管理"
3. 画布直接渲染 1 Orchestrator + 3 Worker + 1 Aggregator（拓扑已锁死）
4. 点 Orchestrator 节点 → 右栏滑出
   填：Provider (已配置则选) + 目标职责
5. 依次点 3 个 Worker → 填职责 + 工具
6. 点顶栏 [Validate] → 绿色通过
7. 点 [测试对话] → 右下抽屉
   输入："调研 LLM 路由方案"
   → 画布节点陆续变绿 → 汇总输出
8. 点 [保存] → 输入名字 "research-team"
9. 左菜单切到 Chat → 左侧看到"团队"分组
10. @team:research-team → 正常对话
```

### 动线 2：生产投递到 Channel

```
1. Orchestration 页打开 research-team → 顶部 [发布 ▾] → 选 "绑定 Channel"
2. 跳转到 Channels 页，目标已预选为 team:research-team
3. 选 WhatsApp / 选账号 → 保存（自动写入 bindings）
4. 发一条 WhatsApp 消息验证
5. 回 Orchestration 页打开该编排 → 画布节点实时染色显示执行过程
   （v2 会提供独立 Team Office 页做更直观的 2D 办公室可视化）
```

### 动线 3：定时触发

```
1. Cron 页 → New Task
2. Target 下拉选 "team:research-team"（带团队图标）
3. 表达式：0 9 * * *
4. Prompt: "生成昨日市场摘要"
5. 投递到 Slack #reports
6. 保存 → 次日 9 点自动触发
```

---

## 十、页面 Wireframe（文字版）

### 10.1 Orchestration 列表页（空态）

```
┌────────────────────────────────────────────────────┐
│ Orchestration                 [新建 ▾]  [模板 ▾]   │
├────────────────────────────────────────────────────┤
│                                                    │
│            🤖  还没有编排                           │
│                                                    │
│         从预设模板开始（v1 仅支持预设）             │
│                                                    │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌───────┐ │
│  │ 🏢 独立  │ │ 👔 直线  │ │ 🏭 流水线 │ │🔄 评审│ │
│  │ 职能部门 │ │ 管理     │ │          │ │ 闭环  │ │
│  └──────────┘ └──────────┘ └──────────┘ └───────┘ │
│                                                    │
│     （自定义编排将在 v2 开放）                      │
│                                                    │
└────────────────────────────────────────────────────┘
```

### 10.2 画布编辑页

```
┌─[←] research-team │ [模板▾] [已有编排▾] [新建▾] │ [Validate] [测试对话] [保存] [发布▾]─┐
├──────────────────────────────────────────────┬──────────────────┤
│                                              │ 编辑: coordinator│
│                 ┌───────────┐                 │ ─────────────    │
│                 │ coordinator│                │ [Basic]  ▼       │
│                 └─┬─────┬─┬─┘                 │   ID: coordinator│
│                   │     │ │                   │   Role: Orch...  │
│                   ▼     ▼ ▼                   │                  │
│                ┌──┐ ┌──┐ ┌──┐                 │ [Model]  ▼       │
│                │r1│ │r2│ │r3│                 │   Claude Opus 4.7│
│                └──┘ └──┘ └──┘                 │   ••••••abc      │
│                  │   │   │                    │                  │
│                  └─┬─┴─┬─┘                    │ [Persona] ▶      │
│                   ┌▼───▼┐                     │ [Tools]   ▶      │
│                   │aggrs│                     │ [Channel] ▶      │
│                   └─────┘                     │ [Runtime] ▶      │
│                                              │                  │
│   ⓘ v1 仅可点击节点编辑参数，                  │                  │
│     不可增删节点或改连线                       │                  │
│                                              │                  │
└──────────────────────────────────────────────┴──────────────────┘
                                         右下浮动: 💬 测试对话
```

### 10.3 Chat 页（@team 对话）

```
┌────────────┬────────────────────────────────────────┐
│ 团队       │ 🤖🤖🤖 research-team                    │
│ • research │ 由 4 个 agent 组成 · [查看编排]         │
│   -team    ├────────────────────────────────────────┤
│ ────────   │                                        │
│ Agents     │ You: 调研 LLM 路由方案                  │
│ • main     │                                        │
│ • writer   │ Team: ▼ 最终输出                        │
│            │   综合来看，2026 年主流方案有 ...        │
│            │   [展开推理过程 (3 个 agent 贡献)]      │
│            │                                        │
│            ├────────────────────────────────────────┤
│            │ @team:research-team |                  │
└────────────┴────────────────────────────────────────┘

（v2 会在气泡头新增 [Team Office] 入口）
```
```

---

## 十一、v1 里程碑与排期

| M | 周 | 交付 | 验收 |
|---|---|---|---|
| M1 | W1-2 | Plugin 契约 + 左菜单入口 + 空态页 | 能打开新页面，能注册/注销插件 |
| M2 | W3-4 | 4 个预设模板（只读拓扑）+ 右侧编辑面板 + Keychain | 能完整配置一个节点，密钥不落盘 |
| M3 | W5 | 编译器（3 种执行路径）+ Validate | Dry Run 可通过 |
| M4 | W6 | 画布内测试对话 + 事件订阅染色 | 动线 1 第 1-7 步可完整跑通 |
| M5 | W7 | Chat 页 @team 支持 | 动线 1 完整跑通 |
| M6 | W8 | Channels / Cron 打通 team 目标 | 动线 2、3 跑通 |

**v1 结束。v2 首个里程碑：Team Office 插件（2D）+ 自定义拓扑解锁，另起排期。**

---

## 十二、风险与 Tradeoff

| 风险 | 等级 | 应对 |
|---|---|---|
| Lobster 版本依赖 | 高 | Settings 显式声明最低版本；模板页对不满足的用户禁用对应卡片 |
| `sessions_spawn` 非确定性 | 中 | 直线管理模板自动在 system prompt 注入强引导；并在 Run 时提示"实际 spawn 受 LLM 决策影响" |
| 多 agent 成本暴涨 | 中 | 画布右下常驻成本监视；单次运行超阈值强制中止 |
| Channel binding 冲突 | 中 | 保存时弹窗确认覆盖 |
| 大 DAG 性能 | 低 | >30 节点开 React Flow virtualization |
| OpenClaw `team_*` RFC 发布后要迁移 | 低 | 画布和编译产物分离，只改编译器 |

---

## 十三、Out of Scope（v1 明确不做）

- ❌ **自定义拓扑**（增删节点 / 改连线）—— v2
- ❌ **Team Office 运行时可视化页面** —— v2
- ❌ **多对多直接通信 / 专家会议模板 / 矩阵型模板** —— v2
- ❌ 远程协作（多用户共编画布）
- ❌ 第三方 JS 插件热加载
- ❌ Agent 代码级断点调试
- ❌ LLM Prompt 自动优化 / 评测
- ❌ 3D R3F 可视化（v2 Team Office 也仅做 2D）
- ❌ Windows 原生 keychain 之外的 secret 方案

---

## 十四、附录：关键术语

| 术语 | 含义 |
|---|---|
| Orchestration（编排） | 一张 DAG 画布 + 编译产物，代表一个多 agent 协作配置 |
| Team（团队） | Orchestration 的运行态别名；对外就是一个"虚拟 Agent" |
| Orchestrator | 团队中的主控 agent（接收任务、spawn 子 agent、汇总） |
| Worker | 被 spawn 的子 agent，执行具体子任务 |
| Lobster | OpenClaw 自带的 YAML workflow 引擎 |
| Gateway | OpenClaw 的 WebSocket 服务进程，ClawX 与之通信 |
| Team Office | 运行时可视化页面（v2，借鉴 openclaw-office） |

---

_文档结束。有任何动线、命名、分期不清楚的地方，直接标注在对应章节旁即可。_
