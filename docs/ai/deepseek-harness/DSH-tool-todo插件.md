---
translation_id: dsh-tool-todo
description: "逐段阅读 DeepSeek Harness 的 tool-todo 插件，了解工具注册、待办投影、会话日志和模型调用前的提醒机制。"
---

# DeepSeek Harness 源码分析：tool-todo 插件

- **项目地址：** [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)
- **插件目录：** [packages/todo/tool-todo](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.2.3-alpha.3/packages/todo/tool-todo)
- **插件名称：** `@deepseek-ai/dsh-tool-todo`
- **本文分析版本** [`0.2.3-alpha.3`](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.3)

---

## 一、插件功能概述

### 1.1 tool-todo 是什么？

`tool-todo` 是 DeepSeek Harness 为 Agent 提供的任务规划与进度跟踪插件。

假设你向 Agent 提出一个需求：

> 请使用 FastAPI 和 MySQL，实现一套用户登录、注册以及 JWT 身份认证功能。

首先，Agent Loop 接收到用户消息，准备向 LLM 发起请求。
对于这样的多步骤需求，LLM 可以把工作拆成一份任务清单，然后由 Agent 执行模型发出的 `todo_write` 工具调用，写入整份列表。

```text
☐ 分析项目目录和已有依赖
☐ 设计用户数据库模型
☐ 实现用户注册接口
☐ 实现登录及 JWT 认证
☐ 编写接口测试
```

随后，Agent 继续执行任务。模型可以再次调用 `todo_write`，提交更新后的整份任务清单。

```text
☑ 分析项目目录和已有依赖
☑ 设计用户数据库模型
◉ 实现用户注册接口
☐ 实现登录及 JWT 认证
☐ 编写接口测试
```

该插件主要解决以下问题：

| 问题 | 解决方式 |
|---|---|
| Agent 如何规划复杂任务？ | 建立结构化任务清单 |
| 用户如何了解 Agent 的执行进度？ | 将任务状态通过会话投影提供给 UI |
| Agent 如何记录已经完成的工作？ | 更新任务状态 |
| 恢复会话后如何找回任务记录？ | 可以回放会话日志查看历史写入。`turn/end` 保留当前待办列表，下一次 `turn/start` 清空面板 |
| 长任务中 Agent 忘记更新清单怎么办？ | 可选的过时清单提醒机制 |

### 1.2 插件的功能边界

在这里我还需要补充一个需要特别注意点：**tool-todo 是任务规划与状态记录插件，其注册了`todo_write` 工具，而不是任务调度引擎。**

也就是说，tool-todo插件，它不提供以下这些功能：

- 自动拆解用户需求；
- 自动执行任务；
- 检查任务是否真正完成；
- 管理任务之间的依赖关系；

任务怎么拆解、什么时候更新状态，主要由LLM大语言模型来决定。

另外还有额外的一点需要说明下：todo_write 是一个具体的 Tool；tool-todo 是提供这个 Tool 的 Plugin。

---

## 二、项目目录结构

```text
tool-todo/
├── src/
│   ├── index.ts
│   ├── reminder.ts
│   ├── types.ts
│   └── client.ts
│
├── tests/
│   ├── tool-todo.spec.ts
│   ├── integration.spec.ts
│   ├── projection.spec.ts
│   ├── loader-composition.spec.ts
│   └── todo-reminder.spec.ts
│
├── locale/
│   ├── en.json
│   ├── zh.json
│   └── ...
│
├── package.json
├── tsconfig.json
├── README.md
├── README.zh.md
└── README.i18n.yaml
```

后续我们将会重点学习src文件夹下的核心代码，这里先向大家介绍这些文件的主要职责是什么？

| 文件 | 主要职责 | 
|---|---|
| [package.json](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/package.json) | 包声明、依赖管理、模块导出 | 
| [types.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/types.ts) | 领域模型、事件类型、投影类型 | 
| [index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/index.ts) | 插件入口、配置声明、工具注册、投影注册 | 
| [reminder.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/reminder.ts) | 任务更新提醒、生命周期监听 | 
| [client.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/client.ts) | 客户端类型导出 | 
| `tests/` | 单元测试、集成测试、生命周期验证 | 
| `locale/` | 插件元数据国际化 | 

---

## 三、插件完整工作流程

tool-todo插件的完整工作流程如下：

```text
【第一阶段：插件初始化】

Harness 启动
    │
    ▼
Plugin Loader 加载 tool-todo 并执行 apply()
    │
    ├─ 1. 在 ctx.sessionProjections 中注册 todos 投影
    ├─ 2. 在 ctx.tools 中注册 todo_write 工具
    └─ 3. 启用提醒时，注册 todoReminder 投影和 agent/pre-step 监听器

【第二阶段：Agent 运行】

用户需求
    │
    ▼
Agent Loop 写入 turn/start，开始本轮处理
    │
    ▼
Agent Loop 发起 agent/pre-step
    ├─ 步骤被拒绝或取消 → 结束本次步骤
    └─ 步骤获准且未取消
           │  启用提醒时，监听器读取 todoReminder，满足条件就附上提醒
           ▼
       Agent Loop 发起模型请求
           │
           ▼
       若模型选择调用 todo_write，Tool Runtime 查找工具定义
           │
           ▼
       按 parameters 校验入参结构
           │
           ▼
       插件的 execute() 调用 toTodoList() 执行业务校验
           │
           ▼
       向所属 Agent 的会话追加 todo/write，记录整份清单
           ├─ 更新 todos 投影，供客户端展示
           └─ 若启用提醒，更新 todoReminder 投影并将计数归零
```

对于上面的工作流程图，我们需要特别注意三个地方。

1. **插件初始化阶段。** `apply()` 先注册 `todos` 投影，再通过 `ctx.tools.register()` 注册 `todo_write`。提醒启用时，还会注册 `todoReminder` 投影和 `agent/pre-step` 监听器。
2. **工具执行阶段。** Tool Runtime 找到工具定义后，先按 `parameters` 校验输入结构，再调用插件的 `execute()` 做业务校验。校验通过后，工具才会追加 `todo/write` 事件。
3. **状态更新阶段。** `todos` 为客户端提供当前清单，`todoReminder` 记录仍有未完成项的列表及提醒计数。本轮后续的模型步骤会再次进入 `agent/pre-step`，由监听器读取当时的提醒状态。

---

## 四、package.json：插件包声明

源码：[package.json](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/package.json)

### 4.1 核心依赖

| 依赖包 | 用途 |
|---|---|
| `@deepseek-ai/cordis` | 插件框架、上下文、依赖注入 |
| `@deepseek-ai/schemastery` | 插件配置 Schema 定义与校验 |
| `@deepseek-ai/dsh-tools` | 工具定义与注册 |
| `@deepseek-ai/dsh-session` | 会话和事件模型 |
| `@deepseek-ai/dsh-session-projection` | 会话状态投影 |
| `@deepseek-ai/dsh-agent` | Agent 类型及生命周期 |
| `@deepseek-ai/dsh-llm` | 模型消息定义 |
| `zod` | 定义 `todos` 投影的状态和客户端视图，以及 `todoReminder` 投影的宿主端状态 |

这里有一个值得注意的设计：插件并没有自己实现数据库访问、会话管理或模型调用能力，而是复用 Harness 框架提供的基础服务。

### 4.2 模块导出设计

插件对外提供两个主要入口：

| 导入路径 | 使用对象 |
|---|---|
| `@deepseek-ai/dsh-tool-todo` | Harness 宿主端 |
| `@deepseek-ai/dsh-tool-todo/client` | 客户端 |

通过不同入口区分服务端运行逻辑和客户端类型声明，避免客户端不必要地依赖宿主端工具注册、Schema 校验等逻辑。

### 4.3 dependencies、peerDependencies、devDependencies 分别代表了什么？

| 字段 | 回答的问题 | 这个包里的例子 |
|---|---|---|
| `dependencies` | **插件自己运行要用什么？** 安装插件时，包管理器会为它解析这些依赖。 | `zod`。插件用它为待办投影定义运行时 Schema。 |
| `peerDependencies` | **插件要和宿主的什么版本配合？** 这里声明的是插件能接入的依赖版本。 | `@deepseek-ai/dsh-tools`。DeepSeek Harness 提供工具注册服务，插件把 `todo_write` 注册进去。双方需要用配套版本。 |
| `devDependencies` | **开发和测试插件要用什么？** 这些声明服务于本包的开发环境。 | `@deepseek-ai/dsh-tool-testkit`。维护者用它测试工具。 |

