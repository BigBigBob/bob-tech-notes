---
translation_id: dsh-tool-todo
description: "逐段閱讀 DeepSeek Harness 的 tool-todo 外掛，瞭解工具註冊、待辦投影、工作階段日誌和模型呼叫前的提醒機制。"
---

# DeepSeek Harness 原始碼分析：tool-todo 外掛

- **專案網址：** [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)
- **外掛目錄：** [packages/todo/tool-todo](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.2.3-alpha.3/packages/todo/tool-todo)
- **外掛名稱：** `@deepseek-ai/dsh-tool-todo`
- **本文分析版本** [`0.2.3-alpha.3`](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.3)

---

## 一、外掛功能概述

### 1.1 tool-todo 是什麼？

`tool-todo` 是 DeepSeek Harness 為 Agent 提供的外掛，用來規劃任務與追蹤進度。

假設你向 Agent 提出一個需求：

> 請用 FastAPI 和 MySQL 實作使用者註冊、登入與 JWT 身分驗證。

Agent Loop 收到使用者訊息後，會準備向 LLM 發出請求。
面對這類多步驟需求，LLM 可以把工作拆成一份清單，再由 Agent 執行模型發出的 `todo_write` 工具呼叫，寫入整份清單。

```text
? 分析專案目錄和已有相依
? 設計使用者資料庫模型
? 實作使用者註冊介面
? 實作登入及 JWT 認證
? 編寫介面測試
```

隨後，Agent 繼續執行任務。模型可以再次呼叫 `todo_write`，送出更新後的整份任務清單。

```text
? 分析專案目錄和已有相依
? 設計使用者資料庫模型
? 實作使用者註冊介面
? 實作登入及 JWT 認證
? 編寫介面測試
```

該外掛主要解決以下問題：

| 問題 | 解決方式 |
|---|---|
| Agent 如何規劃複雜任務？ | 建立結構化任務清單 |
| 使用者如何瞭解 Agent 的執行進度？ | 將任務狀態通過工作階段投影提供給 UI |
| Agent 如何記錄已經完成的工作？ | 更新任務狀態 |
| 恢復工作階段後如何找回任務記錄？ | 可以回放工作階段日誌查看歷史寫入。`turn/end` 保留目前待辦清單，下一次 `turn/start` 清空面板 |
| 長任務中 Agent 忘記更新清單怎麼辦？ | 可選的過時清單提醒機制 |

### 1.2 外掛的功能邊界

這裡先釐清兩個名稱。**`tool-todo` 是規劃任務與記錄狀態的外掛，`todo_write` 是它註冊的工具。**

下列工作由模型或 Agent 的其他部分處理。

- 自動拆解使用者需求；
- 自動執行任務；
- 檢查任務是否真正完成；
- 管理任務之間的相依關係；

怎麼拆解任務、何時更新狀態，主要由 LLM 決定。

閱讀程式碼時，`todo_write` 指工具，`tool-todo` 指提供這項工具的外掛。

---

## 二、專案目錄結構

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

接下來會閱讀 `src/` 的核心程式碼。各檔案的職責如下。

| 檔案 | 主要職責 | 
|---|---|
| [package.json](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/package.json) | 套件宣告、相依管理、模組匯出 | 
| [types.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/types.ts) | 領域模型、事件型別、投影型別 | 
| [index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/index.ts) | 外掛入口、設定宣告、工具註冊、投影註冊 | 
| [reminder.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/reminder.ts) | 任務更新提醒、生命週期監聽 | 
| [client.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/client.ts) | 用戶端型別匯出 | 
| `tests/` | 單元測試、集成測試、生命週期驗證 | 
| `locale/` | 外掛中繼資料國際化 | 

---

## 三、外掛完整工作流程

tool-todo 外掛的完整工作流程如下：

```text
【第一階段：外掛初始化】

Harness 啟動
    │
    ▼
Plugin Loader 載入 tool-todo 並執行 apply()
    │
    ├─ 1. 在 ctx.sessionProjections 中註冊 todos 投影
    ├─ 2. 在 ctx.tools 中註冊 todo_write 工具
    └─ 3. 啟用提醒時，註冊 todoReminder 投影和 agent/pre-step 監聽器

【第二階段：Agent 執行】

使用者需求
    │
    ▼
Agent Loop 寫入 turn/start，開始本輪處理
    │
    ▼
Agent Loop 發起 agent/pre-step
    ├─ 步驟被拒絕或取消 → 結束本次步驟
    └─ 步驟獲準且未取消
           │ 啟用提醒時，監聽器讀取 todoReminder，滿足條件就附上提醒
           ▼
       Agent Loop 發起模型請求
           │
           ▼
       若模型選擇呼叫 todo_write，Tool Runtime 查找工具定義
           │
           ▼
       按 parameters 驗證入參結構
           │
           ▼
       外掛的 execute() 呼叫 toTodoList() 執行業務驗證
           │
           ▼
       向所屬 Agent 的工作階段附加 todo/write，記錄整份清單
           ├─ 更新 todos 投影，供用戶端展示
           └─ 若啟用提醒，更新 todoReminder 投影並將計數歸零
```

