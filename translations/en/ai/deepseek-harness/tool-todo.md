---
translation_id: dsh-tool-todo
description: "Follow a todo_write call through tool registration, the session log, the checklist projection, and the reminder hook in DeepSeek Harness."
---

# A Source Walkthrough of the DeepSeek Harness tool-todo Plugin

- **Project** [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)
- **Plugin directory** [packages/todo/tool-todo](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.2.3-alpha.3/packages/todo/tool-todo)
- **Package** `@deepseek-ai/dsh-tool-todo`
- **Version covered** [`0.2.3-alpha.3`](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.3)

---

## 1. What the plugin does

### 1.1 What is tool-todo?

`tool-todo` is a DeepSeek Harness plugin that helps agents plan work and track progress.

Imagine asking an agent to do the following.

> Use FastAPI and MySQL to implement user registration, login, and JWT authentication.

The Agent Loop receives the message and prepares a request to the LLM. For a task with several steps, the LLM can break the work into a list, then issue a `todo_write` call. The agent executes that call and records the entire list.

```text
☐ Inspect the project layout and existing dependencies
☐ Design the user database model
☐ Implement the registration endpoint
☐ Implement login and JWT authentication
☐ Write API tests
```

As the agent works, the model can call `todo_write` again with the entire updated list.

```text
☑ Inspect the project layout and existing dependencies
☑ Design the user database model
◉ Implement the registration endpoint
☐ Implement login and JWT authentication
☐ Write API tests
```

| Question | What the plugin provides |
|---|---|
| How can an agent plan a complex task? | A structured checklist |
| How can the user see its progress? | A session projection that exposes task status to the UI |
| How can the agent record completed work? | Status updates on the checklist |
| How can we find past task records when reopening a session? | Replay the session log. `turn/end` retains the current checklist, and the next `turn/start` clears it from the panel |
| What if the agent forgets to update the list during a long task? | An optional reminder for a stale checklist |

### 1.2 Where the plugin's responsibilities end

**`tool-todo` records plans and task status through the `todo_write` tool.** The LLM decides how to split up the work and when to update the checklist. Scheduling and carrying out the work are responsibilities elsewhere in the agent.

Those responsibilities include the following.

- Breaking down the user's request automatically
- Carrying out the tasks
- Checking that a task really is complete
- Managing dependencies between tasks

In the code, `todo_write` is the tool, and `tool-todo` is the plugin that provides it.

---

## 2. Project structure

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

The walkthrough focuses on the core code in `src/`. Here is where each part lives.

| File | Responsibility |
|---|---|
| [package.json](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/package.json) | Package metadata, dependencies, and module exports |
| [types.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/types.ts) | Domain model, event types, and projection types |
| [index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/index.ts) | Plugin entry point, configuration, tool registration, and projection registration |
| [reminder.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/reminder.ts) | Checklist reminders and lifecycle listeners |
| [client.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/client.ts) | Client-side type exports |
| `tests/` | Unit tests, integration tests, and lifecycle checks |
| `locale/` | Localized plugin metadata |

---

## 3. How the plugin runs

```text
Stage 1: Plugin initialization

Harness starts
    │
    ▼
Plugin Loader loads tool-todo and calls apply()
    │
    ├─ 1. Register the todos projection with ctx.sessionProjections
    ├─ 2. Register the todo_write tool with ctx.tools
    └─ 3. With reminders enabled, register todoReminder and an agent/pre-step listener

Stage 2: Agent execution

User request
    │
    ▼
The Agent Loop writes turn/start to open the turn
    │
    ▼
The Agent Loop runs agent/pre-step
    ├─ Step rejected or canceled → End this step
    └─ Step accepted and active
           │  If enabled, read todoReminder and append a reminder when due
           ▼
       The Agent Loop sends the model request
           │
           ▼
       If the model calls todo_write, the Tool Runtime resolves the definition
           │
           ▼
       Validate the argument structure against parameters
           │
           ▼
       The plugin's execute() calls toTodoList() to apply the business rules
           │
           ▼
       Append todo/write with the full list to the owning agent's session
           ├─ Update the todos projection for the client
           └─ If enabled, update the todoReminder projection and reset its count
```

There are three stages worth keeping in mind as you read the code.