**为什么 `dsh-tools` 同时写在 `peerDependencies` 和 `devDependencies` 里？** 因为这两处是在对不同的人说话：

- `peerDependencies` 对**安装插件的人**说：“你的 Harness 要使用和我配套的 `dsh-tools`。”
- `devDependencies` 对**维护插件的人**说：“在仓库里编译、跑测试时，也给我准备一份 `dsh-tools`。”

所以，同一个包可以出现在两处。它既参与宿主集成，也参与本地开发。

---

## 五、types.ts：领域模型与类型扩展

源码：[types.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/types.ts)

`types.ts` 集中定义了三件事。一条待办长什么样，一次写入往会话日志里存什么，以及客户端待办投影的值是什么类型。

```typescript
/**
 * Pure types of the todo domain: the ONE home of the `todos` projection-key
 * declaration plus its payload types, free of this package's host-side value
 * imports (dsh-tools, zod). Two namespace projections serve it — `./types`
 * for host consumers, `./client/types` (the browser half-entry's re-export)
 * for client aggregates — with zero content duplication.
 *
 * @module @deepseek-ai/dsh-tool-todo/types
 */

import type { SessionProjectionSummaryExcluded } from '@deepseek-ai/dsh-session-projection/types'

/**
 * One entry in an agent's todo list — the unit of the `todo/write`
 * whole-list snapshot declared by this package.
 *
 * Deliberately minimal: a human-readable `content` line and a three-state
 * `status`. No id, priority, or `activeForm` — the list is replaced wholesale
 * on every write (last-write-wins), so entries need no stable identity. The
 * three statuses describe the complete portable lifecycle needed by model and
 * UI consumers.
 */
export interface TodoItem {
  /** What this task is — a short imperative line shown in the UI. */
  content: string
  /** Lifecycle state. `in_progress` marks a task being worked now; parallel work may mark several. */
  status: 'pending' | 'in_progress' | 'completed'
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Whole-list snapshot; latest write wins on replay. Log-only UI state; never derived history. */
    'todo/write': { todos: TodoItem[] }
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /**
     * The agent's current whole todo list (the latest `todo/write` snapshot),
     * or `null` before the first write. Whole-value rule: every `todo/write`
     * carries the complete replacement list, so the fold is last-wins.
     * Excluded from Session summary payloads, with `null` kept outside the
     * exclusion mark so the pre-first-write value stays expressible.
     */
    todos: SessionProjectionSummaryExcluded<TodoItem[]> | null
  }
}

```

### 5.1 TodoItem 数据模型

每一个todo任务仅包含content和status两个字段：

```typescript
interface TodoItem {
  content: string
  status: 'pending' | 'in_progress' | 'completed'
}
```

- content字段的含义表示：任务描述
- status字段的含义表示：任务状态

其中status支持三种状态，分别是：pending（待执行）、in_progress（执行中）、completed（已完成）


#### 为什么没有 ID、优先级和创建时间？

你的小脑袋里是不是也有这个疑问呢？ 因为插件采用的是**整表替换模式**。

每次调用都要提交完整任务清单。即使只更新一项，也要把想保留的其他条目一并提交，因此无需维护用来定位单条任务的稳定 ID。

此外，这种设计方法，不仅可以减少字段，还可以带来下面的几点好处：

- 降低模型理解和调用工具的复杂度。
- 字段更少，能减少单条待办在工具参数中占用的 Token。
- 降低状态管理复杂度。
- 避免不必要的业务设计。

### 5.2 TypeScript 模块增强（Module Augmentation）

第一个 declare module 使用 TypeScript 的模块扩充，给已有的 SessionEventMap 加上 'todo/write': { todos: TodoItem[] }。
这样，工具调用 session.append('todo/write', { todos }) 时，编译器就可以检查载荷是否符合该事件的类型。

第二个 `declare module` 扩充 `SessionProjectionMap`，为 `todos` 声明投影类型。投影就是按顺序处理会话事件后算出的当前值。

这是一种非常重要的插件开发机制。 例如，假设框架提供了下面的这个可扩展的接口。那么，插件就可以通过 TypeScript 的模块增强机制，将自己的事件类型加入其中，而不需要直接修改框架核心代码。

```typescript
interface SessionEventMap {
  // 框架已有的事件类型
}
```

需要注意的是，`declare module` 只负责扩展 TypeScript 的类型系统，并不会单独完成运行时事件写入或投影注册。这些操作仍然需要在 `index.ts` 中实现。

### 5.3 SessionEventMap 和 SessionProjectionMap

**这两个 `Map` 都是 TypeScript 接口，写的是「哪个名字对应哪种数据」，即看到一个键名，TypeScript 就知道与它关联的值应该是什么类型。** `SessionEventMap` 管日志里的**事件**，`SessionProjectionMap` 管界面可读取的**状态**。

假设 Agent 在第一轮调用 `todo_write`，提交了两项待办。A 正在进行（`in_progress`），B 尚未开始（`pending`）。

| 这一步发生了什么 | 日志追加的事件 | 此时界面读到的 `todos` |
|---|---|---|
| 第一轮开始 | `seq=1` 的 `turn/start` | `null` |
| 写入待办清单 | `seq=10` 的 `todo/write`，携带 A 和 B | A 进行中，B 待开始 |
| 第一轮结束 | `seq=16` 的 `turn/end` | 仍显示 A 进行中、B 待开始 |
| 第二轮开始 | `seq=18` 的 `turn/start` | `null` |