對於上面的工作流程圖，我們需要特別注意三個地方。

1. **外掛初始化階段。** `apply()` 先註冊 `todos` 投影，再通過 `ctx.tools.register()` 註冊 `todo_write`。提醒啟用時，還會註冊 `todoReminder` 投影和 `agent/pre-step` 監聽器。
2. **工具執行階段。** Tool Runtime 找到工具定義後，先按 `parameters` 驗證輸入結構，再呼叫外掛的 `execute()` 做業務驗證。驗證通過後，工具才會附加 `todo/write` 事件。
3. **狀態更新階段。** `todos` 為用戶端提供目前清單，`todoReminder` 記錄仍有未完成項的清單及提醒計數。本輪後續的模型步驟會再次進入 `agent/pre-step`，由監聽器讀取當時的提醒狀態。

---

## 四、package.json：外掛套件宣告

原始碼：[package.json](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/package.json)

### 4.1 核心相依

| 相依套件 | 用途 |
|---|---|
| `@deepseek-ai/cordis` | 外掛框架、上下文、相依注入 |
| `@deepseek-ai/schemastery` | 外掛設定 Schema 定義與驗證 |
| `@deepseek-ai/dsh-tools` | 工具定義與註冊 |
| `@deepseek-ai/dsh-session` | 工作階段和事件模型 |
| `@deepseek-ai/dsh-session-projection` | 工作階段狀態投影 |
| `@deepseek-ai/dsh-agent` | Agent 型別及生命週期 |
| `@deepseek-ai/dsh-llm` | 模型訊息定義 |
| `zod` | 定義 `todos` 投影的狀態和用戶端檢視，以及 `todoReminder` 投影的主機端狀態 |

外掛把資料庫存取、工作階段管理和模型呼叫交給 Harness 提供的基礎服務。

### 4.2 模組匯出設計

外掛對外提供兩個主要入口：

| 匯入路徑 | 使用對象 |
|---|---|
| `@deepseek-ai/dsh-tool-todo` | Harness 主機端 |
| `@deepseek-ai/dsh-tool-todo/client` | 用戶端 |

主機入口提供執行邏輯，用戶端入口則提供型別宣告。用戶端可透過專屬入口取得型別。

### 4.3 dependencies、peerDependencies、devDependencies 分別代表了什麼？

| 欄位 | 回答的問題 | 這個套件裡的例子 |
|---|---|---|
| `dependencies` | **外掛自己執行要用什麼？** 安裝外掛時，套件管理工具會為它解析這些相依。 | `zod`。外掛用它為待辦投影定義執行階段 Schema。 |
| `peerDependencies` | **外掛要和主機的什麼版本配合？** 這裡宣告的是外掛能整合的相依版本。 | `@deepseek-ai/dsh-tools`。DeepSeek Harness 提供工具註冊服務，外掛把 `todo_write` 註冊進去。雙方需要用相容版本。 |
| `devDependencies` | **開發和測試外掛要用什麼？** 這些宣告服務於本包的開發環境。 | `@deepseek-ai/dsh-tool-testkit`。維護者用它測試工具。 |

**為什麼 `dsh-tools` 同時出現在 `peerDependencies` 和 `devDependencies`？** 兩份宣告分別服務不同對象。

- `peerDependencies` 對**安裝外掛的人**說：“你的 Harness 要使用和我相容的 `dsh-tools`。”
- `devDependencies` 對**維護外掛的人**說：“在儲存庫裡編譯、跑測試時，也給我準備一份 `dsh-tools`。”

所以同一個套件可以出現在兩處，分別用於和主機整合，以及在本機開發。

---

## 五、types.ts：領域模型與型別擴充

原始碼：[types.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/types.ts)

`types.ts` 集中定義三件事：待辦項目的格式、寫入工作階段日誌的事件資料，以及用戶端待辦投影的值型別。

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

### 5.1 TodoItem 資料模型

每一個 todo 任務僅包含 content 和 status 兩個欄位：

```typescript
interface TodoItem {
  content: string
  status: 'pending' | 'in_progress' | 'completed'
}
```

- content 欄位的含義表示：任務描述
- status 欄位的含義表示：任務狀態

`status` 支援三種狀態：`pending`（待執行）、`in_progress`（進行中）和 `completed`（已完成）。


#### 為什麼沒有 ID、優先級和建立時間？

你可能也會有這個疑問。外掛採用的是**整份清單替換**。

每次呼叫都要送出完整的任務清單。即使只更新一項，也要一併送出想保留的其他項目，因此不必維護用來定位單一項目的固定 ID。