1. **Plugin initialization.** `apply()` registers the `todos` projection first and then registers `todo_write` through `ctx.tools.register()`. With reminders enabled, it also registers the `todoReminder` projection and the `agent/pre-step` listener.
2. **Tool execution.** The Tool Runtime resolves the tool definition. It checks the argument structure against `parameters`, then invokes the plugin's `execute()` function to apply the business rules. The tool appends a `todo/write` event after validation succeeds.
3. **State update.** `todos` supplies the current list to the client. `todoReminder` tracks the last list with remaining work and a reminder count. Later model steps in the same turn go through `agent/pre-step` again, so the listener reads the reminder state at that point.

---

## 4. The package declaration in package.json

See [package.json](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/package.json).

### 4.1 Core dependencies

| Package | Purpose |
|---|---|
| `@deepseek-ai/cordis` | Plugin framework, context, and dependency injection |
| `@deepseek-ai/schemastery` | Plugin configuration schemas and validation |
| `@deepseek-ai/dsh-tools` | Tool definition and registration |
| `@deepseek-ai/dsh-session` | Session and event models |
| `@deepseek-ai/dsh-session-projection` | Session state projections |
| `@deepseek-ai/dsh-agent` | Agent types and lifecycle |
| `@deepseek-ai/dsh-llm` | Model message definitions |
| `zod` | Schemas for the `todos` projection state and client view, and for the host-side `todoReminder` state |

The plugin uses Harness services for session management and model calls. The same services handle the underlying storage.

### 4.2 Module exports

The package has two main entry points.

| Import path | Consumer |
|---|---|
| `@deepseek-ai/dsh-tool-todo` | The Harness host |
| `@deepseek-ai/dsh-tool-todo/client` | Client-side code |

The host entry contains the runtime logic. The client entry exposes the declarations needed by consumers.

### 4.3 How the three dependency fields differ

| Field | Question it answers | Example in this package |
|---|---|---|
| `dependencies` | **What does the plugin need at runtime?** The package manager resolves these when it installs the plugin. | `zod` defines the runtime schemas for the checklist projections. |
| `peerDependencies` | **Which versions can the host use with the plugin?** This field declares the compatible versions. | Harness exposes the tool-registration service through `@deepseek-ai/dsh-tools`, and the plugin registers `todo_write` with that service. The two use compatible versions. |
| `devDependencies` | **What do maintainers need to develop and test the plugin?** | `@deepseek-ai/dsh-tool-testkit` helps maintainers test the tool. |

**Why does `dsh-tools` appear in both `peerDependencies` and `devDependencies`?** The two entries serve different readers.

- `peerDependencies` tells installers which version of `dsh-tools` needs to match the Harness host.
- `devDependencies` makes `dsh-tools` available when maintainers compile and run tests in the repository.

One package can serve both roles in the same manifest.

---

## 5. Domain model and type augmentation in types.ts

See [types.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/types.ts).

`types.ts` defines the shape of a checklist item, the payload for a write in the session log, and the value exposed to the client through the projection.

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

### 5.1 The TodoItem model

Each checklist item has two fields.

```typescript
interface TodoItem {
  content: string
  status: 'pending' | 'in_progress' | 'completed'
}
```

- `content` describes the task.
- `status` records its state.

The three states are `pending`, `in_progress`, and `completed`.

#### Why are there no IDs, priorities, or creation times?

The plugin **replaces the whole list** with each write. To update one item, the model resubmits all the items it wants to keep, so it does not need a stable ID to find the individual item.

That smaller record has a few benefits.

- It is easier for the model to understand and supply.
- Each item takes fewer tokens in the tool arguments.
- It simplifies state management.
- It keeps the business model focused on tracking the checklist.

### 5.2 TypeScript module augmentation

The first `declare module` adds `'todo/write': { todos: TodoItem[] }` to `SessionEventMap`. When the tool calls `session.append('todo/write', { todos })`, the compiler can check the payload against the event type.

The second `declare module` extends `SessionProjectionMap` with the type of `todos`. A projection computes the current value by processing session events in order.

Module augmentation lets a plugin add its own event type to an extensible framework interface from the plugin's own module.

```typescript
interface SessionEventMap {
  // Event types already defined by the framework
}
```

`declare module` extends the TypeScript type system. The runtime code in `index.ts` writes events and registers projections.

### 5.3 SessionEventMap and SessionProjectionMap

**Both maps are TypeScript interfaces that associate a name with a type.** `SessionEventMap` describes events in the log, and `SessionProjectionMap` describes state that the UI can read.