- **`SessionEventMap` 给中间一列规定格式（事件）。** 当你调用 `session.append('todo/write', data)`，TypeScript 查这个接口，就可以知道 `data` 必须是 `{ todos: TodoItem[] }`。
- **`SessionProjectionMap` 给右边一列规定类型（界面显示的 `todos`）。** 投影的值是 `TodoItem[] | null`。客户端调用 `useProjection('todos')` 时，返回类型是 `SessionProjectionMap['todos'] | undefined`。投影尚未注册或客户端还没收到这个键时，读到 `undefined`。表里的 `null` 表示本轮还没写入清单，显式提交 `todo_write({ todos: [] })` 后读到的是空数组 `[]`。 [客户端读取投影的类型定义](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/api/session-controller/src/client/sessions/projection-store.ts#L29-L45)

两个接口只参与类型检查。真正把中间一列变成右边一列的是插件的运行时代码。表里的 `seq` 对应第 6.3 节同一份会话日志，可以按这些序号核对 A、B 的写入和轮次切换。

---

## 六、index.ts：插件入口与工具注册

源码：[index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/index.ts)

这是整个插件最核心的文件。
```typescript
/**
 * Model-facing whole-list replacement. Each call appends a `todo/write` snapshot to the calling
 * agent's session; replay is last-write-wins, and UIs render from session events. A non-agent
 * caller has no owning list and is rejected. Named exports preserve loader injection metadata.
 * @module @deepseek-ai/dsh-tool-todo
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { z as zod } from 'zod'
import type { ZodType } from 'zod'
import type { ContextFormed } from '@deepseek-ai/dsh-llm'
declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'todo-reminder': { kind: 'todo-reminder' } & ContextFormed
  }
}

import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type { TodoItem } from './types.ts'
// Type-only: resolves the required ctx.sessionProjections service declaration.
import type {} from '@deepseek-ai/dsh-session-projection'
import {
  DEFAULT_MAX_REMINDER_CHARS,
  DEFAULT_REMINDER_INTERVAL_STEPS,
  installTodoReminder,
  MIN_REMINDER_CHARS,
  TODO_WRITE_TOOL_NAME,
  todoItemSchema,
} from './reminder.ts'
// The `todos` projection-key declaration lives in src/types.ts (its one home);
// this re-export projects the type face onto the package root AND keeps the
// module edge in the emitted index.d.ts, so aggregate programs consuming the
// declarations still receive the SessionProjectionMap merge.
export type * from './types.ts'

export const name = 'tool-todo'
export const inject = ['tools', 'sessionProjections']

/** The valid {@link TodoItem} statuses, as a runtime set for input narrowing. */
const STATUSES = ['pending', 'in_progress', 'completed'] as const

/** Advisory stale-list reminder configuration. */
export interface ReminderConfig {
  /** Whether to inject stale-list update reminders on accepted steps; defaults to false. */
  enabled?: boolean
  /** Completed model steps (`assistant/message` events) between reminders; defaults to 64. */
  intervalSteps?: number
  /** Maximum characters in one complete model-visible reminder; defaults to 16384. */
  maxReminderChars?: number
}

/** Model-facing todo tool configuration. */
export interface Config {
  /**
   * Required deployment choice for whether several todos may be `in_progress` at once. True suits
   * agents that run work concurrently — subagents, background commands, workflow fan-out — and the
   * description then instructs the model to mark every actively worked task. False restores the
   * single-active discipline: the description asks for exactly one, and a call marking more is
   * rejected.
   */
  allowParallelInProgress: boolean
  /** Optional stale-list update reminder policy; disabled by default until opted in. */
  reminder?: ReminderConfig
}

/** Schemastery configuration for the todo tool consumer. */
export const Config: z<Config> = z.object({
  allowParallelInProgress: z.boolean().required(),
  reminder: z.object({
    enabled: z.boolean().default(false),
    intervalSteps: z.number()
      .step(1)
      .min(1)
      .max(Number.MAX_SAFE_INTEGER)
      .default(DEFAULT_REMINDER_INTERVAL_STEPS),
    maxReminderChars: z.number()
      .step(1)
      .min(MIN_REMINDER_CHARS)
      .max(Number.MAX_SAFE_INTEGER)
      .default(DEFAULT_MAX_REMINDER_CHARS),
  }).default({}),
})

const DESCRIPTION_HEAD =
  'Record and update a task list to plan multi-step work and show progress; skip it for trivial '
  + 'single-step tasks. Add one todo per concrete step before you start. '

const DESCRIPTION_PARALLEL =
  'While work remains, keep the todos being worked on `in_progress`, several only when work runs in parallel. '

const DESCRIPTION_SINGLE =
  'While work remains, keep exactly one todo `in_progress`. '

const DESCRIPTION_TAIL = 'Mark each todo `completed` as soon as it is done.'

/**
 * The model-facing description for one activation. The active-status clause is the only part that
 * varies, because it is the only instruction the parallel policy changes.
 * @param allowParallel - whether several todos may be `in_progress` at once.
 * @returns the composed tool description.
 */
function describe(allowParallel: boolean): string {
  return DESCRIPTION_HEAD
    + (allowParallel ? DESCRIPTION_PARALLEL : DESCRIPTION_SINGLE)
    + DESCRIPTION_TAIL
}

/**
 * Validate the value constraints the ParameterSchemaSpec can't express and build the canonical {@link
 * TodoItem}[]: trimmed non-empty unique content, and at most one `in_progress` item unless the
 * deployment allows parallel work. The registry has already enforced the status enum and rejected
 * unknown item keys (`additionalProperties: false` — the logged snapshot must equal what the model
 * believes it wrote, so a nested/extended item shape fails loud at the schema boundary instead of
 * silently flattening); the cast below records that guarantee.
 * @param raw - the model-supplied list, already schema-checked.
 * @param allowParallel - whether several items may be `in_progress` at once.
 * @returns the canonical list.
 */
function toTodoList(raw: { content: string; status: string }[], allowParallel: boolean): TodoItem[] {
  const todos: TodoItem[] = []
  const seen = new Set<string>()
  let active = 0
  for (const [index, item] of raw.entries()) {
    const content = item.content.trim()
    if (content.length === 0) {
      throw new ToolArgsError([`todos[${index}].content must be a non-empty string`])
    }
    if (seen.has(content)) {
      throw new ToolArgsError([`todos[${index}].content duplicates ${JSON.stringify(content)}`])
    }
    seen.add(content)
    if (item.status === 'in_progress') active++
    todos.push({ content, status: item.status as TodoItem['status'] })
  }
  if (!allowParallel && active > 1) {
    throw new ToolArgsError([`at most one task may be in_progress (got ${active})`])
  }
  return todos
}

/** Wire payload schema of the `todos` projection (whole list or pre-first-write null). */
const todosProjectionSchema: ZodType<TodoItem[] | null> = zod.union([
  zod.array(todoItemSchema),
  zod.null(),
])

/**
 * Register the `todo_write` tool on `ctx.tools` and the `todos` unit on
 * `ctx.sessionProjections`.
 * @param ctx - registrant context carrying the tool and session-projection registries.
 * @param config - deployment's explicit todo policy.
 * @returns when the plugin is ready.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const allowParallel = config.allowParallelInProgress
  // Standing-plan fold: latest whole todo/write list, cleared by the next
  // turn/start (turn/end keeps the finished checklist visible); null before the
  // first write or after a later turn begins; every other event returns the
  // same state reference.
  await ctx.sessionProjections.register<'todos', TodoItem[] | null>({
    key: 'todos',
    stateSchema: todosProjectionSchema,
    init: () => null,
    apply: (state, event) => {
      if (event.type === 'todo/write') return event.data.todos
      if (event.type === 'turn/start') return null
      return state
    },
    wire: { viewSchema: todosProjectionSchema, view: state => state, summary: false },
    stateVersion: 2,
  })
  ctx.tools.register(defineTool({
    name: TODO_WRITE_TOOL_NAME,
    description: describe(allowParallel),
    parameters: {
      todos: {
        type: 'array',
        required: true,
        description: 'The COMPLETE task list, replacing any previous list.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            content: { type: 'string', required: true, description: 'What the task is — a short imperative line.' },
            status: {
              type: 'string',
              required: true,
              enum: [...STATUSES],
              description: 'pending (not started) | in_progress (now) | completed (done).',
            },
          },
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          todos: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                content: { type: 'string', required: true },
                status: { type: 'string', required: true, enum: [...STATUSES] },
              },
            },
          },
          counts: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              pending: { type: 'integer', required: true },
              inProgress: { type: 'integer', required: true },
              completed: { type: 'integer', required: true },
            },
          },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `Updated todo list: ${value.counts.pending} pending, ${value.counts.inProgress} in progress, ${value.counts.completed} completed.`,
      }],
    },
    execute(args, exec) {
      const todos = toTodoList(args.todos, allowParallel)
      if (!exec.agent) {
        // The list is per-agent-session state; a non-agent caller (no owning
        // session) has nowhere to write it. Reject rather than silently no-op.
        throw new ToolContextUnavailableError('todo_write requires an owning agent session')
      }
      exec.agent.session.append('todo/write', { todos })
      const count = (status: TodoItem['status']): number => todos.filter(t => t.status === status).length
      return Promise.resolve({
        todos: todos.map(todo => ({ content: todo.content, status: todo.status })),
        counts: {
          pending: count('pending'),
          inProgress: count('in_progress'),
          completed: count('completed'),
        },
      })
    },
    presentCall: args => ({ card: 'generic', title: 'Update todo list', kind: 'other', rawInput: args.todos }),
  }))

  const reminder = config.reminder as Required<ReminderConfig>
  if (reminder.enabled) {
    await installTodoReminder(ctx, reminder)
  }
}
```

### 6.1 插件基本结构

`index.ts` 是 DeepSeek Harness 待办插件的入口。它注册了模型可调用的 `todo_write` 工具。**每次调用提交整份待办列表**，写入当前 agent 的会话日志。界面通过会话事件计算当前应该显示的列表。

我们先简单的看看， tool-todo插件的加载：

- `name` 变量声明了插件名为 `tool-todo`
- `inject` 声明了插件依赖 `tools` 和 `sessionProjections` 两个 Cordis 服务。
- 插件在加载时，`apply()` 先注册 `todos` 会话投影，再注册 `todo_write` 工具，最后按配置决定是否启用提醒。`allowParallelInProgress` 是必填布尔值，同时影响模型看到的工具描述和实际参数校验。 

接下来简单的看看，一次 `todo_write` 调用是如何执行的？

1. **校验输入结构。** `defineTool()` 先按 `parameters` 生成的 JSON Schema 校验输入。`todos` 必须是数组。每项只允许 `content` 和 `status` 两个字段，状态为 `pending`（待开始）、`in_progress`（进行中）或 `completed`（已完成）。 [工具参数校验源码](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/core/tools/src/schema.ts#L580-L604)
2. **规范化并检查内容。** `toTodoList()` 去掉任务描述首尾的空白，拒绝空描述和去空白后重复的描述。关闭并行时，模型描述要求有剩余工作时保持**恰好一个**进行中任务，代码实际限制为**最多一个**。
3. **写入会话并返回结果。** `exec.agent` 缺失时，工具抛出 `ToolContextUnavailableError`。成功时，工具向该 agent 的会话追加 `todo/write` 事件，返回完整列表和三种状态的计数， 再由 `output.render` 把计数渲染成一句给模型看的文本。


最后简单的看看，界面显示和提醒是如何更新的？

`todos` 投影可以理解成一个按顺序处理会话事件的函数。它最初为 `null`， 遇到 `todo/write` 就采用事件里的整份列表。`turn/end` 会保留列表，所以本轮结束后还能看到完成情况。下一次 `turn/start` 将投影重置为 `null`，历史写入事件仍保留在会话日志里。

提醒默认是关闭的。启用后，`reminder.ts` 用独立的投影跟踪最近一次写入的列表是否还有未完成项，以及自上次写入或提醒以来经过了多少条 `assistant/message`。达到阈值（默认 64 条）且 `todo_write` 仍可用时，它会在下一个获准的模型步骤中加入提醒。这个投影可以跨轮次跟踪未完成项，因此即使界面的待办列表已经重置，后续仍可能触发提醒。

### 6.2 代码解析

#### 1、定义 ReminderConfig 接口

```typescript
/** Advisory stale-list reminder configuration. */
export interface ReminderConfig {
  /** Whether to inject stale-list update reminders on accepted steps; defaults to false. */
  enabled?: boolean
  /** Completed model steps (`assistant/message` events) between reminders; defaults to 64. */
  intervalSteps?: number
  /** Maximum characters in one complete model-visible reminder; defaults to 16384. */
  maxReminderChars?: number
}
```
`ReminderConfig` 接口，用来描述**待办列表长时间未更新时，如何提醒模型**。三个属性后面的 `?` 都表示配置时可以省略该属性。
三个字段的含义分别是：

1. enabled，默认值为false，含义：是否启用提醒
2. intervalSteps，默认值为64，含义：从上次写入待办列表或发出提醒开始，累计多少条 `assistant/message` 事件后可以再次提醒。
3. maxReminderChars，默认值是16384，含义：一条完整提醒的长度上限，按 JavaScript 字符串的 `.length` 计算，包含固定提示语和待办列表片段。

#### 2、定义Config接口

```typescript
export interface Config {
  allowParallelInProgress: boolean
  /** Optional stale-list update reminder policy; disabled by default until opted in. */
  reminder?: ReminderConfig
}
```
这段代码定义了 `tool-todo` 插件的配置接口 `Config`，包含下面两个参数。

- **`allowParallelInProgress: boolean`** 控制同一份列表里能有几个任务同时标记为 `in_progress`。
    - 设为 `true` 时，允许多个任务同时标记为进行中，适合代理并行处理多项工作的场景。
    - 设为 `false` 时，最多允许一个正在进行中的任务，提交两个就会报错。工具描述也会随配置变化，告诉模型应如何标记进行中的任务。
- **`reminder?: ReminderConfig`** 控制待办列表长时间未更新时是否提醒模型，以及提醒的间隔和长度。`?` 表示这个字段可以省略，省略时提醒默认关闭。

举个例子，`{ allowParallelInProgress: false }` 就是一份完整的最小配置，表示最多一个任务处于进行中，并使用默认关闭的提醒策略。

另外，还有一个问题，这个Config的配置信息，在插件运行时，是如何获取到实际的配置值的呢？

在`apply(ctx, config)` 函数里的小写 **`config` 是 Cordis 启动插件时传进来的配置对象**。它的值来自生效配置中 `tool-todo` 条目的 `config:`，并在传入前由插件导出的 `Config` 校验和补齐默认值。

比如，仓库的基础组合包里就有这一项。 [基础组合包配置](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/bundle/base/cordis.patch.yml#L459-L462)

```yaml
- id: tool-todo
  name: '@deepseek-ai/dsh-tool-todo'
  config:
    allowParallelInProgress: true
```

当这个插件条目生效，且配置没有被后续配置层覆盖时，`apply()` 收到的对象如下。

```json
{
  "allowParallelInProgress": true,
  "reminder": {
    "enabled": false,
    "intervalSteps": 64,
    "maxReminderChars": 16384
  }
}
```

这里的 `true` **来自 YAML**，三个 `reminder` 字段的值**来自 Schema 的默认值**。

对于具体的 `dsh` profile，profile 自己的 `cordis.patch.yml`、`$DSH_HOME/cordis.patch.yml` 和命令行 `--patch` 都可以覆盖组合包里的值。比如 `pnpm dsh --profile web --dump-config` 会显示合并后的配置树，并用注释标出来源文件。Schema 的默认值在插件加载时补齐。

#### 3、todo_write 的工具描述片段

```typescript
const DESCRIPTION_HEAD =
  'Record and update a task list to plan multi-step work and show progress; skip it for trivial '
  + 'single-step tasks. Add one todo per concrete step before you start. '

const DESCRIPTION_PARALLEL =
  'While work remains, keep the todos being worked on `in_progress`, several only when work runs in parallel. '

const DESCRIPTION_SINGLE =
  'While work remains, keep exactly one todo `in_progress`. '

const DESCRIPTION_TAIL = 'Mark each todo `completed` as soon as it is done.'

function describe(allowParallel: boolean): string {
  return DESCRIPTION_HEAD
    + (allowParallel ? DESCRIPTION_PARALLEL : DESCRIPTION_SINGLE)
    + DESCRIPTION_TAIL
}
```
代码中的四个常量，用来告诉模型何时使用待办列表，以及如何更新任务状态。
在describe()函数中， 会按开头 → 进行中规则 → 结尾的顺序进行拼接。allowParallelInProgress 为 true 时选用 DESCRIPTION_PARALLEL，为 false 时选用 DESCRIPTION_SINGLE。拼接结果就是模型看到的工具说明。

#### 4、apply(ctx, config)插件入口

在插件加载时，`apply()` 会分别注册 `todos` 会话投影和 `todo_write` 工具，并按配置启用提醒。工具调用通过结构校验后才会进入 `execute()`。参数通过业务校验且调用有所属 Agent 时，工具就把列表写入该 Agent 的会话。

```typescript
await ctx.sessionProjections.register<'todos', TodoItem[] | null>({
    key: 'todos',
    stateSchema: todosProjectionSchema,
    init: () => null,
    apply: (state, event) => {
      if (event.type === 'todo/write') return event.data.todos
      if (event.type === 'turn/start') return null
      return state
    },
    wire: { viewSchema: todosProjectionSchema, view: state => state, summary: false },
    stateVersion: 2,
  })
```
上面的这段代码的作用是：注册 todos 会话投影，我们来看看具体的字段含义是什么：

-  key: 'todos'，含义是：给投影起名。客户端用 useProjection('todos') 读取这个投影。
-  stateSchema，含义是：用 Zod 约束投影状态，允许 TodoItem[] 或 null。
-  init: () => null，初始状态为 null，表示还没有写入本轮待办。
-  apply(state, event)	函数表示每来一条会话事件，计算下一步状态。
    - 遇到 todo/write 就采用事件里的整份列表
    - 遇到 turn/start 就重置为 null
-  `wire` 定义客户端收到的投影视图。这里 `view` 直接返回状态，`summary: false` 表示会话列表的摘要省略 `todos`，打开会话后可以从完整投影中读取。

`todo/write` 和 `turn/start`  事件分别代表了什么含义呢？

它们都是 **会话事件（`SessionEvent`）**，也就是写入会话日志的记录。`turn/start` 由 Agent 核心循环写入，`todo/write` 由待办插件写入。
下面看看这两个事件各自表示什么。

- `turn/start`，表示 **Agent 开始新一轮处理。** 一轮可以包含多次模型调用和工具执行。这个事件在处理本轮第一个模型步骤之前写入。
-  `todo/write` ， 表示 **`todo_write` 工具成功提交了一份待办列表。** 每提交一次，就追加一条事件，记录当时的整份列表。 

待办投影通过 `event.type` 区分这两种记录。遇到 `turn/start`，它把待办面板的当前值重置为 `null`。遇到 `todo/write`，它就用该事件的 `data.todos` 作为新的当前值。

这里，让我们思考一个问题：第一轮模型提交 `[A, B]`，会话投影变成 `[A, B]`  ，但是 A和B没有完成；下一轮开始，会话投影就会变为null，此时A和B就会丢失吗？

**A 和 B 还在之前那条 `todo/write` 事件里，各自的状态也保留着。** 下一轮开始后，待办面板会清空，即使两项都还没完成。重新打开会话时，`todos` 按事件顺序恢复。如果最后一条影响它的事件是 `turn/start`，读到的仍是 `null`。

如果模型要在新一轮继续跟踪 A 和 B，就需要再次调用 `todo_write`，把它们提交到新一轮的完整列表中。

或者如果启用了待办提醒（默认关闭），独立的 `todoReminder` 投影会跨轮次保留对未完成列表的跟踪，满足条件时提醒模型更新列表。

```typescript
ctx.tools.register(defineTool({
    name: TODO_WRITE_TOOL_NAME,
    description: describe(allowParallel),
    // 省略
})
)
```
上面的代码片段用于定义并注册 todo_write 工具。
defineTool({...}) 描述模型能怎样调用工具，ctx.tools.register(...) 把它注册到工具服务。
description: describe(allowParallel) 根据配置生成模型看到的并行或单任务说明。
parameters 定义输入格式。调用必须传一个 todos 数组，并且每项必须有字符串 content 和合法的 status。additionalProperties: false 表示会拒绝条目里的额外字段。
模型每次传的是完整的替换列表，所以想保留的旧条目也要放进这次的 todos。

```typescript
 execute(args, exec) {
      const todos = toTodoList(args.todos, allowParallel)
      if (!exec.agent) {
        // The list is per-agent-session state; a non-agent caller (no owning
        // session) has nowhere to write it. Reject rather than silently no-op.
        throw new ToolContextUnavailableError('todo_write requires an owning agent session')
      }
      exec.agent.session.append('todo/write', { todos })
      const count = (status: TodoItem['status']): number => todos.filter(t => t.status === status).length
      return Promise.resolve({
        todos: todos.map(todo => ({ content: todo.content, status: todo.status })),
        counts: {
          pending: count('pending'),
          inProgress: count('in_progress'),
          completed: count('completed'),
        },
      })
    }
```
上面的代码片段表示：执行一次工具调用。

工具参数通过结构校验后，execute(args, exec) 函数将按以下顺序执行：

1. 规范化列表。 toTodoList(args.todos, allowParallel) 该函数的作用是：去掉任务描述首尾的空白，检查空描述和重复描述，并在关闭并行时拒绝多项 in_progress。
2. 确定所属会话。 exec.agent 提供调用方 agent。缺少它时，工具抛出 ToolContextUnavailableError，因为无法确定要写入哪个会话。
3. 追加会话事件。 exec.agent.session.append('todo/write', { todos }) 把规范化后的完整列表追加到会话日志。这样，我们就可以发现：前面注册的 todos 会话投影处理这条事件后，就得到新的当前列表。
4. 统计并返回。 count() 用 filter() 分别计算三种状态的数量。execute() 用 Promise.resolve(...) 返回规范化的列表和计数。

举个例子，提交一项已完成任务和一项进行中任务后，返回的 counts 是 { pending: 0, inProgress: 1, completed: 1 }。

```typescript
 const reminder = config.reminder as Required<ReminderConfig>
  if (reminder.enabled) {
    await installTodoReminder(ctx, reminder)
  }
```
上面的这段代码的作用是：按照配置决定是否启用提醒
最后，config.reminder as Required<ReminderConfig> 告诉 TypeScript，配置加载后提醒字段已经由 schema 补齐。实际填默认值的是前面的 Config。
只有 reminder.enabled 为 true，插件才会调用并等待 installTodoReminder(ctx, reminder)，安装跟踪未完成待办和提醒间隔的逻辑。


#### 5、一个重要的开发陷阱

对于该类型的命名空间插件，不应该再添加：

```typescript
export default apply
```

因为 Cordis Loader 可能优先解析默认导出，从而丢失同级的 `name`、`inject`、`Config` 等信息。

DeepSeek Harness 官方曾经因此出现 ACP 插件加载异常，并专门编写了事故复盘。

参考：[官方事故复盘：export default 丢失 inject](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/docs/postmortem/0001-acp-default-export-drops-inject.zh.md)。

### 6.3 会话日志

会话日志保存在哪个文件中呢？我们就用第 5.3 节那份 A、B 待办来对照实际日志。

DeepSeek Harness 默认把每个会话的事件日志单独保存在 **`$DSH_HOME/sessions`** 下，新建会话默认使用下面的路径：

```text
$DSH_HOME/sessions/<项目目录>/<会话ID>/session.v4.jsonl.zstd
```

- **`$DSH_HOME`** 默认是 `~/.dsh`，在 Windows 上通常是 `%USERPROFILE%\.dsh`。
- **项目目录**根据会话的工作目录生成。没有工作目录时用 `_no-cwd`。会话 ID 会编码成安全的目录名。
- **`.jsonl.zstd`** 表示用 Zstandard 压缩的 JSONL。关闭压缩后，文件名是 `session.v4.jsonl`。

下面是使用本地模拟模型生成的完整测试会话日志。第 5.3 节投影表中的事件序号都可以在这里找到。

```json
{"type":"session","version":4,"id":"todo-log-demo","createdAt":1796351321909,"isSeeded":false,"delegationDepth":0}
{"type":"agent/inbox/spliced","seq":0,"time":1796351321912,"data":{"target":"next-turn","start":0,"inserted":[{"content":[{"type":"text","text":"Track unfinished tasks A and B."}],"source":{"kind":"user"},"role":"user","id":"bf483ebf-2bb4-473f-96dc-0fb6b1b02940"}]}}
{"type":"turn/start","seq":1,"time":1796351321913,"data":{"turn":1}}
{"type":"agent/inbox/spliced","seq":2,"time":1796351321913,"data":{"target":"next-turn","start":0,"removedCount":1,"inserted":[]}}
{"type":"step/start","seq":3,"time":1796351321914,"data":{"turn":1,"step":1}}
{"type":"system/message","seq":4,"time":1796351321915,"data":{"turn":1,"step":1,"message":{"role":"system","content":[{"type":"text","text":"You are an AI agent powered by DeepSeek Harness."}],"source":{"kind":"system-prompt","sections":[{"name":"harness:identity","order":-1000,"state":"active","contentIndex":0}]},"id":"7363ca3e-4a0c-4d62-9c14-d703ee0ef119"}},"surfaceOp":"append"}
{"type":"user/message","seq":5,"time":1796351321915,"data":{"content":[{"type":"text","text":"Track unfinished tasks A and B."}],"source":{"kind":"user"},"role":"user","id":"bf483ebf-2bb4-473f-96dc-0fb6b1b02940"},"surfaceOp":"append"}
{"type":"request/header","seq":6,"time":1796351321915,"data":{"header":{"config":{"provider":"mock","model":"mock"},"tools":[{"name":"todo_write","description":"Record and update a task list to plan multi-step work and show progress; skip it for trivial single-step tasks. Add one todo per concrete step before you start. While work remains, keep the todos being worked on `in_progress`, several only when work runs in parallel. Mark each todo `completed` as soon as it is done.","parameters":{"type":"object","properties":{"todos":{"type":"array","description":"The COMPLETE task list, replacing any previous list.","items":{"type":"object","additionalProperties":false,"properties":{"content":{"type":"string","description":"What the task is — a short imperative line."},"status":{"type":"string","description":"pending (not started) | in_progress (now) | completed (done).","enum":["pending","in_progress","completed"]}},"required":["content","status"]}}},"required":["todos"]}}]},"reason":"initial"}}
{"type":"request/context","seq":7,"time":1796351321915,"data":{"provider":"mock","model":"mock"}}
{"type":"assistant/message","seq":8,"time":1796351321916,"data":{"turn":1,"step":1,"message":{"role":"assistant","content":[{"type":"tool-call","id":"todo-demo-1","name":"todo_write","arguments":"{\"todos\":[{\"content\":\"A\",\"status\":\"in_progress\"},{\"content\":\"B\",\"status\":\"pending\"}]}"}],"source":{"kind":"model","provider":"mock","model":"mock"},"id":"0acf6f26-c1b4-4d0c-901f-828fa1135c40"},"usage":{"inputTokens":10,"outputTokens":5},"stream":[{"type":"chunk","time":1796351321916,"chunk":{"type":"block-start","index":0,"blockType":"tool-call"}},{"type":"tool-call-chunks","time0":1796351321916,"index":0,"dt":[],"id":"todo-demo-1","name":"todo_write","args":["{\"tod"]},{"type":"tool-call-chunks","time0":1796351321916,"index":0,"dt":[],"id":"todo-demo-1","args":["os\":[{\"content\":\"A\",\"status\":\"in_progress\"},{\"content\":\"B\",\"status\":\"pending\"}]}"]},{"type":"chunk","time":1796351321916,"chunk":{"type":"block-end","index":0,"block":{"type":"tool-call","id":"todo-demo-1","name":"todo_write","arguments":"{\"todos\":[{\"content\":\"A\",\"status\":\"in_progress\"},{\"content\":\"B\",\"status\":\"pending\"}]}"}}},{"type":"chunk","time":1796351321916,"chunk":{"type":"usage","usage":{"inputTokens":10,"outputTokens":5}}},{"type":"chunk","time":1796351321916,"chunk":{"type":"finish","reason":{"kind":"tool-calls"}}}]},"surfaceOp":"append"}
{"type":"tool/call","seq":9,"time":1796351321917,"data":{"turn":1,"step":1,"callId":"todo-demo-1","name":"todo_write","arguments":"{\"todos\":[{\"content\":\"A\",\"status\":\"in_progress\"},{\"content\":\"B\",\"status\":\"pending\"}]}"}}
{"type":"todo/write","seq":10,"time":1796351321917,"data":{"todos":[{"content":"A","status":"in_progress"},{"content":"B","status":"pending"}]}}
{"type":"tool/result","seq":11,"time":1796351321918,"data":{"turn":1,"step":1,"message":{"role":"tool","source":{"kind":"tool","callId":"todo-demo-1"},"toolCallId":"todo-demo-1","content":[{"type":"text","text":"Updated todo list: 1 pending, 1 in progress, 0 completed."}],"isError":false,"id":"58328755-ce05-4710-b302-46469d7edc3e"}},"sourceEventSeqs":[9],"surfaceOp":"append"}
{"type":"step/end","seq":12,"time":1796351321918,"data":{"turn":1,"step":1}}
{"type":"step/start","seq":13,"time":1796351321918,"data":{"turn":1,"step":2}}
{"type":"assistant/message","seq":14,"time":1796351321919,"data":{"turn":1,"step":2,"message":{"role":"assistant","content":[{"type":"text","text":"A and B are unfinished."}],"source":{"kind":"model","provider":"mock","model":"mock"},"id":"4a4feb67-ba07-4c01-a156-236974b406d4"},"usage":{"inputTokens":10,"outputTokens":23},"stream":[{"type":"chunk","time":1796351321919,"chunk":{"type":"block-start","index":0,"blockType":"text"}},{"type":"text-chunks","time0":1796351321919,"index":0,"dt":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"texts":["A"," ","a","n","d"," ","B"," ","a","r","e"," ","u","n","f","i","n","i","s","h","e","d","."]},{"type":"chunk","time":1796351321919,"chunk":{"type":"block-end","index":0,"block":{"type":"text","text":"A and B are unfinished."}}},{"type":"chunk","time":1796351321919,"chunk":{"type":"usage","usage":{"inputTokens":10,"outputTokens":23}}},{"type":"chunk","time":1796351321919,"chunk":{"type":"finish","reason":{"kind":"stop"}}}]},"surfaceOp":"append"}
{"type":"step/end","seq":15,"time":1796351321919,"data":{"turn":1,"step":2}}
{"type":"turn/end","seq":16,"time":1796351321919,"data":{"turn":1,"reason":{"kind":"completed"}}}
{"type":"agent/inbox/spliced","seq":17,"time":1796351321921,"data":{"target":"next-turn","start":0,"inserted":[{"content":[{"type":"text","text":"Start a second turn."}],"source":{"kind":"user"},"role":"user","id":"faf74a35-ae50-4e2b-8897-664abad95bb3"}]}}
{"type":"turn/start","seq":18,"time":1796351321921,"data":{"turn":2}}
{"type":"agent/inbox/spliced","seq":19,"time":1796351321921,"data":{"target":"next-turn","start":0,"removedCount":1,"inserted":[]}}
{"type":"step/start","seq":20,"time":1796351321922,"data":{"turn":2,"step":1}}
{"type":"user/message","seq":21,"time":1796351321922,"data":{"content":[{"type":"text","text":"Start a second turn."}],"source":{"kind":"user"},"role":"user","id":"faf74a35-ae50-4e2b-8897-664abad95bb3"},"surfaceOp":"append"}
{"type":"assistant/message","seq":22,"time":1796351321922,"data":{"turn":2,"step":1,"message":{"role":"assistant","content":[{"type":"text","text":"Continuing."}],"source":{"kind":"model","provider":"mock","model":"mock"},"id":"bf035771-d984-41d1-8374-7ec2114aadc5"},"usage":{"inputTokens":10,"outputTokens":11},"stream":[{"type":"chunk","time":1796351321922,"chunk":{"type":"block-start","index":0,"blockType":"text"}},{"type":"text-chunks","time0":1796351321922,"index":0,"dt":[0,0,0,0,0,0,0,0,0,0],"texts":["C","o","n","t","i","n","u","i","n","g","."]},{"type":"chunk","time":1796351321922,"chunk":{"type":"block-end","index":0,"block":{"type":"text","text":"Continuing."}}},{"type":"chunk","time":1796351321922,"chunk":{"type":"usage","usage":{"inputTokens":10,"outputTokens":11}}},{"type":"chunk","time":1796351321922,"chunk":{"type":"finish","reason":{"kind":"stop"}}}]},"surfaceOp":"append"}
{"type":"step/end","seq":23,"time":1796351321922,"data":{"turn":2,"step":1}}
{"type":"turn/end","seq":24,"time":1796351321922,"data":{"turn":2,"reason":{"kind":"completed"}}}
```
这是 JSONL 格式，每行都是一个独立的 JSON 对象。第一行是会话头，记录会话 ID、格式版本、创建时间等。后续每行记录一条事件，type 是事件类型，seq 是从 0 开始的事件序号，time 是毫秒时间戳，data 是该事件的数据。

结合第 5.3 节的表来看，`seq=9` 记录了 `todo_write` 工具调用。界面第一次显示 A、B 对应 `seq=10`，此时投影从 `todo/write` 事件中取出 `data.todos`。随后，`seq=11` 记录工具的返回结果，其中有 1 项待开始、1 项进行中、0 项已完成。

`seq=16` 结束第一轮时，面板仍显示这两项。`seq=18` 开始第二轮时，`todos` 重置为 `null`。要查看清空前写入的清单，回到 `seq=10` 的 `data.todos` 就能找到 A、B 及各自的状态。


## 七、reminder.ts：任务更新提醒机制

源码：[reminder.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/reminder.ts)

```typescript
/**
 * Advisory reminders for unfinished session todo lists that remain unchanged across model steps.
 * Activated by `dsh-tool-todo` when `config.reminder.enabled` is true.
 */

import type { Context } from '@deepseek-ai/cordis'
import { z as zod } from 'zod'
import type { PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { TodoItem } from './types.ts'

/** Model-facing name of the Todo replacement tool. */
export const TODO_WRITE_TOOL_NAME = 'todo_write'
/** Default completed assistant messages required between Todo writes or reminders. */
export const DEFAULT_REMINDER_INTERVAL_STEPS = 64
/** Default maximum character length for one complete model-visible reminder. */
export const DEFAULT_MAX_REMINDER_CHARS = 16 * 1024

const REMINDER_SOURCE_NAME = 'todo-reminder'

const REMINDER_GUIDANCE =
  'An open task list has remained unchanged while the work continued. Reconcile it with actual '
  + 'progress before proceeding when the list is still useful. Invoke `'
  + TODO_WRITE_TOOL_NAME
  + '` with `todos` set '
  + 'to the entire replacement array: move finished work to `completed` as soon as it finishes, '
  + 'mark work currently underway `in_progress`, and leave later work `pending`. Rebuild the array '
  + 'when its items no longer match the task. If tracking adds no value, clear the recorded list '
  + 'with `todos: []`. Keep this maintenance note out of the response to the user.'

const REMINDER_PREFIX = [
  '<system-reminder>',
  REMINDER_GUIDANCE,
  '',
  'Current todo list:',
].join('\n')
const REMINDER_SUFFIX = '</system-reminder>'
const TRUNCATION_NOTICE =
  '[todo items outside this excerpt omitted; rebuild or clear the list instead of guessing their contents]'

/** Minimum character cap required to retain fixed guidance and truncation marker. */
export const MIN_REMINDER_CHARS = [
  REMINDER_PREFIX,
  TRUNCATION_NOTICE,
  REMINDER_SUFFIX,
].join('\n').length

/** Runtime zod schema for one {@link TodoItem} projection entry. */
export const todoItemSchema = zod.object({
  content: zod.string(),
  status: zod.union([zod.literal('pending'), zod.literal('in_progress'), zod.literal('completed')]),
})

const todoReminderStateSchema = zod.object({
  unfinishedTodos: zod.array(todoItemSchema).nullable(),
  assistantMessagesSinceAnchor: zod.number(),
})

/** Resolved reminder configuration consumed when reminders are enabled. */
export interface ResolvedReminderConfig {
  intervalSteps: number
  maxReminderChars: number
}

function renderReminder(todos: readonly TodoItem[], maxChars: number): string {
  const lines = todos.map(
    (todo, index) => `${index + 1}. [${todo.status}] ${JSON.stringify(todo.content)}`,
  )
  const complete = [REMINDER_PREFIX, ...lines, REMINDER_SUFFIX].join('\n')
  if (complete.length <= maxChars) return complete

  const firstUnfinished = todos.findIndex(todo => todo.status !== 'completed')
  const before = lines.slice(0, firstUnfinished)
  const [anchor, ...after] = lines.slice(firstUnfinished) as [string, ...string[]]
  const kept: string[] = []
  let chars = MIN_REMINDER_CHARS
  const take = (line: string, prepend = false): boolean => {
    const lineChars = `\n${line}`.length
    if (chars + lineChars > maxChars) return false
    if (prepend) kept.unshift(line)
    else kept.push(line)
    chars += lineChars
    return true
  }
  if (take(anchor)) {
    const adjacent = before.at(-1)
    if (adjacent !== undefined) {
      if (take(adjacent, true)) before.pop()
      else before.length = 0
    }
    for (const line of after) {
      if (!take(line)) break
    }
    for (const line of before.reverse()) {
      if (!take(line, true)) break
    }
  }
  return [REMINDER_PREFIX, ...kept, TRUNCATION_NOTICE, REMINDER_SUFFIX].join('\n')
}

/**
 * Register the host-only `todoReminder` projection unit and pre-step reminder injection.
 * @param ctx - plugin context carrying the tool registry, session projections, and agent events.
 * @param config - resolved interval and character-limit settings.
 * @returns when the projection registration is ready.
 */
export async function installTodoReminder(
  ctx: Context,
  config: ResolvedReminderConfig,
): Promise<void> {
  const { intervalSteps: interval, maxReminderChars } = config

  const projectionReady = ctx.sessionProjections.register({
    key: 'todoReminder',
    stateVersion: 1,
    stateSchema: todoReminderStateSchema,
    init: () => ({
      unfinishedTodos: null,
      assistantMessagesSinceAnchor: 0,
    }),
    apply: (state, event) => {
      if (event.type === 'todo/write') {
        const todos = event.data.todos
        const unfinishedTodos = todos.some(todo => todo.status !== 'completed') ? todos : null
        return {
          unfinishedTodos,
          assistantMessagesSinceAnchor: 0,
        }
      }
      if (event.type === 'user/message' && event.data.source.kind === REMINDER_SOURCE_NAME) {
        return state.assistantMessagesSinceAnchor === 0
          ? state
          : { ...state, assistantMessagesSinceAnchor: 0 }
      }
      if (event.type === 'assistant/message' && state.unfinishedTodos !== null) {
        return {
          ...state,
          assistantMessagesSinceAnchor: state.assistantMessagesSinceAnchor + 1,
        }
      }
      return state
    },
  })

  // The outermost listener appends this snapshot after downstream pre-step context.
  ctx.on('agent/pre-step', async (
    { agent, signal },
    next,
  ): Promise<PreStepDecision> => {
    const projectionHandle = await projectionReady
    ctx.fiber.assertActive()
    const decision = await next()
    if (decision.kind === 'reject'
      || signal.aborted
      || ctx.tools.get(TODO_WRITE_TOOL_NAME, agent) === undefined) return decision

    const schedule = projectionHandle.stateOf(agent.session)
    const todos = schedule.unfinishedTodos
    if (todos === null || schedule.assistantMessagesSinceAnchor < interval) return decision

    const text = renderReminder(todos, maxReminderChars)
    return {
      ...decision,
      messages: [
        ...decision.messages,
        createUserMessage({
          content: [{ type: 'text', text }],
          source: {
            kind: REMINDER_SOURCE_NAME,
            form: 'snapshot',
            sections: [{ name: REMINDER_SOURCE_NAME, text }],
          },
        }),
      ],
    }
  }, { prepend: true })

  await projectionReady
}
```

### 7.1 模块说明

为什么在tool-todo插件中，需要这个任务更新提醒模块呢？因为Agent 在执行长时间任务时，可能出现以下问题：
假设Agent 已经创建了任务清单，并且连续调用了多个工具。 实际上任务已经完成了， 但是Agent 忘记更新任务状态，导致 UI 中始终显示任务正在执行。
为了解决这个问题，插件提供了可选的任务清单维护提醒（默认关闭）。

启用提醒后，如果最新清单还有未完成项，插件就会统计后续的 `assistant/message`。消息数量达到阈值（默认 64 条）后，提醒会随下一次符合条件的模型请求一起发出。模型可以按实际进度调用 `todo_write` 替换整份清单。

#### 1、会话事件决定何时提醒

那么，什么情况下会触发提醒呢？下面这些条件需要同时满足。

1. `reminder.enabled` 已启用。
2. 存在未完成的任务。
3. 自上次任务写入或提醒写入日志以来，`assistant/message` 的数量达到配置阈值。
4. 模型步骤获准且未取消，当前 Agent 的工具视图中可以查到 `todo_write`。

`installTodoReminder()` 注册了一个名为 `todoReminder` 的会话投影。这里的「投影」就是逐条读取会话事件，归纳出当前清单和计数。初始状态是 `unfinishedTodos: null`、计数为 `0`。

不同的会话事件触达的不同状态变化参考下面的这张表格：

| 会话事件 | 状态变化 |
| --- | --- |
| `todo/write` | 计数归零。只要还有一项未完成，就保留**整份**最新清单，包括已完成项。清单为空或全部完成时，设为 `null`。 |
| `assistant/message` | 清单仍有未完成项时，计数加一。 |
| 来源为 `todo-reminder` 的 `user/message` | 提醒已经写入日志，计数归零，清单继续保留。 |
| 其他事件，包括 `turn/start` | 保持当前状态。因此，提醒的节奏可以跨对话轮次延续。 |

例如，把 `intervalSteps` 设为 `2`，模型写入一份未完成的清单后，再产生两条 `assistant/message`，下一次满足上述条件的模型请求就会带上提醒。如果这期间再次调用 `todo_write`，即使写入相同清单，计数也会重新开始。

#### 2、提醒怎样进入模型请求

插件会监听 `agent/pre-step`事件，先用 `await next()` 取得下游的决定。只有步骤获准、未取消、当前 agent 仍可使用 `todo_write`，并且投影中的计数达到阈值，才会把提醒追加到 `decision.messages` 的末尾。
`<system-reminder>` 是正文里的标签，消息由 `createUserMessage()` 创建，实际角色为 `user`，来源标记为 `todo-reminder`。Agent 循环在构建请求前把它写成 `user/message` 事件，投影随后通过该事件重置计数。

#### 3、清单太长时保留哪些内容

`renderReminder()` 把每项渲染成类似 `2. [in_progress] "修复测试"` 的一行，用 `JSON.stringify()` 转义内容里的引号和换行。完整提醒能放进长度上限时就全部保留。超出上限时，按以下优先级保留一个连续片段，并保留原始编号。

1. 第一个未完成项。
2. 紧挨它前面的已完成项。
3. 后续条目，按原顺序加入。
4. 更早的已完成项，用剩余空间向前补齐。

长度上限默认为 **16,384**，按 JavaScript 字符串的 `.length` 计算，包含标签、固定指引和截断提示。如果连第一个未完成项的整行都放不下，提醒只保留固定指引和截断提示。指引会提示模型结合实际进度重建或清空清单，避免猜测被省略的内容。


### 7.2 源码解析

#### 1、四个常量

定义了发给模型的待办提醒文案，以及清单太长时附加的省略提示。

1. `REMINDER_GUIDANCE`：提醒正文，告诉模型如何用 `todo_write` 更新清单。`TODO_WRITE_TOOL_NAME` 在这里拼入实际工具名 `todo_write`。`todos` 要传入整份新清单，因此想保留的条目也要一并传入。
2. `REMINDER_PREFIX`：提醒的开头。`.join('\n')` 把 `<system-reminder>`、正文、空行和 `Current todo list:` 拼在一起。渲染时，待办条目接在标题下面。
3. `TRUNCATION_NOTICE`：完整提醒超过长度上限时，放在保留的待办条目之后，告诉模型当前看到的是清单片段。
4. `REMINDER_SUFFIX`：用 `</system-reminder>` 标记提醒正文结束。这对标签属于消息文本，消息角色由 `createUserMessage()` 设为 `user`。

插件会创建一条带有 `todo-reminder` 来源标识的用户角色消息，将其加入模型请求。 其内容大致如下：
```text
<system-reminder>

当前任务列表长时间没有更新。

请根据实际工作进度重新检查任务清单，
将已完成任务标记为 completed，
正在执行的任务标记为 in_progress。

当前任务列表：
1. [completed] "设计数据库"
2. [in_progress] "开发登录接口"
3. [pending] "编写测试"

</system-reminder>
```
这里有一个重要区别：虽然文本中使用 `<system-reminder>` 标签，但实际构造的是带有内部来源标识的 **user 角色消息**，并不是直接修改 System Prompt。
这是一种动态上下文注入机制。


#### 2、installTodoReminder函数

该函数分两步工作。先注册一个会话投影，用来保存最近一份仍有未完成项的清单，并统计它搁置了多少条助手消息。再注册一个模型调用前的监听器，到达阈值时，把提醒追加到本次请求的消息列表。

```typescript
 const projectionReady = ctx.sessionProjections.register({
    key: 'todoReminder',
    stateVersion: 1,
    stateSchema: todoReminderStateSchema,
    init: () => ({
      unfinishedTodos: null,
      assistantMessagesSinceAnchor: 0,
    }),
    apply: (state, event) => {
      if (event.type === 'todo/write') {
        const todos = event.data.todos
        const unfinishedTodos = todos.some(todo => todo.status !== 'completed') ? todos : null
        return {
          unfinishedTodos,
          assistantMessagesSinceAnchor: 0,
        }
      }
      if (event.type === 'user/message' && event.data.source.kind === REMINDER_SOURCE_NAME) {
        return state.assistantMessagesSinceAnchor === 0
          ? state
          : { ...state, assistantMessagesSinceAnchor: 0 }
      }
      if (event.type === 'assistant/message' && state.unfinishedTodos !== null) {
        return {
          ...state,
          assistantMessagesSinceAnchor: state.assistantMessagesSinceAnchor + 1,
        }
      }
      return state
    },
  })
```

在上面的代码中，`ctx.sessionProjections.register()` 注册名为 `todoReminder` 的投影，并返回一个异步注册结果 `projectionReady`。这里的「投影」可以理解为一个用会话日志计算出来的状态。
框架按会话维护这份状态，`init()` 提供起始值，`apply()` 根据接下来的事件计算新值。

在init()中维护了2个变量：

- `unfinishedTodos: null` 表示当前没有需要提醒的清单。有任意一项未完成时，该字段存的是**整份清单**，所以提醒也能展示已完成项。
- `assistantMessagesSinceAnchor: 0` 记录上次写入清单或记入提醒之后，已经累计了多少条助手消息。

下面来看看在apply()中，对于不同事件的不同处理方式：

-  `todo/write`事件，处理方式：用 `.some()` 判断新清单是否至少有一项 `pending` 或 `in_progress`。有就保留整份新清单，否则存 `null`。每次写入都会把计数归零，即使清单内容相同。
-  `user/message`事件，且 `source.kind === 'todo-reminder'`，处理方式：保留清单，只把计数归零。如果本来就是 `0`，直接返回原状态对象。
-  `assistant/message`事件，且当前有未完成清单，处理方式： 用 `{ ...state, assistantMessagesSinceAnchor: 原值 + 1 }` 生成新状态，清单沿用原值。
- 其他事件，处理方式：直接返回原状态。普通用户消息和 `turn/start` 都属于这一类，所以提醒计数可以跨对话轮次延续。 


```typescript
 ctx.on('agent/pre-step', async (
    { agent, signal },
    next,
  ): Promise<PreStepDecision> => {
    const projectionHandle = await projectionReady
    ctx.fiber.assertActive()
    const decision = await next()
    if (decision.kind === 'reject'
      || signal.aborted
      || ctx.tools.get(TODO_WRITE_TOOL_NAME, agent) === undefined) return decision

    const schedule = projectionHandle.stateOf(agent.session)
    const todos = schedule.unfinishedTodos
    if (todos === null || schedule.assistantMessagesSinceAnchor < interval) return decision

    const text = renderReminder(todos, maxReminderChars)
    return {
      ...decision,
      messages: [
        ...decision.messages,
        createUserMessage({
          content: [{ type: 'text', text }],
          source: {
            kind: REMINDER_SOURCE_NAME,
            form: 'snapshot',
            sections: [{ name: REMINDER_SOURCE_NAME, text }],
          },
        }),
      ],
    }
  }, { prepend: true })
```

在上面的代码片段中，监听器订阅 `agent/pre-step`事件，这是 agent 准备进入下一次模型调用时触发的事件。先 `await projectionReady` 拿到可用的投影句柄，再用 `ctx.fiber.assertActive()` 检查插件在异步等待期间是否仍处于有效状态。函数末尾的另一个 `await projectionReady` 让插件初始化也等到投影注册完成。

`agent/pre-step` 事件使用 Cordis 的 `waterfall` 中间件机制。`{ prepend: true }` 把这个监听器排到已有监听器前面。拿到投影句柄后，它通过 `await next()` 等待后续监听器处理，**等它们返回后才追加提醒**。因此，**监听器排在前面，提醒消息却排在下游准备好的消息之后**。

`next()` 返回后，只有同时满足以下条件才会生成提醒：

1. 步骤获准，即 `decision.kind === 'enter'`。
2. 步骤的取消信号 `signal` 尚未触发。
3. 当前 `agent` 的工具视图中可以查到 `todo_write`。
4. `projectionHandle.stateOf(agent.session)` 读出的清单还有未完成项，且计数 **大于或等于** `interval`。

如果存在任一条件不满足，就把下游的 `decision` 原样返回，也就是不会进行任务提醒。

`renderReminder(todos, maxReminderChars)` 生成包含固定指引和待办清单的正文。代码用 `...decision` 保留原决定的其余字段，再用 `[...decision.messages, 新提醒]` 创建一份新消息数组。新提醒由 `createUserMessage()` 创建，角色为 `user`。`source.kind: 'todo-reminder'` 标识消息来源，`form: 'snapshot'` 标记这是一份快照，`sections` 则在命名区段中记录同一段文本。

**重置计数的时点是提醒写入会话日志时。** Agent 循环在构建模型请求前，将这条提醒写成 `user/message` 事件。投影处理该事件时看到来源是 `todo-reminder`，才把计数归零。

例如，若 `intervalSteps = 2`，一次实际执行顺序是：

```text
写入一份未完成的清单        → 计数 0
写入第一条助手消息          → 计数 1
写入第二条助手消息          → 计数 2
下一个获准且满足条件的步骤  → 将提醒追加到 decision.messages
提醒写入会话日志            → 计数 0
发起模型请求并记录助手消息  → 计数 1
```

在最后再补充一个小小的知识点：
`agent/pre-step`事件 表示 Agent 即将开始下一次模型推理的生命周期阶段。

下图中的提醒监听器只在启用提醒时注册。

```text
Agent Loop 准备下一次模型请求
    │
    ▼
触发 agent/pre-step，提醒监听器等待下游决策
    ├─ 步骤被拒绝或取消 → 结束本次步骤
    └─ 步骤获准且未取消
           │
           ▼
       todo_write 可用，清单还有未完成项，且计数达标？
           ├─ 否 → 继续准备模型请求
           └─ 是 → 将提醒追加到 decision.messages
                       │
                       ▼
                   Agent Loop 将提醒写为 user/message，再构建并发出模型请求
```
这种设计与 Web 框架中的中间件、拦截器，以及 Spring AOP 的环绕通知有一定相似性。

---

## 八、总结

从 DeepSeek Harness 插件开发的学习角度看，我觉得 `tool-todo` 很适合作为读源码的起点。它的业务集中在维护一份待办清单，顺着一次 `todo_write` 调用，就能看清工具、会话和生命周期钩子是怎么配合的。

1. **工具是怎么注册和执行的？** `defineTool()` 定义工具的入参，`execute()` 处理清单并向所属会话写入事件。
2. **界面上的待办是怎么更新的？** `todo/write` 记录整份清单，`todos` 投影按事件顺序计算当前显示的列表。
3. **提醒是怎么进入模型请求的？** 启用提醒后，`agent/pre-step` 读取 `todoReminder` 的状态，满足条件时把提醒追加到本次请求的消息中。