此外，這種設計方法，不僅可以減少欄位，還可以帶來下面的幾點好處：

- 降低模型理解和呼叫工具的複雜度。
- 欄位更少，能減少單條待辦在工具參數中占用的 Token。
- 降低狀態管理複雜度。
- 避免不必要的業務設計。

### 5.2 TypeScript 模組擴充（Module Augmentation）

第一個 `declare module` 使用 TypeScript 的模組擴充，將 `'todo/write': { todos: TodoItem[] }` 加入既有的 `SessionEventMap`。
外掛呼叫 `session.append('todo/write', { todos })` 時，編譯器就可以檢查資料是否符合該事件的型別。

第二個 `declare module` 擴充 `SessionProjectionMap`，為 `todos` 宣告投影型別。投影就是按順序處理工作階段事件後算出的目前值。

如果框架提供可擴充的介面，外掛就能從自己的模組加入事件型別。這是外掛開發常用的擴充方式。

```typescript
interface SessionEventMap {
  // 框架已有的事件型別
}
```

`declare module` 的作用在於 TypeScript 型別系統。工作階段事件的寫入和投影的註冊仍由 `index.ts` 的執行階段程式碼負責。

### 5.3 SessionEventMap 和 SessionProjectionMap

**這兩個 `Map` 都是 TypeScript 介面，寫的是「哪個名字對應哪種資料」，即看到一個鍵名，TypeScript 就知道與它關聯的值應該是什麼型別。** `SessionEventMap` 管日誌裡的**事件**，`SessionProjectionMap` 管介面可讀取的**狀態**。

假設 Agent 在第一輪呼叫 `todo_write`，送出了兩項待辦。A 正在進行（`in_progress`），B 尚未開始（`pending`）。

| 這一步發生了什麼 | 日誌附加的事件 | 此時介面讀到的 `todos` |
|---|---|---|
| 第一輪開始 | `seq=1` 的 `turn/start` | `null` |
| 寫入待辦清單 | `seq=10` 的 `todo/write`，攜帶 A 和 B | A 進行中，B 待開始 |
| 第一輪結束 | `seq=16` 的 `turn/end` | 仍顯示 A 進行中、B 待開始 |
| 第二輪開始 | `seq=18` 的 `turn/start` | `null` |