Suppose the agent calls `todo_write` in the first turn with two items. A is `in_progress`, and B is `pending`.

| What happens | Event appended to the log | What the UI reads from `todos` |
|---|---|---|
| First turn starts | `turn/start` at `seq=1` | `null` |
| Checklist written | `todo/write` at `seq=10`, carrying A and B | A in progress, B pending |
| First turn ends | `turn/end` at `seq=16` | A still in progress, B still pending |
| Second turn starts | `turn/start` at `seq=18` | `null` |

- **`SessionEventMap` types the events in the middle column.** For `session.append('todo/write', data)`, TypeScript uses the interface to check that `data` is `{ todos: TodoItem[] }`.
- **`SessionProjectionMap` types the values in the right column.** The projection value is `TodoItem[] | null`. The client hook `useProjection('todos')` returns `SessionProjectionMap['todos'] | undefined`. It returns `undefined` if the projection is unregistered or the client has yet to receive the key. In the table, `null` means that the turn has no checklist write yet. An explicit `todo_write({ todos: [] })` produces an empty array `[]`. [Client projection type definition](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/api/session-controller/src/client/sessions/projection-store.ts#L29-L45)

These interfaces are used for type checking. The plugin's runtime code turns the events in the middle column into the values on the right. The sequence numbers in this table come from the same log in section 6.3, where you can follow the write for A and B and see how the turn boundaries affect the projection.

---

## 6. The plugin entry point and tool registration in index.ts

See [index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/index.ts) for the core of the plugin.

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

### 6.1 Basic plugin structure

`index.ts` is the entry point for the DeepSeek Harness todo plugin. It registers `todo_write` as a model-callable tool. **Each call submits the entire checklist** to the current agent's session log. The UI computes the current list from session events.

When Harness loads the plugin, the exports have these jobs.

- `name` identifies the plugin as `tool-todo`.
- `inject` declares the two Cordis services the plugin needs, `tools` and `sessionProjections`.
- `apply()` registers the `todos` session projection first, then the `todo_write` tool. It enables reminders according to the configuration. The required boolean `allowParallelInProgress` affects both the tool description the model sees and runtime argument validation.

A call to `todo_write` proceeds in three steps.

1. **Validate the input structure.** `defineTool()` validates the input against the JSON Schema it generates from `parameters`. `todos` must be an array. Each item accepts only `content` and `status`, with one of three states: `pending`, `in_progress`, or `completed`. [Tool argument validation source](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/core/tools/src/schema.ts#L580-L604)
2. **Normalize and check the items.** `toTodoList()` trims the task descriptions and rejects blank descriptions or descriptions that become duplicates after trimming. With parallel work disabled, the tool description asks the model to keep **exactly one** item in progress while work remains. The code allows **at most one**.
3. **Write to the session and return the result.** If `exec.agent` is absent, the tool throws `ToolContextUnavailableError`. On success, it appends `todo/write` to that agent's session, returns the full list and counts for the three statuses, and uses `output.render` to turn the counts into a line of text for the model.

The UI and the reminder then consume the event in different ways.

The `todos` projection processes session events in order. It starts at `null` and adopts the entire list from each `todo/write`. `turn/end` keeps that list visible after the turn completes. The next `turn/start` resets the projection to `null`, while the original writes remain in the session log.

Reminders are disabled by default. When enabled, `reminder.ts` uses a separate projection to track the latest list with unfinished items and count `assistant/message` events since the last write or reminder. After the count reaches the threshold of 64 by default, the listener can add a reminder on the next accepted model step if `todo_write` is still available. The reminder projection tracks unfinished work across turns, so a reminder can still fire after the UI checklist has reset.

### 6.2 Reading the code

#### 1. The ReminderConfig interface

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

`ReminderConfig` controls how the model is reminded when the checklist stays stale. The `?` on each property means the property can be omitted.

1. `enabled` controls whether reminders are enabled. The default is `false`.
2. `intervalSteps` counts how many `assistant/message` events must accumulate after the last checklist write or reminder for another reminder to be due. The default is `64`.
3. `maxReminderChars` limits a complete reminder, measured with JavaScript string `.length`. It includes the fixed guidance and the checklist excerpt. The default is `16384`.

#### 2. The Config interface

```typescript
export interface Config {
  allowParallelInProgress: boolean
  /** Optional stale-list update reminder policy; disabled by default until opted in. */
  reminder?: ReminderConfig
}
```

The `tool-todo` plugin's `Config` interface has two properties.

- **`allowParallelInProgress: boolean`** controls how many items in the same list can be marked `in_progress` at the same time.
    - With `true`, several items can be in progress, which is useful when the agent works on several things concurrently.
    - With `false`, the tool accepts at most one in-progress item and rejects a list containing two or more. The tool description also changes to tell the model how to mark active work.
- **`reminder?: ReminderConfig`** controls whether to remind the model about a stale checklist, as well as the interval and length. Omitting the field leaves reminders disabled by default.

For example, `{ allowParallelInProgress: false }` is a complete minimal configuration. It allows at most one in-progress item and uses the default reminder policy.

Where does that configuration come from at runtime? The lowercase **`config` in `apply(ctx, config)` is the object Cordis passes to the plugin.** Its values come from the effective `config:` on the `tool-todo` entry. The exported `Config` schema validates the values and fills defaults before the call.

The repository's base bundle contains this entry. [Base bundle configuration](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/bundle/base/cordis.patch.yml#L459-L462)

```yaml
- id: tool-todo
  name: '@deepseek-ai/dsh-tool-todo'
  config:
    allowParallelInProgress: true
```

When that entry is active and no later layer overrides it, `apply()` receives the following object.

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

The `true` is **from the YAML**. The three `reminder` fields come **from the schema defaults**.

For a particular `dsh` profile, the profile's own `cordis.patch.yml`, `$DSH_HOME/cordis.patch.yml`, and the command-line `--patch` option can override bundle values. For example, `pnpm dsh --profile web --dump-config` shows the merged configuration tree and annotates where entries came from. The schema fills defaults when the plugin loads.

#### 3. Building the todo_write description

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

The four constants tell the model when to use a checklist and how to update task status. `describe()` concatenates the opening, the rule for active items, and the ending. When `allowParallelInProgress` is `true` it chooses `DESCRIPTION_PARALLEL`, and when it is `false` it chooses `DESCRIPTION_SINGLE`. The model receives the resulting text as the tool description.

#### 4. The apply(ctx, config) entry point

When the plugin loads, `apply()` registers the `todos` session projection and the `todo_write` tool, and enables reminders if configured. A tool call enters `execute()` after the argument structure passes validation. The tool writes the list to the owning agent's session once the arguments meet the business rules and the call has an owning agent.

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

This call registers the `todos` session projection.

- `key: 'todos'` names the projection. The client reads it with `useProjection('todos')`.
- `stateSchema` uses Zod to constrain the projection state to `TodoItem[]` or `null`.
- `init: () => null` initializes the projection to `null`, meaning the checklist has not been written in this turn.
- `apply(state, event)` computes the next state for each session event.
    - On `todo/write`, adopt the entire list from the event.
    - On `turn/start`, reset the value to `null`.
- `wire` defines the projection view sent to the client. Here, `view` returns the state directly. `summary: false` omits `todos` from session-list summaries. A client can read it from the full projection when it opens the session.

`todo/write` and `turn/start` are both **session events (`SessionEvent`)**, or records in the session log. The Agent Loop writes `turn/start`, and the todo plugin writes `todo/write`.

- `turn/start` marks **the beginning of a new turn**. One turn can contain several model calls and tool executions. The event is written before the first model step in the turn.
- `todo/write` marks **a checklist successfully submitted through `todo_write`**. Each submission appends an event carrying the entire checklist at that point.

The projection checks `event.type`. For `turn/start` it resets the panel's current value to `null`, and for `todo/write` it adopts `data.todos` as the new value.

Consider the example where the model submits `[A, B]` in the first turn. Both tasks still have work remaining. What happens to them when the next turn starts and the projection becomes `null`?

**The earlier `todo/write` event still holds A and B with their statuses.** The next turn clears the todo panel even if both tasks remain unfinished. Reopening the session reconstructs `todos` in event order. If the last event that affects it is `turn/start`, the projection is still `null`.

To keep tracking A and B in the new turn, the model can call `todo_write` again with the complete list for that turn. When reminders are enabled, the separate `todoReminder` projection carries the unfinished work across turns and prompts the model to update the list when its conditions are met.

```typescript
ctx.tools.register(defineTool({
    name: TODO_WRITE_TOOL_NAME,
    description: describe(allowParallel),
    // Remaining options omitted
})
)
```

`defineTool({...})` describes how the model can call `todo_write`, and `ctx.tools.register(...)` registers it with the tool service. `description: describe(allowParallel)` generates the text for parallel or single-task work.

`parameters` defines the input. Each call supplies a `todos` array, every item has a string `content` and a valid `status`, and `additionalProperties: false` rejects unexpected item fields. This is a full replacement, so the model includes any items it wants to keep in the new array.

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

After the arguments pass structural validation, `execute(args, exec)` performs these steps.

1. **Normalize the list.** `toTodoList(args.todos, allowParallel)` trims descriptions, rejects blank and duplicate content, and rejects multiple `in_progress` items when parallel work is disabled.
2. **Identify the owning session.** `exec.agent` supplies the calling agent. If it is absent, the tool throws `ToolContextUnavailableError` because it cannot identify the session to write to.
3. **Append the session event.** `exec.agent.session.append('todo/write', { todos })` writes the entire normalized list to the session log. The registered `todos` projection then uses the event to compute its new current value.
4. **Count the items and return the result.** `count()` uses `filter()` to count each of the three states. `execute()` returns the normalized list and counts through `Promise.resolve(...)`.

For example, submitting one completed task and one in-progress task returns `{ pending: 0, inProgress: 1, completed: 1 }` in `counts`.

```typescript
 const reminder = config.reminder as Required<ReminderConfig>
  if (reminder.enabled) {
    await installTodoReminder(ctx, reminder)
  }
```

This code enables the reminder based on the configuration. `config.reminder as Required<ReminderConfig>` tells TypeScript to treat the reminder settings as having been filled in by the schema. The earlier `Config` schema supplies the defaults. When `reminder.enabled` is `true`, the plugin calls and awaits `installTodoReminder(ctx, reminder)` to install the unfinished-work tracking and reminder interval.

#### 5. A plugin-loading pitfall

Adding the following line to a namespace-style plugin can cause a loading error.

```typescript
export default apply
```

The Cordis Loader can resolve the default export first, leaving sibling exports such as `name`, `inject`, and `Config` unavailable. DeepSeek Harness encountered an ACP loading failure along this path and published a postmortem. [ACP postmortem on the default export and inject](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/docs/postmortem/0001-acp-default-export-drops-inject.zh.md)

### 6.3 The session log

Where does the session log live? The A and B checklist from section 5.3 gives us a concrete log to inspect.

By default, DeepSeek Harness stores an event log for each session under **`$DSH_HOME/sessions`**. A new session uses this path.

```text
$DSH_HOME/sessions/<project-directory>/<session-id>/session.v4.jsonl.zstd
```

- **`$DSH_HOME`** defaults to `~/.dsh`, usually `%USERPROFILE%\.dsh` on Windows.
- The **project directory** is derived from the session's working directory. Sessions without one use `_no-cwd`. Harness encodes the session ID as a safe directory name.
- **`.jsonl.zstd`** means the JSONL file is compressed with Zstandard. With compression disabled, the filename is `session.v4.jsonl`.

The complete test session below was generated using a local mock model. It contains the event sequence numbers from the projection table in section 5.3.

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

In JSONL, each line is an independent JSON object. The first line is the session header, with fields such as the session ID, format version, and creation time. Each subsequent line records an event. `type` gives its type, `seq` its zero-based sequence number, `time` its millisecond timestamp, and `data` its payload.

In the example from section 5.3, `seq=9` records the `todo_write` tool call. The UI first displays A and B at `seq=10`, when the projection reads `data.todos` from the `todo/write` event. Next, `seq=11` records the tool result with one pending item, one in-progress item, and zero completed items.

The panel still displays both items when the first turn ends at `seq=16`. The second turn begins at `seq=18` and resets `todos` to `null`. To inspect the checklist written before the reset, look at `data.todos` in `seq=10` for A, B, and their statuses.

---

## 7. Checklist reminders in reminder.ts

See [reminder.ts](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/todo/tool-todo/src/reminder.ts).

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

### 7.1 What the reminder does

In a long task, the agent may create a checklist and call several tools in succession. The work can be complete while the UI still shows a task in progress because the agent did not update its status. The plugin provides an optional checklist-maintenance reminder, disabled by default.

When reminders are enabled and the latest list still has unfinished items, the plugin counts subsequent `assistant/message` events. Once the count reaches the threshold, 64 by default, it includes a reminder with the next eligible model request. The model can then call `todo_write` with the entire replacement list based on actual progress.

#### 1. Session events determine when a reminder is due

The reminder is injected when all four conditions hold.

1. `reminder.enabled` is on.
2. There is unfinished work.
3. The number of `assistant/message` events since the last checklist write or logged reminder has reached the configured threshold.
4. The model step is accepted and has not been canceled, and the current agent can still access `todo_write`.

`installTodoReminder()` registers a session projection named `todoReminder`. The projection accumulates the current checklist and count by reading session events one at a time. It starts with `unfinishedTodos: null` and a count of `0`.

| Session event | State change |
|---|---|
| `todo/write` | Reset the count. Keep the **entire** latest list, including completed items, if any item remains unfinished. If the list is empty or all items are complete, set the stored list to `null`. |
| `assistant/message` | Increment the count while the checklist still has unfinished work. |
| `user/message` with source `todo-reminder` | The reminder has been logged. Reset the count and keep the checklist. |
| Other events, including `turn/start` | Keep the current state so the reminder interval can continue across turns. |

For example, set `intervalSteps` to `2`. If the model writes an unfinished checklist and then produces two `assistant/message` events, the next eligible model request carries the reminder. Another `todo_write` restarts the count, even if it writes the same checklist.

#### 2. How the reminder reaches a model request

The plugin listens to `agent/pre-step` and calls `await next()` to receive the downstream decision. It appends a reminder to `decision.messages` when the step is accepted, the signal has not been canceled, `todo_write` remains available to the agent, and the projection count has reached the threshold.

`<system-reminder>` is a tag in the message text. `createUserMessage()` sets the message role to `user` and the source to `todo-reminder`. Before constructing the request, the Agent Loop writes a `user/message` event for it. The projection resets the count when it sees that event.

#### 3. What to keep when a checklist is too long

`renderReminder()` renders each item on one line, for example `2. [in_progress] "Fix the tests"`. It uses `JSON.stringify()` to escape quotes and newlines. A reminder that fits within the length limit includes the entire list. When it runs over the limit, the renderer keeps a contiguous excerpt with the original item numbers, in this priority order.

1. The first unfinished item.
2. The completed item immediately before it.
3. Subsequent items in their original order.
4. Earlier completed items, added backward while there is space.

The default limit is **16,384**, measured using JavaScript string `.length`. It includes the tags, fixed guidance, and the truncation notice. If even the full line for the first unfinished item does not fit, the reminder contains just the guidance and the notice. It tells the model to rebuild or clear the checklist based on actual progress, so it can handle omitted items without guessing their contents.

### 7.2 Reading the source

#### 1. Four message constants

These constants define the reminder text and the notice appended when the checklist is truncated.

1. `REMINDER_GUIDANCE` tells the model how to update the list. `TODO_WRITE_TOOL_NAME` inserts the actual tool name, `todo_write`. The `todos` argument must contain the full replacement list, including any items the model wants to keep.
2. `REMINDER_PREFIX` starts the message. `.join('\n')` joins `<system-reminder>`, the guidance, a blank line, and `Current todo list:`. The rendered items appear below that heading.
3. `TRUNCATION_NOTICE` follows the retained items when the full reminder exceeds the limit. It tells the model it is seeing an excerpt.
4. `REMINDER_SUFFIX` closes the text with `</system-reminder>`. The tags are part of the text, and `createUserMessage()` assigns the `user` role.

The plugin adds a user-role message with the `todo-reminder` source to the model request. Here is an example of its text.

```text
<system-reminder>

The current checklist has not been updated for a while.

Review the checklist against actual progress,
mark finished tasks as completed,
and mark ongoing tasks as in_progress.

Current todo list:
1. [completed] "Design the database"
2. [in_progress] "Implement the login endpoint"
3. [pending] "Write tests"

</system-reminder>
```

The `<system-reminder>` label appears inside the message. The model receives the reminder as a user-role message with an internal source marker. This lets the plugin add context dynamically to the request.

#### 2. The installTodoReminder function

This function does two things. It registers a session projection that stores the latest list with unfinished items and counts the assistant messages since the last update. It then installs a listener before model calls that appends a reminder to the request's messages when the count reaches the interval.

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

`ctx.sessionProjections.register()` registers the `todoReminder` projection and returns `projectionReady`, an asynchronous registration result. The framework maintains this log-derived state per session. `init()` initializes it and `apply()` computes the next state from events.

`init()` sets two fields.

- `unfinishedTodos: null` means there is no list that needs a reminder. With at least one unfinished item, the field holds the **entire list** so the reminder can also show completed items.
- `assistantMessagesSinceAnchor: 0` starts the count of assistant messages since the previous checklist write or logged reminder.

`apply()` handles the relevant events as follows.

- On `todo/write`, `.some()` checks whether the new list has a `pending` or `in_progress` item. If so, keep the entire list. Otherwise store `null`. Every write resets the count, including a write of the same list.
- On `user/message` with `source.kind === 'todo-reminder'`, keep the checklist and reset the count. When it is already `0`, return the original state object.
- On `assistant/message` with an unfinished checklist, return a new state with `assistantMessagesSinceAnchor` incremented and the same list.
- On other events, return the original state. Ordinary user messages and `turn/start` fall into this group, which lets the count continue across turns.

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

The listener subscribes to `agent/pre-step`, which fires as the agent prepares for a model call. It awaits `projectionReady` to get a usable projection handle, then calls `ctx.fiber.assertActive()` to check that the plugin is still active after the wait. The function also awaits `projectionReady` at the end so plugin initialization waits for the registration to complete.

`agent/pre-step` uses Cordis's `waterfall` middleware. `{ prepend: true }` places this listener before existing listeners. After obtaining the projection handle, it awaits `next()` to let the downstream listeners run. **It appends the reminder after they return**, so the reminder comes after the messages those listeners prepared.

Once `next()` returns, all of the following must hold for a reminder to be generated.

1. The step was accepted, so `decision.kind === 'enter'`.
2. The step's `signal` has not been aborted.
3. `todo_write` is available in the current agent's tool view.
4. `projectionHandle.stateOf(agent.session)` returns a list with unfinished items and a count **greater than or equal to** `interval`.

If any condition fails, the listener returns the downstream `decision` as it received it.

`renderReminder(todos, maxReminderChars)` generates the fixed guidance and checklist text. `...decision` carries forward the fields of the original decision. A new array with `...decision.messages` and the reminder holds the updated messages. `createUserMessage()` creates a `user`-role message. `source.kind: 'todo-reminder'` identifies its source, `form: 'snapshot'` marks it as a snapshot, and `sections` stores the same text in a named section.

**The count resets when the reminder is written to the session log.** Before building the model request, the Agent Loop writes the reminder as a `user/message` event. The projection sees its `todo-reminder` source and resets the count.

With `intervalSteps = 2`, an execution can look like this.

```text
Write a checklist with unfinished work      → count 0
Log the first assistant message            → count 1
Log the second assistant message           → count 2
Next accepted step meeting all conditions  → append the reminder to decision.messages
Log the reminder in the session            → count 0
Send the model request and log its reply   → count 1
```

`agent/pre-step` marks the point in the lifecycle when the agent is preparing for its next model inference. The reminder listener in this flow is registered when reminders are enabled.

```text
The Agent Loop prepares the next model request
    │
    ▼
Run agent/pre-step and await the downstream decision
    ├─ Step rejected or canceled → End this step
    └─ Step accepted and active
           │
           ▼
       Is todo_write available, with unfinished items and a count at the threshold?
           ├─ No → Continue preparing the model request
           └─ Yes → Append the reminder to decision.messages
                       │
                       ▼
                   Log a user/message, then build and send the model request
```

The flow is similar to middleware and interceptors in web frameworks, or around advice in Spring AOP.

---

## 8. Summary

For learning DeepSeek Harness plugin development, `tool-todo` is a useful place to start reading the source. Its work centers on maintaining a checklist. Following one `todo_write` call shows how tools, sessions, and lifecycle hooks fit together.

1. **How is a tool registered and executed?** `defineTool()` declares its arguments, and `execute()` processes the checklist and writes an event to the owning session.
2. **How does the UI checklist change?** `todo/write` records the entire list, and the `todos` projection computes the current display by processing events in order.
3. **How does the reminder enter a model request?** With reminders enabled, `agent/pre-step` reads `todoReminder` and appends the reminder to the request's messages when the conditions are met.