- **`SessionEventMap` 給中間一列規定格式（事件）。** 當你呼叫 `session.append('todo/write', data)`，TypeScript 查這個介面，就可以知道 `data` 必須是 `{ todos: TodoItem[] }`。
- **`SessionProjectionMap` 給右邊一列規定型別（介面顯示的 `todos`）。** 投影的值是 `TodoItem[] | null`。用戶端呼叫 `useProjection('todos')` 時，回傳型別是 `SessionProjectionMap['todos'] | undefined`。投影尚未註冊或用戶端還沒收到這個鍵時，讀到 `undefined`。表裡的 `null` 表示本輪還沒寫入清單，顯式送出 `todo_write({ todos: [] })` 後讀到的是空陣列 `[]`。 [用戶端讀取投影的型別定義](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/api/session-controller/src/client/sessions/projection-store.ts#L29-L45)

兩個介面只參與型別檢查。真正把中間一列變成右邊一列的是外掛的執行階段程式碼。表裡的 `seq` 對應第 6.3 節同一份工作階段日誌，可以按這些序號核對 A、B 的寫入和輪次切換。

---

## 六、index.ts：外掛入口與工具註冊

原始碼：[index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/index.ts)

這是外掛的核心檔案。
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

### 6.1 外掛基本結構

`index.ts` 是 DeepSeek Harness 待辦外掛的入口。它註冊了模型可呼叫的 `todo_write` 工具。**每次呼叫送出整份待辦清單**，寫入目前 agent 的工作階段日誌。介面通過工作階段事件計算目前應該顯示的清單。

先來看 `tool-todo` 載入時會用到哪些宣告。

- `name` 變數宣告了外掛名為 `tool-todo`
- `inject` 宣告了外掛相依 `tools` 和 `sessionProjections` 兩個 Cordis 服務。
- 外掛在載入時，`apply()` 先註冊 `todos` 工作階段投影，再註冊 `todo_write` 工具，最後按設定決定是否啟用提醒。`allowParallelInProgress` 是必填布林值，同時影響模型看到的工具描述和實際參數驗證。 

接下來看看一次 `todo_write` 呼叫如何執行。

1. **驗證輸入結構。** `defineTool()` 先按 `parameters` 生成的 JSON Schema 驗證輸入。`todos` 必須是陣列。每項只允許 `content` 和 `status` 兩個欄位，狀態為 `pending`（待開始）、`in_progress`（進行中）或 `completed`（已完成）。 [工具參數驗證原始碼](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/core/tools/src/schema.ts#L580-L604)
2. **正規化並檢查內容。** `toTodoList()` 去掉任務描述首尾的空白，拒絕空描述和去空白後重複的描述。關閉並行時，模型描述要求有剩餘工作時保持**恰好一個**進行中任務，程式碼實際限制為**最多一個**。
3. **寫入工作階段並回傳結果。** `exec.agent` 缺失時，工具拋出 `ToolContextUnavailableError`。成功時，工具向該 agent 的工作階段附加 `todo/write` 事件，回傳完整清單和三種狀態的計數， 再由 `output.render` 把計數渲染成一句給模型看的文字。


最後簡單的看看，介面顯示和提醒是如何更新的？

`todos` 投影可以理解成一個按順序處理工作階段事件的函式。它最初為 `null`， 遇到 `todo/write` 就採用事件裡的整份清單。`turn/end` 會保留清單，所以本輪結束後還能看到完成情況。下一次 `turn/start` 將投影重置為 `null`，歷史寫入事件仍保留在工作階段日誌裡。

提醒預設是關閉的。啟用後，`reminder.ts` 用獨立的投影追蹤最近一次寫入的清單是否還有未完成項，以及自上次寫入或提醒以來經過了多少條 `assistant/message`。達到門檻（預設 64 條）且 `todo_write` 仍可用時，它會在下一個獲準的模型步驟中加入提醒。這個投影可以跨輪次追蹤未完成項，因此即使介面的待辦清單已經重置，後續仍可能觸發提醒。

### 6.2 程式碼解析

#### 1、定義 ReminderConfig 介面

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
`ReminderConfig` 描述待辦清單長時間未更新時，要怎麼提醒模型。三個屬性後面的 `?` 表示可以省略該欄位。
三個欄位的含義分別是：

1. enabled，預設值為 false，含義：是否啟用提醒
2. intervalSteps，預設值為 64，含義：從上次寫入待辦清單或發出提醒開始，累計多少條 `assistant/message` 事件後可以再次提醒。
3. maxReminderChars，預設值是 16384，含義：一條完整提醒的長度上限，按 JavaScript 字串的 `.length` 計算，包含固定提示語和待辦清單片段。

#### 2、定義 Config 介面

```typescript
export interface Config {
  allowParallelInProgress: boolean
  /** Optional stale-list update reminder policy; disabled by default until opted in. */
  reminder?: ReminderConfig
}
```
這段程式碼定義了 `tool-todo` 外掛的設定介面 `Config`，包含下面兩個參數。

- **`allowParallelInProgress: boolean`** 控制同一份清單裡能有幾個任務同時標記為 `in_progress`。
    - 設為 `true` 時，允許多個任務同時標記為進行中，適合代理並行處理多項工作的情境。
    - 設為 `false` 時，最多允許一個正在進行中的任務，送出兩個就會報錯。工具描述也會隨設定變化，告訴模型應如何標記進行中的任務。
- **`reminder?: ReminderConfig`** 控制待辦清單長時間未更新時是否提醒模型，以及提醒的間隔和長度。`?` 表示這個欄位可以省略，省略時提醒預設關閉。

舉個例子，`{ allowParallelInProgress: false }` 就是一份完整的最小設定，表示最多一個任務處於進行中，並使用預設關閉的提醒策略。

那麼，外掛執行時，實際的 Config 設定值是從哪裡取得的？

在 `apply(ctx, config)` 裡，小寫的 **`config` 是 Cordis 啟動外掛時傳入的設定物件**。它來自生效設定中 `tool-todo` 項目的 `config:`，並在傳入前由外掛匯出的 `Config` 驗證及補上預設值。

比如，儲存庫的基礎組合套件裡就有這一項。 [基礎組合套件設定](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/bundle/base/cordis.patch.yml#L459-L462)

```yaml
- id: tool-todo
  name: '@deepseek-ai/dsh-tool-todo'
  config:
    allowParallelInProgress: true
```

當這個外掛項目生效，且設定沒有被後續設定層覆蓋時，`apply()` 收到的對象如下。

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

這裡的 `true` **來自 YAML**，三個 `reminder` 欄位的值**來自 Schema 的預設值**。

對於具體的 `dsh` profile，profile 自己的 `cordis.patch.yml`、`$DSH_HOME/cordis.patch.yml` 和命令行 `--patch` 都可以覆蓋組合套件裡的值。比如 `pnpm dsh --profile web --dump-config` 會顯示合並後的設定樹，並用註解標出來源檔案。Schema 的預設值在外掛載入時補齊。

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
程式碼中的四個常量，用來告訴模型何時使用待辦清單，以及如何更新任務狀態。
`describe()` 依序拼接開頭、進行中規則與結尾。`allowParallelInProgress` 為 `true` 時使用 `DESCRIPTION_PARALLEL`，為 `false` 時使用 `DESCRIPTION_SINGLE`。拼接結果就是模型看到的工具說明。

#### 4、apply(ctx, config)外掛入口

在外掛載入時，`apply()` 會分別註冊 `todos` 工作階段投影和 `todo_write` 工具，並按設定啟用提醒。工具呼叫通過結構驗證後才會進入 `execute()`。參數通過業務驗證且呼叫有所屬 Agent 時，工具就把清單寫入該 Agent 的工作階段。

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
這段程式碼註冊了 `todos` 工作階段投影。

- `key: 'todos'` 是投影的名稱。用戶端以 `useProjection('todos')` 讀取。
- `stateSchema` 用 Zod 約束投影狀態，值可以是 `TodoItem[]` 或 `null`。
- `init: () => null` 將初始狀態設為 `null`，表示本輪還沒寫入待辦。
- `apply(state, event)` 根據每筆工作階段事件計算下一個狀態。
    - 遇到 `todo/write` 就採用事件裡的整份清單。
    - 遇到 `turn/start` 就重設為 `null`。
-  `wire` 定義用戶端收到的投影檢視。這裡 `view` 直接回傳狀態，`summary: false` 表示工作階段清單的摘要省略 `todos`，打開工作階段後可以從完整投影中讀取。

`todo/write` 和 `turn/start` 事件分別代表了什麼含義呢？

它們都是 **工作階段事件（`SessionEvent`）**，也就是寫入工作階段日誌的記錄。`turn/start` 由 Agent 核心迴圈寫入，`todo/write` 由待辦外掛寫入。
下面看看這兩個事件各自表示什麼。

- `turn/start`，表示 **Agent 開始新一輪處理。** 一輪可以包含多次模型呼叫和工具執行。這個事件在處理本輪第一個模型步驟之前寫入。
-  `todo/write` ， 表示 **`todo_write` 工具成功送出了一份待辦清單。** 每送出一次，就附加一條事件，記錄當時的整份清單。 

待辦投影通過 `event.type` 區分這兩種記錄。遇到 `turn/start`，它把待辦面板的目前值重置為 `null`。遇到 `todo/write`，它就用該事件的 `data.todos` 作為新的目前值。

這裡可以想一想。第一輪模型送出 `[A, B]`，投影得到 `[A, B]`，而且兩項都還沒完成。下一輪開始時，投影變成 `null`，A 和 B 會消失嗎？

**A 和 B 還在之前那條 `todo/write` 事件裡，各自的狀態也保留著。** 下一輪開始後，待辦面板會清空，即使兩項都還沒完成。重新打開工作階段時，`todos` 按事件順序恢復。如果最後一條影響它的事件是 `turn/start`，讀到的仍是 `null`。

如果模型要在新一輪繼續追蹤 A 和 B，就需要再次呼叫 `todo_write`，把它們送出到新一輪的完整清單中。

或者如果啟用了待辦提醒（預設關閉），獨立的 `todoReminder` 投影會跨輪次保留對未完成清單的追蹤，滿足條件時提醒模型更新清單。

```typescript
ctx.tools.register(defineTool({
    name: TODO_WRITE_TOOL_NAME,
    description: describe(allowParallel),
    // 省略
})
)
```
這段程式碼定義並註冊 `todo_write` 工具。
`defineTool({...})` 定義模型如何呼叫工具，`ctx.tools.register(...)` 將工具註冊到工具服務。
`description: describe(allowParallel)` 根據設定產生模型看到的並行或單一任務說明。
`parameters` 定義輸入格式。呼叫必須傳一個 `todos` 陣列，每項都要有字串 `content` 和有效的 `status`。`additionalProperties: false` 表示工具會拒絕項目裡的額外欄位。
模型每次傳的是完整的替換清單，所以想保留的舊項目也要放進這次的 todos。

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
上面的程式碼片段表示：執行一次工具呼叫。

工具參數通過結構驗證後，`execute(args, exec)` 依下列順序執行。

1. **正規化清單。** `toTodoList(args.todos, allowParallel)` 去除描述首尾的空白，檢查空白和重複描述，並在關閉並行時拒絕多個 `in_progress` 項目。
2. **確定所屬工作階段。** `exec.agent` 提供呼叫工具的 Agent。缺少它時，工具無法判斷要寫入哪個工作階段，因此拋出 `ToolContextUnavailableError`。
3. **附加工作階段事件。** `exec.agent.session.append('todo/write', { todos })` 把正規化後的整份清單寫入工作階段日誌。先前註冊的 `todos` 投影處理這筆事件後，就會取得新的目前清單。
4. **計數並回傳結果。** `count()` 用 `filter()` 分別計算三種狀態的數量。`execute()` 透過 `Promise.resolve(...)` 回傳正規化後的清單和計數。

例如送出一項已完成任務和一項進行中任務，回傳的 `counts` 是 `{ pending: 0, inProgress: 1, completed: 1 }`。

```typescript
 const reminder = config.reminder as Required<ReminderConfig>
  if (reminder.enabled) {
    await installTodoReminder(ctx, reminder)
  }
```
這段程式碼依設定啟用提醒。
`config.reminder as Required<ReminderConfig>` 告訴 TypeScript，提醒設定載入後已由 Schema 補齊欄位。實際填入預設值的是前面的 `Config`。
`reminder.enabled` 為 `true` 時，外掛會呼叫並等待 `installTodoReminder(ctx, reminder)`，安裝追蹤未完成待辦與提醒間隔的邏輯。


#### 5、一個重要的開發陷阱

命名空間形式的外掛若加入下面這行，可能造成載入問題。

```typescript
export default apply
```

因為 Cordis Loader 可能優先解析預設匯出，從而丟失同級的 `name`、`inject`、`Config` 等資訊。

DeepSeek Harness 官方曾經因此出現 ACP 外掛載入異常，並專門編寫了事故復盤。

參考：[官方事故復盤：export default 丟失 inject](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/docs/postmortem/0001-acp-default-export-drops-inject.zh.md)。

### 6.3 工作階段日誌

工作階段日誌保存在哪個檔案中呢？我們就用第 5.3 節那份 A、B 待辦來對照實際日誌。

DeepSeek Harness 預設把每個工作階段的事件日誌單獨保存在 **`$DSH_HOME/sessions`** 下，新建工作階段預設使用下面的路徑：

```text
$DSH_HOME/sessions/<專案目錄>/<工作階段 ID>/session.v4.jsonl.zstd
```

- **`$DSH_HOME`** 預設是 `~/.dsh`，在 Windows 上通常是 `%USERPROFILE%\.dsh`。
- **專案目錄**根據工作階段的工作目錄生成。沒有工作目錄時用 `_no-cwd`。工作階段 ID 會編碼成安全的目錄名。
- **`.jsonl.zstd`** 表示用 Zstandard 壓縮的 JSONL。關閉壓縮後，檔名是 `session.v4.jsonl`。

下面是使用本機模擬模型生成的完整測試工作階段日誌。第 5.3 節投影表中的事件序號都可以在這裡找到。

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
這是 JSONL 格式，每行都是獨立的 JSON 物件。第一行是工作階段標頭，記錄工作階段 ID、格式版本及建立時間等資料。後續每行記錄一筆事件，其中 `type` 是事件型別，`seq` 是從 0 開始的事件序號，`time` 是毫秒時間戳記，`data` 是事件資料。

結合第 5.3 節的表來看，`seq=9` 記錄了 `todo_write` 工具呼叫。介面第一次顯示 A、B 對應 `seq=10`，此時投影從 `todo/write` 事件中取出 `data.todos`。隨後，`seq=11` 記錄工具的回傳結果，其中有 1 項待開始、1 項進行中、0 項已完成。

`seq=16` 結束第一輪時，面板仍顯示這兩項。`seq=18` 開始第二輪時，`todos` 重置為 `null`。要查看清空前寫入的清單，回到 `seq=10` 的 `data.todos` 就能找到 A、B 及各自的狀態。


## 七、reminder.ts：任務更新提醒機制

原始碼：[reminder.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/reminder.ts)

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

### 7.1 模組說明

為什麼在 tool-todo 外掛中，需要這個任務更新提醒模組呢？因為 Agent 在執行長時間任務時，可能出現以下問題：
假設 Agent 已經建立了任務清單，並且連續呼叫了多個工具。 實際上任務已經完成了， 但是 Agent 忘記更新任務狀態，導致 UI 中始終顯示任務正在執行。
為瞭解決這個問題，外掛提供了可選的任務清單維護提醒（預設關閉）。

啟用提醒後，如果最新清單還有未完成項，外掛就會統計後續的 `assistant/message`。訊息數量達到門檻（預設 64 條）後，提醒會隨下一次符合條件的模型請求一起發出。模型可以按實際進度呼叫 `todo_write` 替換整份清單。

#### 1、工作階段事件決定何時提醒

那麼，什麼情況下會觸發提醒呢？下面這些條件需要同時滿足。

1. `reminder.enabled` 已啟用。
2. 存在未完成的任務。
3. 自上次任務寫入或提醒寫入日誌以來，`assistant/message` 的數量達到設定門檻。
4. 模型步驟獲準且未取消，目前 Agent 的工具檢視中可以查到 `todo_write`。

`installTodoReminder()` 註冊了一個名為 `todoReminder` 的工作階段投影。這裡的「投影」就是逐條讀取工作階段事件，歸納出目前清單和計數。初始狀態是 `unfinishedTodos: null`、計數為 `0`。

下表整理工作階段事件如何改變提醒狀態。

| 工作階段事件 | 狀態變化 |
| --- | --- |
| `todo/write` | 計數歸零。只要還有一項未完成，就保留**整份**最新清單，包括已完成項。清單為空或全部完成時，設為 `null`。 |
| `assistant/message` | 清單仍有未完成項時，計數加一。 |
| 來源為 `todo-reminder` 的 `user/message` | 提醒已經寫入日誌，計數歸零，清單繼續保留。 |
| 其他事件，包括 `turn/start` | 保持目前狀態。因此，提醒的節奏可以跨對話輪次延續。 |

例如，把 `intervalSteps` 設為 `2`，模型寫入一份未完成的清單後，再產生兩條 `assistant/message`，下一次滿足上述條件的模型請求就會帶上提醒。如果這期間再次呼叫 `todo_write`，即使寫入相同清單，計數也會重新開始。

#### 2、提醒怎樣進入模型請求

外掛會監聽 `agent/pre-step`事件，先用 `await next()` 取得下游的決定。只有步驟獲準、未取消、目前 agent 仍可使用 `todo_write`，並且投影中的計數達到門檻，才會把提醒附加到 `decision.messages` 的末尾。
`<system-reminder>` 是正文裡的標籤，訊息由 `createUserMessage()` 建立，實際角色為 `user`，來源標記為 `todo-reminder`。Agent 迴圈在組裝請求前把它寫成 `user/message` 事件，投影隨後通過該事件重置計數。

#### 3、清單太長時保留哪些內容

`renderReminder()` 把每項渲染成類似 `2. [in_progress] "修復測試"` 的一行，用 `JSON.stringify()` 轉義內容裡的引號和換行。完整提醒能放進長度上限時就全部保留。超出上限時，按以下優先級保留一個連續片段，並保留原始編號。

1. 第一個未完成項。
2. 緊挨它前面的已完成項。
3. 後續項目，按原順序加入。
4. 更早的已完成項，用剩餘空間向前補齊。

長度上限預設為 **16,384**，按 JavaScript 字串的 `.length` 計算，包含標籤、固定指引和截斷提示。如果連第一個未完成項的整行都放不下，提醒只保留固定指引和截斷提示。指引會提示模型結合實際進度重建或清空清單，避免猜測被省略的內容。


### 7.2 原始碼解析

#### 1、四個常量

定義了發給模型的待辦提醒文字，以及清單太長時附加的省略提示。

1. `REMINDER_GUIDANCE`：提醒正文，告訴模型如何用 `todo_write` 更新清單。`TODO_WRITE_TOOL_NAME` 在這裡拼入實際工具名 `todo_write`。`todos` 要傳入整份新清單，因此想保留的項目也要一並傳入。
2. `REMINDER_PREFIX`：提醒的開頭。`.join('\n')` 把 `<system-reminder>`、正文、空白行和 `Current todo list:` 拼在一起。渲染時，待辦項目接在標題下面。
3. `TRUNCATION_NOTICE`：完整提醒超過長度上限時，放在保留的待辦項目之後，告訴模型目前看到的是清單片段。
4. `REMINDER_SUFFIX`：用 `</system-reminder>` 標記提醒正文結束。這對標籤屬於訊息文字，訊息角色由 `createUserMessage()` 設為 `user`。

外掛會建立一條帶有 `todo-reminder` 來源標記的使用者角色訊息，將其加入模型請求。 其內容大致如下：
```text
<system-reminder>

目前任務清單長時間沒有更新。

請根據實際工作進度重新檢查任務清單，
將已完成任務標記為 completed，
正在執行的任務標記為 in_progress。

目前任務清單：
1. [completed] "設計資料庫"
2. [in_progress] "開發登入介面"
3. [pending] "編寫測試"

</system-reminder>
```
`<system-reminder>` 是訊息文字中的標籤。實際送出的是帶有內部來源標記的 **`user` 角色訊息**。
這是一種動態上下文注入機制。


#### 2、installTodoReminder 函式

該函式分兩步工作。先註冊一個工作階段投影，用來保存最近一份仍有未完成項的清單，並統計它擱置了多少條助手訊息。再註冊一個模型呼叫前的監聽器，到達門檻時，把提醒附加到本次請求的訊息清單。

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

在上面的程式碼中，`ctx.sessionProjections.register()` 註冊名為 `todoReminder` 的投影，並回傳一個非同步註冊結果 `projectionReady`。這裡的「投影」可以理解為一個用工作階段日誌計算出來的狀態。
框架按工作階段維護這份狀態，`init()` 提供起始值，`apply()` 根據接下來的事件計算新值。

`init()` 初始化兩個變數。

- `unfinishedTodos: null` 表示目前沒有需要提醒的清單。有任意一項未完成時，該欄位存的是**整份清單**，所以提醒也能展示已完成項。
- `assistantMessagesSinceAnchor: 0` 記錄上次寫入清單或記入提醒之後，已經累計了多少條助手訊息。

`apply()` 依事件型別做以下處理。

-  `todo/write`事件，處理方式：用 `.some()` 判斷新清單是否至少有一項 `pending` 或 `in_progress`。有就保留整份新清單，否則存 `null`。每次寫入都會把計數歸零，即使清單內容相同。
-  `user/message`事件，且 `source.kind === 'todo-reminder'`，處理方式：保留清單，只把計數歸零。如果本來就是 `0`，直接回傳原狀態物件。
-  `assistant/message`事件，且目前有未完成清單，處理方式： 用 `{ ...state, assistantMessagesSinceAnchor: 原值 + 1 }` 生成新狀態，清單沿用原值。
- 其他事件，處理方式：直接回傳原狀態。普通使用者訊息和 `turn/start` 都屬於這一類，所以提醒計數可以跨對話輪次延續。 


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

在上面的程式碼片段中，監聽器訂閱 `agent/pre-step`事件，這是 agent 準備進入下一次模型呼叫時觸發的事件。先 `await projectionReady` 拿到可用的投影控制代碼，再用 `ctx.fiber.assertActive()` 檢查外掛在非同步等待期間是否仍處於有效狀態。函式末尾的另一個 `await projectionReady` 讓外掛初始化也等到投影註冊完成。

`agent/pre-step` 事件使用 Cordis 的 `waterfall` 中介軟體機制。`{ prepend: true }` 把這個監聽器排到已有監聽器前面。拿到投影控制代碼後，它通過 `await next()` 等待後續監聽器處理，**等它們回傳後才附加提醒**。因此，**監聽器排在前面，提醒訊息卻排在下游準備好的訊息之後**。

`next()` 回傳後，只有同時滿足以下條件才會生成提醒：

1. 步驟獲準，即 `decision.kind === 'enter'`。
2. 步驟的取消信號 `signal` 尚未觸發。
3. 目前 `agent` 的工具檢視中可以查到 `todo_write`。
4. `projectionHandle.stateOf(agent.session)` 讀出的清單還有未完成項，且計數 **大於或等於** `interval`。

如果存在任一條件不滿足，就把下游的 `decision` 原樣回傳，也就是不會進行任務提醒。

`renderReminder(todos, maxReminderChars)` 生成包含固定指引和待辦清單的正文。程式碼用 `...decision` 保留原決定的其餘欄位，再用 `[...decision.messages, 新提醒]` 建立一份新訊息陣列。新提醒由 `createUserMessage()` 建立，角色為 `user`。`source.kind: 'todo-reminder'` 標記訊息來源，`form: 'snapshot'` 標記這是一份快照，`sections` 則在命名區段中記錄同一段文字。

**重置計數的時點是提醒寫入工作階段日誌時。** Agent 迴圈在組裝模型請求前，將這條提醒寫成 `user/message` 事件。投影處理該事件時看到來源是 `todo-reminder`，才把計數歸零。

例如，若 `intervalSteps = 2`，一次實際執行順序是：

```text
寫入一份未完成的清單 → 計數 0
寫入第一條助手訊息 → 計數 1
寫入第二條助手訊息 → 計數 2
下一個獲準且滿足條件的步驟 → 將提醒附加到 decision.messages
提醒寫入工作階段日誌 → 計數 0
發起模型請求並記錄助手訊息 → 計數 1
```

在最後再補充一個小小的知識點：
`agent/pre-step` 表示 Agent 正準備進入下一次模型推論的生命週期階段。

下圖中的提醒監聽器只在啟用提醒時註冊。

```text
Agent Loop 準備下一次模型請求
    │
    ▼
觸發 agent/pre-step，提醒監聽器等待下游決策
    ├─ 步驟被拒絕或取消 → 結束本次步驟
    └─ 步驟獲準且未取消
           │
           ▼
       todo_write 可用，清單還有未完成項，且計數達標？
           ├─ 否 → 繼續準備模型請求
           └─ 是 → 將提醒附加到 decision.messages
                       │
                       ▼
                   Agent Loop 將提醒寫為 user/message，再組裝並發出模型請求
```
這種設計與 Web 框架中的中介軟體、攔截器，以及 Spring AOP 的環繞通知有一定相似性。

---

## 八、總結

從 DeepSeek Harness 外掛開發的學習角度看，我覺得 `tool-todo` 很適合作為讀原始碼的起點。它的業務集中在維護一份待辦清單，順著一次 `todo_write` 呼叫，就能看清工具、工作階段和生命週期鉤子是怎麼配合的。

1. **工具是怎麼註冊和執行的？** `defineTool()` 定義工具的入參，`execute()` 處理清單並向所屬工作階段寫入事件。
2. **介面上的待辦是怎麼更新的？** `todo/write` 記錄整份清單，`todos` 投影按事件順序計算目前顯示的清單。
3. **提醒是怎麼進入模型請求的？** 啟用提醒後，`agent/pre-step` 讀取 `todoReminder` 的狀態，滿足條件時把提醒附加到本次請求的訊息中。
