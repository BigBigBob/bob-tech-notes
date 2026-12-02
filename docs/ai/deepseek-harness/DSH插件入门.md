---
translation_id: dsh-plugin-introduction
description: "从 TypeScript 示例入门 DeepSeek Harness 插件开发，涵盖工具注册、配置热重载、打包、服务、事件和 LLM 适配器。"
---

# DSH 插件入门

本文面向了解 TypeScript、初次开发 DeepSeek Harness（DSH）插件的读者。跟做第 1–3 章，你会从一条启动日志写到一个可配置的 `greet` 工具。后续章节可按需要查阅打包、生命周期、服务、事件和模型适配器。

[DeepSeek Harness 官方插件开发文档](https://deepseek-harness.github.io/deepseek-harness/develop/basic/)

**目录**

1. [第一个 DSH 插件](#first-plugin)
2. [开发一个 Tool](#build-a-tool)
3. [插件配置](#plugin-config)
4. [打包与安装插件](#package-a-plugin)
5. [插件的生命周期](#plugin-lifecycle)
6. [服务](#services)
7. [事件系统](#events)
8. [能力的三角色设计](#capability-design)
9. [LLM 适配器](#llm-adapters)

<a id="first-plugin" name="first-plugin"></a>

## 1. 第一个 DSH 插件

插件的定义是什么？

Harness 加载的插件可以使用函数、对象或类三种形式。本文先使用命名导出 `apply(ctx)` 的 TypeScript 模块。插件需要使用其他服务时，通过 `inject` 声明依赖。

插件的加载及运行机制：

本例通过 `--patch` 把 `scratch-plugin/cordis.yml` 叠加到 Web Profile。Harness 按配置加载模块，执行函数插件的入口或对象插件的 `apply()`，也可以实例化类插件。插件通过传入的 `ctx` 访问服务和注册功能。

最重要的是理解三个关键词：apply、ctx 和 inject。

* apply：插件的初始化入口。
* ctx：框架提供的上下文，可以访问服务、注册工具和事件。
* inject：声明插件运行需要哪些服务。

### 1.1 创建插件

先准备 DeepSeek Harness 源码，并按仓库根目录 `package.json` 中的 `engines.node` 和 `packageManager` 选择 Node.js 与 pnpm。在仓库根目录运行 `pnpm install` 和 `pnpm run build`，再用 `pnpm dsh web` 确认 Web UI 能启动。验证后停止该进程，继续下面的步骤。[官方源码启动说明](https://github.com/deepseek-ai/deepseek-harness#run-from-source)

#### 第一步 创建项目目录

在 DSH 源码根目录使用 Bash：

```bash
mkdir -p scratch-plugin/src
```

如果使用 PowerShell，运行：

```powershell
New-Item -ItemType Directory -Path 'scratch-plugin/src' -Force
```

目录结构如下：

```text
deepseek-harness/
├── scratch-plugin/
│   ├── src/
│   │   └── my-plugin.ts
│   └── cordis.yml
└── ...
```

其中：

* `my-plugin.ts`：负责插件的具体实现。
* `cordis.yml`：用于向 Harness 加载配置中插入本地插件。

#### 第二步 编写 `my-plugin.ts`

在 `my-plugin.ts` 中编写：

```typescript
import type { Context } from '@deepseek-ai/cordis';

export const name = 'hello-plugin';

export function apply(ctx: Context) {
  console.log('Hello from Harness plugin!');
}
```

上面的代码中有三个重要部分。

1. `name` 定义插件名称，便于框架识别及管理。
2. `apply(ctx)` 是插件的初始化函数。Harness 加载插件时会调用该函数。
3. `Context` 是 Cordis 框架提供的上下文对象。可以将它简单理解为 Spring Boot 的 `ApplicationContext`，但两者并非完全等价。例如，通过 `ctx` 可以访问框架提供的服务、注册工具和事件监听器。

#### 第三步 注册插件

在 `scratch-plugin/cordis.yml` 中添加：

```yaml
- insert:
    - id: hello
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-plugin.ts'
```

这里需要注意：

* id 是配置中的插件实例标识。
* YAML 中的 `name` 是模块路径。把 `/absolute/path/to/deepseek-harness` 替换为你的仓库根目录，例如 Windows 上的 `E:/code/deepseek-harness`。后续 YAML 里的同一占位路径也要替换。

#### 第四步 启动 Harness

启动命令如下：

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

如果成功，终端会输出：

```text
Hello from Harness plugin!
```

至此，一个最小的 Harness 插件就开发完成了。 这个插件只是在初始化时输出日志，并没有注册实际的 AI 工具，也不会自动在聊天界面显示一个新功能。

### 1.2 插件的生命周期管理

在传统的 Node.js 开发中，如果创建了定时器、网络连接或事件监听器，通常需要手动释放。

例如：

```typescript
const timer = setInterval(() => {
  console.log('heartbeat');
}, 5000);
```

当模块被卸载时，如果没有执行 `clearInterval()`，定时器可能会继续运行。

而DeepSeek Harness 提供了 `ctx.effect()` 来管理这些资源。

```typescript
import type { Context } from '@deepseek-ai/cordis';

export function apply(ctx: Context) {
  ctx.effect(() => {
    const timer = setInterval(() => {
      console.log('heartbeat');
    }, 5000);

    return () => {
      clearInterval(timer);
    };
  });
}
```

其运行过程大致可以分为以下几块：

1. 插件加载：Harness 调用 `apply(ctx)`
2. 注册effect：`ctx.effect()` 创建定时器或连接
3. 插件正常运行：执行插件功能
4. 插件卸载：执行返回的清理函数 `clearInterval()`

对于熟悉 Spring Boot 的读者，传给 `ctx.effect()` 的回调所返回的清理函数可以类比为 `@PreDestroy` 回调。

### 1.3 依赖注入机制

DeepSeek Harness 使用 inject 声明插件需要的服务。

例如：

```typescript
import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-tools';

export const name = 'search-plugin';

export const inject = ['tools'];

export function apply(ctx: Context) {
  // 此时 ctx.tools 已就绪，完整的工具注册示例见第 2 章。
  console.log('Tools service ready:', Boolean(ctx.tools));
}
```

这段代码主要体现两个概念。

1. 声明依赖，在inject中，意味着当前插件需要 tools 服务。
2. 获取服务，`ctx.tools`，通过 Context 访问该服务。

框架会确保声明的必要依赖就绪后，才运行插件的初始化逻辑。

可以将这种模式与Spring Boot进行对比：

```java
@Component
public class SearchPlugin {

    private final ToolService toolService;

    public SearchPlugin(ToolService toolService) {
        this.toolService = toolService;
    }

    @PostConstruct
    public void init() {
        // 注册工具
    }
}
```

两者的共同点是：插件不需要自行创建每个基础服务，而是声明所需依赖，并且最终由框架提供。

### 1.4 插件支持的三种开发形式

#### 函数形式

```typescript
import type { Context } from '@deepseek-ai/cordis';

export function apply(ctx: Context) {
  // 初始化逻辑
}
```

特点是简单，适合工具注册、事件处理等轻量功能。

#### 对象形式

```typescript
import type { Context } from '@deepseek-ai/cordis';

export default {
  name: 'example-plugin',
  inject: ['tools'],

  apply(ctx: Context) {
    // 初始化逻辑
  },
};
```

在对象形式中，插件的元数据、依赖和初始化逻辑都封装在一个对象中。

#### 类形式

```typescript
import { Service, type Context } from '@deepseek-ai/cordis';

export default class ExampleService extends Service {
  static inject = ['tools'];

  constructor(ctx: Context) {
    super(ctx, 'exampleService');
  }
}
```

适合需要将自身能力作为服务提供给其他插件的场景。

<a id="build-a-tool" name="build-a-tool"></a>

## 2. 开发一个 Tool

这里我们使用 greet 作为示例，实现一个简单功能：输入一个名字，返回一句问候语。

具体流程如下：

1. 用户输入： Use the greet tool to greet Ada.
2. LLM 选择调用 `greet`，传入参数 `{"name": "Ada"}`。
3. 工具执行： Hello, Ada!
4. LLM 收到工具结果，随后生成回复。

需要明确的是：Tool 不是 LLM，而是由 LLM 可以调用的外部程序能力。

### 2.1 注册并测试 `greet`

#### 第一步 创建工具插件

工具插件的目录结构继续保持为：

```text
deepseek-harness/
├── scratch-plugin/
│   ├── cordis.yml
│   └── src/
│       └── my-plugin.ts
```

将 `my-plugin.ts` 修改为以下代码（官方完整示例）：

```typescript

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'greet-tool'
export const inject = ['tools']

export function apply(ctx: Context) {
  ctx.tools.register(defineTool({
    name: 'greet',
    description: 'Greet someone by name.',
    parameters: {
      name: {
        type: 'string',
        required: true,
        description: 'The name to greet',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [
        { type: 'text', text: value },
      ],
    },
    async execute(args) {
      return `Hello, ${args.name}!`
    },
  }))
}
```

这里有两个不同的 name：

* `export const name = 'greet-tool'` 声明插件名称。
* `defineTool({ name: 'greet', … })` 中的 `greet` 是模型调用工具时使用的名称。

一个插件也可以注册多个 Tool，因此插件和 Tool 不是一对一关系。

#### 第二步 复用插件配置

继续使用第 1.1 节的 `scratch-plugin/cordis.yml`。`id: hello` 对应的模块仍然是 `scratch-plugin/src/my-plugin.ts`。

#### 第三步 启动并测试

如果上一章的 DSH 进程仍在运行，先停止它。然后在源码仓库根目录重新启动：

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

打开 Web UI 的默认地址 [http://127.0.0.1:3080](http://127.0.0.1:3080)，选择工作区并配置可用模型，然后在对话框输入：

```text
Use the greet tool to greet Ada.
```

![Web UI 对话显示“已调用工具”](assets/1.webp)

展开工具调用详情，确认工具名为 `greet`、参数为 `{"name":"Ada"}`，结果为 `Hello, Ada!`。

![greet 工具详情显示 Ada 参数和 Hello, Ada! 返回值](assets/2.webp)

#### 完整执行流程

1. 用户发送消息 ：Use the greet tool to greet Ada
2. DeepSeek Harness 组装 LLM 请求 ：附带工具的 name / description / parameters
3. LLM 决定调用 `greet`，生成工具名和参数 `{"name": "Ada"}`。
4. DeepSeek Harness 执行工具 ：参数校验 → `execute()` → 输出校验 → `render()`
5. 工具结果返回 LLM ：Hello, Ada!
6. LLM 生成最终回复 ：Agent 向用户返回回复内容

### 2.2 理解代码

#### `inject` 声明依赖

```typescript
export const inject = ['tools']
```

它告诉 Cordis：当前插件依赖 DeepSeek Harness 的 tools 服务。

Cordis 会等待该服务就绪后再初始化插件。

这与 Spring Boot 中构造器注入 ToolService 的思想类似。

#### `defineTool()` 声明工具

```typescript
defineTool({
  name: 'greet',
  description: 'Greet someone by name.',
})
```

其中：

* name：用于标识和调用工具。
* description：告诉模型这个工具能做什么。

description 尤其重要，因为它会影响模型选择工具的行为。

例如，如果一个工具叫 search\_product，那么描述应该明确说明它是用于商品搜索，而不是仅仅写成 Search something。

#### `parameters` 定义参数

```typescript
parameters: {
  name: {
    type: 'string',
    required: true,
    description: 'The name to greet'
  }
}
```

上面的代码表示工具需要一个必填字符串参数 name。

defineTool 会根据 parameters 推导 TypeScript 参数类型，并在运行时校验实际传入的参数。也就是说，它不仅有类型提示，还具有运行时参数约束。

#### `execute()` 执行工具逻辑

```typescript
async execute(args) {
  return `Hello, ${args.name}!`
}
```

这一部分才是真正的业务实现。

在实际项目中，可以执行数据库查询、调用 HTTP API、进行商品分析或者运行其他业务服务。

注意：`execute()` 是 DeepSeek Harness 调度运行的函数，不是 LLM 自己执行的代码。

#### `output.schema` 与 `output.render()`

```typescript
output: {
  schema: { type: 'string' },
  render: (_args, value) => [
    { type: 'text', text: value }
  ],
}
```

`output.schema` 负责声明并校验 `execute()` 返回的规范数据。

`output.render()` 负责把规范数据转换为提供给模型的内容。

### 2.3 排查插件加载和工具调用

先确认 `hello` 条目是否进入 Web Profile 的合成配置。在 DSH 源码仓库根目录执行：

```shell
pnpm dsh --profile web --patch ./scratch-plugin/cordis.yml --dump-config
```

| 现象 | 检查方法 |
| --- | --- |
| 合成配置中找不到 `hello` | 检查 `--patch` 是否指向当前的 `scratch-plugin/cordis.yml`，并确认插件条目位于 `insert` 下。 |
| 能找到 `hello`，启动时却报错 | 确认条目的 `name` 指向实际存在的 `my-plugin.ts`，再查看终端打印的模块加载或依赖错误。 |
| 模型回复了问候，界面没有工具调用卡片 | 确认工作区和模型可用，再明确要求调用 `greet`。调用成功后，展开工具记录核对名称与参数。 |
| `greet` 已执行，问候语与预期不符 | 确认加载的是本章的 `my-plugin.ts`。如果已经做到第 3 章，再检查 `config.greeting` 和配置是否已重载。 |

如果需要单独验证工具执行，可以按官方 Cordis 教程直接调用工具执行服务，在没有模型请求的情况下检查返回值。[官方工具执行示例](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-tutorial/07-into-the-harness.md)

<a id="plugin-config" name="plugin-config"></a>

## 3. 插件配置

DeepSeek Harness 插件通过 Config 定义配置结构，通过 Schemastery 实现运行时校验，再通过 `apply(ctx, config)` 获取最终配置。

### 3.1 为什么需要插件配置？

先看一个简单例子，假设我们创建了一个 greet Tool：

```typescript
async execute(args) {
  return `Hello, ${args.name}!`
}
```

现在有一个新需求：希望在不同的部署环境使用不同的问候语。

例如：

* 开发环境使用 Hello。
* 测试环境使用 Hi。
* 生产环境使用 Welcome。

最简单的方法是直接修改代码，但这样存在问题：每次修改问候语，都需要修改 TypeScript 源代码。

更合理的方式是让问候语变成一个配置项：

```yaml
config:
  greeting: 'Welcome'
```

这样的话，插件在运行时就可以从外部读取配置，同一份插件代码可以在不同环境下使用不同配置。

```typescript
return `${config.greeting}, ${args.name}!`
```

### 3.2 定义配置类型和 Schema

```typescript

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'

export const name = 'my-plugin'

// 1. 声明 TypeScript 配置类型
export interface Config {
  greeting: string
  maxRetries: number
  verbose?: boolean
}

// 2. 定义运行时配置 Schema
export const Config: Schema<Config> = Schema.object({
  greeting: Schema.string().default('Hello'),
  maxRetries: Schema.number().default(3),
  verbose: Schema.boolean().default(false),
})

// 3. 获取配置并初始化插件
export function apply(ctx: Context, config: Config) {
  console.log(config.greeting)
}

```

为什么同时定义 interface Config 和 const Config？

这是因为 TypeScript 的类型检查与 JavaScript 运行时校验是两回事。

* interface Config 表示TypeScript 类型声明，在编译阶段生效，主要用于编辑器提示、静态类型检查
* const Config 表示JavaScript 运行时对象，在运行阶段生效，主要用于校验实际传入的配置数据

### 3.3 配置如何传入插件？

配置传入插件的过程如下：

1. `cordis.yml` ：在配置文件中，声明 greeting、maxRetries、verbose
2. Cordis 读取配置 ：将 YAML 配置映射给插件实例
3. Config Schema 校验 ：校验类型、必填字段、填充默认值
4. `apply(ctx, config)`：接收经过 Schema 处理的配置
5. 插件业务逻辑 ：使用 config.greeting 等参数

### 3.4 让问候语可配置

#### 第一步 修改 `my-plugin.ts`

```typescript

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'greet-plugin'
export const inject = ['tools']

// 配置类型
export interface Config {
  greeting: string
  verbose: boolean
}

// 配置 Schema
export const Config: Schema<Config> = Schema.object({
  greeting: Schema.string().default('Hello'),
  verbose: Schema.boolean().default(false),
})

// 插件初始化
export function apply(ctx: Context, config: Config) {

  if (config.verbose) {
    console.log('[greet-plugin] config:', config)
  }

  ctx.tools.register(defineTool({
    name: 'greet',
    description: 'Greet someone by name.',

    parameters: {
      name: {
        type: 'string',
        required: true,
        description: 'The name to greet',
      },
    },

    output: {
      schema: { type: 'string' },
      render: (_args, value) => [
        { type: 'text', text: value },
      ],
    },

    async execute(args) {
      return `${config.greeting}, ${args.name}!`
    },
  }))
}

```

#### 第二步 修改 `cordis.yml`

在 `scratch-plugin/cordis.yml` 的 `id: hello` 条目下添加 `config`，修改后的文件如下。

```yaml
- insert:
    - id: hello
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-plugin.ts'
      config:
        greeting: 'Welcome'
        verbose: true
```

#### 第三步 重启 DSH 并测试

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

在 Web UI 输入：

```text
Use the greet tool to greet Ada.
```

当 Agent 成功调用 greet Tool 后，工具结果应为：

```text
Welcome, Ada!
```

![greet 工具详情显示配置生效后的返回值 Welcome, Ada!](assets/3.webp)

*展开工具调用详情，在「结果」一栏查看 YAML 配置是否生效。*

### 3.5 HMR 与配置热重载

接着第 3.4 节测试。保持默认 Web Profile 运行，先在工具详情中确认当前结果是 `Welcome, Ada!`。

1. 在 `scratch-plugin/cordis.yml` 中仅删除 `greeting: 'Welcome'`，保留 `verbose: true` 和 `id: hello` 条目，保存文件。
2. 等终端再次打印 `[greet-plugin] config:` 后，用同一条提示调用 `greet`。工具应返回 `Hello, Ada!`，其中 `Hello` 来自 Schema 的默认值。
3. 在原位置加回 `greeting: 'Welcome'` 并保存。等配置日志再次出现后，调用 `greet`，工具应恢复返回 `Welcome, Ada!`。

默认 Web Profile 会监听 YAML 补丁的变化。本例中，配置更新会触发插件重新加载，旧实例的作用域资源随之清理，新实例通过 `apply(ctx, config)` 重新注册工具。若使用的 Profile 关闭了配置热重载，保存 YAML 后需重启。替换 `my-plugin.ts` 源码时按前文步骤重启。[官方启动与热重载说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/boot/app-boot/README.md)

<a id="package-a-plugin" name="package-a-plugin"></a>

## 4. 打包与安装插件

本章节主要介绍如何把自己开发的 Harness 插件从本地 TypeScript 文件，转变为可以安装、复用和分发的插件包。

### 4.1 Bundle 和 Profile

#### Bundle

Bundle 本质上是一个 npm 包，但它包含 DeepSeek Harness 专用的元数据：

```json
{
  "dsh": {
    "bundle": {
      "patch": "./cordis.patch.yml"
    }
  }
}
```

这个声明告诉 DeepSeek Harness： 安装这个 npm 包后，还应该读取 `cordis.patch.yml`，将其中的插件注册配置加入运行环境。 因此 Bundle 不只是一个普通的 JavaScript 库，还携带了如何将插件接入DeepSeek Harness 的配置。

#### Profile

Profile 是 Deepseek Harness 用来描述一套运行环境的目录。

例如：

```text
\Users\Administrator\.dsh\
└── profiles\
    ├── web\
    ├── headless\
    └── demo\
```

每个 Profile 可以拥有自己的：

* 已安装 npm 依赖
* Bundle 列表及加载顺序
* `cordis.patch.yml` 用户配置

例如，web Profile 用来启动 Web UI，而 demo 可以是我们专门创建的实验环境。

DeepSeek Harness 官方内置了 5 种 Profile 模板：

* web：用于启动浏览器 Web UI，进行交互式 Agent 开发，执行命令：pnpm dsh web
* headless：用于执行一次性 Agent 任务，不启动 Web UI，执行命令：pnpm dsh headless "任务"
* sdk：用于通过 JSON-RPC stdio 为 SDK 提供运行时，执行命令：pnpm dsh sdk
* sdk-minimal：用于精简的 SDK 运行时，不加载完整基础 Bundle，执行命令：pnpm dsh sdk-minimal
* acp：用于提供 ACP（Agent Client Protocol）接口，执行命令：pnpm dsh acp

总结来说就是，Bundle 是开发者分发的功能包，而Profile 是使用者运行这些功能包的环境。

### 4.2 如何将插件打包为 Bundle？

#### 第一步 创建目录结构

```text
deepseek-harness/
└── hello-plugin/
    ├── package.json
    ├── cordis.patch.yml
    └── index.js
```

* `package.json`文件用于描述：npm 元数据、Bundle 声明
* `cordis.patch.yml`文件用于声明：该 Bundle 应加载的插件
* `index.js`文件用于描述：插件的实际 JavaScript 代码

#### 第二步 编写 `package.json`

```json
{
  "name": "dsh-hello-plugin",
  "version": "0.1.0",
  "type": "module",
  "main": "index.js",
  "files": [
    "index.js",
    "cordis.patch.yml"
  ],
  "dsh": {
    "bundle": {
      "patch": "./cordis.patch.yml"
    }
  }
}
```

* `name` 是 npm 包名，用于安装和引用。
* `main` 指定包的入口文件 `index.js`。
* `files` 指定打包时包含的文件，这里包括 `index.js` 和 `cordis.patch.yml`。
* `dsh.bundle.patch` 指向这个 Bundle 提供的补丁文件。

#### 第三步 编写 `index.js`

```javascript
export const name = 'hello-plugin'

export function apply() {
  console.log('[hello-plugin] plugin loaded!')
}
```

#### 第四步 编写 `cordis.patch.yml`

```yaml
- insert:
    - id: hello
      name: dsh-hello-plugin
```

### 4.3 安装 Bundle 到指定 Profile

从 DeepSeek Harness 源码运行 CLI 时，在包含 `hello-plugin/` 的仓库根目录执行：

```shell
pnpm dsh plugin --profile web add ./hello-plugin
```

具体的流程如下：

1. 初始化 Profile。首次使用 `web` 时，从内置 Web 模板创建。
2. 安装 npm 包。pnpm 链接本地的 `hello-plugin` 目录。
3. 更新 Bundle 列表。DSH 识别 `dsh.bundle`，将新 Bundle 加到 `web` 的列表中。

使用默认 Web 模板时，安装后的 `package.json` 类似下面这样：

```json
{
  "name": "dsh-profile-web",
  "private": true,
  "dependencies": {
    "dsh-hello-plugin": "link:/path/to/hello-plugin"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "@deepseek-ai/dsh-base",
        "@deepseek-ai/dsh-web-app",
        "dsh-hello-plugin"
      ]
    }
  }
}
```

`dsh.profile.bundles` 中的顺序就是 Bundle 的加载顺序。

先检查合成后的配置是否包含 `dsh-hello-plugin` 提供的配置层和 `hello` 插件条目：

```shell
pnpm dsh --profile web --dump-config
```

停止前一章的 DSH 进程，然后直接运行 `pnpm dsh web`，在终端查找 `[hello-plugin] plugin loaded!`。此时由已安装的 Bundle 注册 `hello`。

Bundle 可以提供稳定的基础功能，而 `--patch` 可以用于开发或部署时的临时覆盖。

卸载命令如下：

```shell
pnpm dsh plugin --profile web remove dsh-hello-plugin
```

### 4.4 Harness 的多层配置加载机制

官方规定了按照以下的顺序加载配置：

1. **Bundle 配置（最低优先级）**

   按照 `dsh.profile.bundles` 中的顺序加载。后续补丁可以按 `id` 更新已有条目。覆盖 `config` 时会替换整个配置值，需要保留的字段应一并写入。

2. **Profile 配置**

   `$DSH_HOME/profiles/web/cordis.patch.yml`

3. **Home 全局配置**

   `$DSH_HOME/cordis.patch.yml`

4. **命令行 `--patch`（最高优先级）**

   临时覆盖配置，多个 `--patch` 按命令行顺序应用

### 4.5 如何发布 Harness Bundle？

#### 通过 npm 发布

正式发布时，可以先构建 TypeScript 源码，再执行：

```shell
pnpm publish
```

用户随后可以安装：

```shell
dsh plugin --profile web add your-package
```

如果代码使用 TypeScript，应确保发布之前已经构建出 lib/ 等 JavaScript 产物，并且 main、files 等字段指向真实文件。

#### 通过 GitHub 安装

```shell
dsh plugin --profile demo add github:you/hello-plugin
```

但这里有一个重要问题。

如果 GitHub 仓库只有 TypeScript 源码，而插件入口指向 `lib/index.js`，安装过程中需要先生成这个文件。

官方推荐在 `package.json` 中提供 prepare 脚本。

示例：

```json
{
  "scripts": {
    "build": "tsdown",
    "prepare": "pnpm run build"
  }
}
```

如果 pnpm 提示 Git 依赖的构建脚本被阻止，在对应 Profile 的 `pnpm-workspace.yaml` 中用 `allowBuilds` 放行提示中列出的包名，再重试安装。[官方打包与安装说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md#installing-from-github-the-build-script-catch)

#### 通过 tarball 安装

开发者先运行下面的打包命令，随后将生成的 .tgz 文件交付给使用者。（注意：需要在待打包的插件目录下执行这个命令）

```shell
pnpm pack
```

按前面的包名和版本，生成的文件是 `dsh-hello-plugin-0.1.0.tgz`。进入该文件所在目录后安装：

```shell
dsh plugin --profile demo add ./dsh-hello-plugin-0.1.0.tgz
```

以上安装命令使用已安装的 `dsh` CLI。从源码仓库运行时，使用 `pnpm dsh`，并按实际位置调整本地归档路径。

这种方式特别适合内网分发或者无需公开到 npm 的插件。

<a id="plugin-lifecycle" name="plugin-lifecycle"></a>

## 5. 插件的生命周期

DeepSeek Harness 的每个插件都拥有独立的 Fiber 作用域。Cordis 根据服务依赖决定插件何时加载，并在插件卸载时自动清理该作用域所拥有的资源。

### 5.1 Fiber

在 DeepSeek Harness 中，每次插件被加载时，Cordis 都会为该插件创建一个独立的 Fiber 作用域。

可以把 Fiber 理解为： 一个负责跟踪插件状态、注册资源以及清理过程的运行时管理单元。

Fiber定义了六种状态：

* PENDING ：等待依赖，tools 服务尚未就绪
* LOADING ：执行初始化，正在运行 `apply(ctx)`
* FAILED ：初始化失败，`apply()` 抛出异常
* ACTIVE ：正常运行，Tool 已注册，可以被调用
* UNLOADING ：释放资源，关闭连接、注销 Tool
* DISPOSED ： 卸载完成，插件作用域已结束

### 5.2 用 `inject` 声明服务依赖

```typescript
import type { Context } from '@deepseek-ai/cordis'

export const name = 'my-agent-plugin'
export const inject = ['tools', 'llm']

export function apply(ctx: Context) {
  // tools 和 llm 已经就绪
  console.log('Agent plugin activated')
}
```

这段代码告诉 Cordis： 当前插件必须依赖 tools 和 llm 两项服务。只有它们都就绪时，才能执行 `apply()`。

当插件依赖的必需服务消失时，Cordis 会自动卸载依赖它的插件；服务恢复后，再重新加载。

### 5.3 插件嵌套

通常我们会通过 `cordis.yml` 来注册插件。 但 Cordis 也允许在一个插件内部动态创建另一个插件：ctx.plugin(childPlugin)

```typescript
import type { Context } from '@deepseek-ai/cordis'

function childPlugin(ctx: Context) {
  console.log('Child plugin loaded')

  ctx.effect(() => {
    return () => {
      console.log('Child plugin disposed')
    }
  })
}

export function apply(ctx: Context) {
  console.log('Parent plugin loaded')

  ctx.plugin(childPlugin)
}
```

这里需要注意的是：子插件拥有自己独立的Fiber生命周期。

DeepSeek Harness 官方还提供了主动卸载能力：

```typescript
import type { Context } from '@deepseek-ai/cordis'

declare const ctx: Context
declare function myPlugin(ctx: Context): void

const fiber = ctx.plugin(myPlugin)

// 主动卸载插件
await fiber.dispose()
```

<a id="services" name="services"></a>

## 6. 服务

Service 主要解决的是：一个插件如何向其他插件提供可复用的能力，而不需要插件之间直接创建或管理对方的实例。

假设你正在开发一个包含多个插件的 Agent 系统：

```text
Agent Runtime
│
├── 商品搜索插件
├── 商品分析插件
├── 利润计算插件
└── 日志监控插件
```

在上面的这几个插件可能都需要调用相同的数据库、缓存或者日志服务。

如果每个插件都独立创建这些资源，会带来资源重复创建、配置分散和生命周期难以管理的问题。

DeepSeek Harness 的解决方式是让某个插件提供 Service，其他插件通过 Context 使用它。

这与 Spring Boot 的依赖注入思想非常类似。

```java
@Service
public class DatabaseService {
    public void save(String data) {
        // 数据持久化
    }
}

@Component
public class ProductService {
    private final DatabaseService databaseService;

    public ProductService(DatabaseService databaseService) {
        this.databaseService = databaseService;
    }
}
```

### 6.1 开发自定义 Service

官方推荐使用 Cordis 提供的 Service 基类。

例如，我们开发一个日志指标服务 MetricsService，让其他插件能够统一记录业务指标。

#### 定义 Service 类

```typescript
import { Service, type Context } from '@deepseek-ai/cordis'

declare module '@deepseek-ai/cordis' {
  interface Context {
    metrics: MetricsService
  }
}

export default class MetricsService extends Service {

  constructor(ctx: Context) {
    super(ctx, 'metrics')
  }

  record(event: string, value: number): void {
    console.log(`[metrics] ${event}: ${value}`)
  }
}
```

super(ctx, 'metrics') 这行代码会将当前服务实例注册为名为 metrics 的服务，供其他插件通过 ctx.metrics 使用。

Service 子类自身也是一种类形式的 Cordis 插件，因此它可以由插件加载器直接加载，也可以通过 `ctx.plugin()` 动态挂载。

#### 在消费方调用自定义 Service

```typescript
import type { Context } from '@deepseek-ai/cordis'

export const name = 'business-plugin'
export const inject = ['metrics']

export function apply(ctx: Context) {
  ctx.metrics.record('tool_call', 1)
}
```

### 6.2 必须依赖和可选依赖

官方将服务依赖分为两种使用方式。

#### 用 `inject` 声明必需依赖

例如，商品搜索插件中没有数据库就无法工作：

```typescript
export const inject = ['database']
```

如果 database 没有提供，插件保持 PENDING，不会执行 `apply()`。

#### 用 `ctx.get()` 获取可选服务

例如，日志统计服务缺失不应该阻止商品搜索功能：

```typescript
export function apply(ctx: Context) {
  const metrics = ctx.get('metrics')

  metrics?.record('plugin_loaded', 1)
}
```

上面代码中的 `ctx.get('metrics')`，表示用于获取服务，如果服务不存在，可以得到 undefined。

metrics?.record(...) 是 TypeScript 的可选链语法，只有服务存在时才执行方法。

### 6.3 注册并调用 Greeter 服务

#### 第一步 创建目录结构

```text
scratch-plugin/
├── cordis.yml
└── src/
    ├── greeter.ts
    └── consumer.ts
```

#### 第二步 实现服务提供方 `greeter.ts`

```typescript

import { Service, type Context } from '@deepseek-ai/cordis'

// 扩展 Context 类型
declare module '@deepseek-ai/cordis' {
  interface Context {
    greeter: GreeterService
  }
}

// 定义服务
export class GreeterService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'greeter')
  }

  greet(name: string): string {
    return `Hello, ${name}!`
  }
}

// 定义插件入口
export const name = 'greeter-provider'

export function apply(ctx: Context) {
  console.log('[provider] loading')
  ctx.plugin(GreeterService)
}

```

#### 第三步 实现服务消费方 `consumer.ts`

```typescript

import type { Context } from '@deepseek-ai/cordis'
import type { GreeterService } from './greeter'

export const name = 'greeter-consumer'
export const inject = ['greeter']

export function apply(ctx: Context) {
  const greeter: GreeterService = ctx.greeter

  const result = greeter.greet('Ada')

  console.log('[consumer]', result)
}

```

#### 第四步 配置 `cordis.yml`

用以下内容替换 `scratch-plugin/cordis.yml`。

```yaml
- insert:
    - id: greeter-provider
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/greeter.ts'

    - id: greeter-consumer
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/consumer.ts'
```

#### 第五步 验证依赖机制

在源码仓库根目录运行 `pnpm dsh web --patch ./scratch-plugin/cordis.yml`，终端应出现 `[provider] loading` 和 `[consumer] Hello, Ada!`。

然后暂时移除 `greeter-provider` 条目，只保留消费方：

```yaml
- insert:
    - id: greeter-consumer
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/consumer.ts'
```

重新启动后，消费方会因为缺少 greeter 服务而保持 PENDING，正常情况下不会执行其 `apply()`。

这是 Cordis 依赖注入机制最直观的验证方法。

<a id="events" name="events"></a>

## 7. 事件系统

插件不仅可以通过 Service 直接调用其他插件提供的能力，还可以通过 Event 实现松耦合通信。

假设我们正在开发一个 AI Agent 平台，需要支持下面三个插件：

* tool-executor：负责执行 Agent 的工具调用。
* tool-logger：负责记录工具执行日志。
* tool-monitor：负责统计工具执行情况。

如果不使用事件系统，tool-executor（工具执行插件）需要直接调用tool-logger（记录日志插件）和tool-monitor（统计指标插件）。它们之间形成了直接的依赖。

这种设计存在一定的耦合：

* 增加审计插件，可能需要修改工具执行逻辑。
* 移除日志插件，需要确保相关调用不受影响。
* 插件之间存在显式依赖关系。

使用事件系统后，结构就发生了变化，就可以弥补上面的这些缺陷。

![工具执行完成后，tools/result 事件分发给日志、监控和审计插件](assets/4.webp)

这样，新增一个 tool-audit 审计插件时，只需要监听对应事件，不必修改工具执行插件。

这就是 DSH 文档所强调的 松耦合扩展机制。

### 7.1 事件系统的五种分发模式

| 模式 | 执行方式 | 返回值与控制 | 典型用途 |
| --- | --- | --- | --- |
| `emit` | 同步广播 | 忽略返回值 | 日志、通知 |
| `parallel` | 异步并发 | 等待所有监听器，汇总失败 | 并发执行独立任务 |
| `bail` | 同步顺序 | 遇到有效返回值立即停止 | 权限判断、规则匹配 |
| `serial` | 异步顺序 | 等待并支持提前停止 | 异步校验、决策 |
| `waterfall` | 中间件调用链 | 使用 `next()` 控制下游 | 请求拦截、数据包装 |

emit 和 parallel 适合通知多个插件；bail 和 serial 适合让多个插件参与同一个决策；waterfall 则适合在执行过程前后插入可组合的逻辑。

下面的 `demo/*` 是自定义事件。第一个示例通过 TypeScript 的模块扩展声明这些事件。其余示例中的 `ctx` 同样来自插件入口，其中 `saveLog()`、`updateMetrics()` 和两个检查函数代表业务逻辑。

#### `emit` 同步广播

```typescript
import type { Context } from '@deepseek-ai/cordis'

declare module '@deepseek-ai/cordis' {
  interface Events {
    'demo/ready'(data: { id: string }): void
    'demo/process'(): Promise<void>
    'demo/check'(input: string): string | undefined
    'demo/validate'(userId: string): Promise<string | undefined>
    'demo/execute'(input: string, next: () => Promise<string>): Promise<string>
  }
}

export function apply(ctx: Context) {
  // 监听器 A
  ctx.on('demo/ready', (data) => {
    console.log('插件 A 收到：', data)
  })

  // 监听器 B
  ctx.on('demo/ready', (data) => {
    console.log('插件 B 收到：', data)
  })

  // 触发事件
  ctx.emit('demo/ready', { id: 'agent-001' })
}
```

当执行 `ctx.emit()` 时，事件分发器会调用相应监听器。

emit() 不会等待异步监听器完成。因此，如果业务要求监听器完成特定动作后，才能执行下一步，就不能简单地依赖 emit()。

#### `parallel` 并发执行

如果希望触发所有监听器，并且等所有异步工作完成，可以使用 parallel()。

```typescript
ctx.on('demo/process', async () => {
  await saveLog()
})

ctx.on('demo/process', async () => {
  await updateMetrics()
})

await ctx.parallel('demo/process')
console.log('监听器全部完成')
```

`parallel()` 并发执行监听器，等待所有监听器结束。如果其中有失败，返回的 Promise 会以 `AggregateError` 拒绝。示例中的“监听器全部完成”会在所有监听器成功时打印。[Cordis 事件实现](https://github.com/deepseek-ai/deepseek-harness/blob/master/vendor/cordis/src/events.ts)

#### `bail` 同步短路

bail() 的特点是：监听器按照顺序执行，一旦某个监听器返回有效结果，就不再继续执行后续监听器。

```typescript
ctx.on('demo/check', (input) => {
  if (input === 'admin') {
    return 'matched-admin'
  }
})

ctx.on('demo/check', (input) => {
  if (input === 'guest') {
    return 'matched-guest'
  }
})

const result = ctx.bail('demo/check', 'admin')

console.log(result) // matched-admin
```

这里有一个容易忽略的细节：

bail() 的短路条件不是返回 true，官方定义为返回值不是 null、false 或 undefined 就短路。

#### `serial` 异步短路

serial() 和 bail() 的核心区别是异步等待。

```typescript
ctx.on('demo/validate', async (userId) => {
  const blocked = await checkUserBlocked(userId)

  if (blocked) {
    return 'USER_BLOCKED'
  }
})

ctx.on('demo/validate', async (userId) => {
  const expired = await checkUserExpired(userId)

  if (expired) {
    return 'USER_EXPIRED'
  }
})

const result = await ctx.serial(
  'demo/validate',
  'user-001'
)
```

我们可以这样理解：

* bail：同步职责链。
* serial：异步职责链。

但它们的监听器仍然可以通过返回值影响后续分发，并非无条件执行完所有监听器。

#### `waterfall` 中间件调用链

它不是单纯地从前往后执行监听器，而是允许每个监听器通过 `next()` 包装下游执行过程。

这非常类似于 Java Spring 的 Filter、Interceptor，以及 Python Web 框架的 Middleware。

```typescript
ctx.on('demo/execute', async (input, next) => {
  console.log('A：执行前')

  const result = await next()

  console.log('A：执行后')
  return `[A] ${result}`
})

ctx.on('demo/execute', async (input, next) => {
  console.log('B：执行前')

  const result = await next()

  console.log('B：执行后')
  return `[B] ${result}`
})

const result = await ctx.waterfall(
  'demo/execute',
  'hello',
  async () => '原始结果'
)

console.log(result)
```

上面的代码的执行结果为：

```text
A：执行前
B：执行前
B：执行后
A：执行后
[A] [B] 原始结果
```

**这里需要额外说明一点：如果监听器没有调用** `next()`**，就可以阻止后续执行。**

```typescript
ctx.on('demo/execute', async (input, next) => {
  if (input === 'dangerous') {
    return '已拦截'
  }

  return next()
})
```

当输入 `dangerous` 时，后续监听器以及最终执行函数都不会运行。

这正是 DSH 实现权限审批、工具执行拦截、请求参数调整等插件扩展能力的基础。

### 7.2 内置事件

DeepSeek Harness的内置事件：

| 事件 | 用途 | 模式 |
| --- | --- | --- |
| `agent/status` | Agent 状态变化 | `emit` |
| `agent/pre-step` | 进入 Step 前进行决策 | `waterfall` |
| `agent/request` | 调整 LLM 调用配置 | `waterfall` |
| `agent/request-error` | 请求失败处理 | `waterfall` |
| `tools/result` | 观察工具执行结果 | `emit` |
| `session/event` | 监听会话日志追加 | `emit` |
| `session/flush` | 等待会话持久化检查点 | `parallel` |

这些都是 DSH 插件可以订阅的 Cordis 事件。各自的参数和分发模式在官方子系统参考文档中有明确声明。

### 7.3 事件监听器的自动清理

```typescript
export function apply(ctx: Context) {
  ctx.on('tools/result', handler)
}
```

在上面的代码中，通过 `ctx.on()` 注册的监听器由当前插件的生命周期管理。

也就是说，当插件被卸载时，Cordis 会自动注销它关联的监听器，从而避免插件已经卸载，但事件回调仍然执行的情况。

官方 API 还提供两个补充能力：

```typescript
// 只监听一次
ctx.once('demo/ready', handler)

// 显式取消监听
const dispose = ctx.on('demo/ready', handler)
dispose()
```

### 7.4 用 Tool-Logger 记录工具调用

插件的整体工作流程如下：

1. **Agent 调用工具**：例如 greet、bash、web\_search
2. **DSH ToolsService**：执行工具并处理结果
3. 触发 `tools/result` 事件：Cordis Event / emit
4. **tool-logger 插件**：`ctx.on('tools/result', callback)`
5. **终端打印工具执行日志**

#### 第一步 创建插件目录

`deepseek-harness/scratch-plugin`

![Tool-Logger 示例目录包含 tool-logger.ts、greet-tool.ts 和 cordis.yml](assets/5.webp)

#### 第二步 实现插件代码

`greet-tool.ts` 注册用于测试的 `greet` 工具。

```typescript

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'greet-tool'
export const inject = ['tools']

export function apply(ctx: Context) {
  console.log('[greet-tool] Plugin loaded')

  ctx.tools.register(
    defineTool({
      name: 'greet',

      description: 'Greet someone by name.',

      parameters: {
        name: {
          type: 'string',
          required: true,
          description: 'The name to greet',
        },
      },

      output: {
        schema: { type: 'string' },

        render: (_args, value) => [
          {
            type: 'text',
            text: value,
          },
        ],
      },

      async execute(args) {
        return `Hello, ${args.name}!`
      },
    }),
  )
}

```

`tool-logger.ts` 订阅工具执行结果，记录工具名和执行状态。对于示例中的 `greet`，调用成功时额外记录 `name` 和一段文本结果，便于核对输入与输出。

```typescript
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-tools'

export const name = 'tool-logger'
export const inject = ['tools']

export function apply(ctx: Context) {
  console.log('[tool-logger] Plugin loaded')

  ctx.on('tools/result', (exec, result) => {
    const success = !result.isError
    console.log(`[tool-logger] Tool: ${exec.name}`)
    console.log(`[tool-logger] Success: ${success}`)

    if (exec.name !== 'greet' || !success) return

    const args = exec.arguments
    if (typeof args === 'object' && args !== null && 'name' in args && typeof args.name === 'string') {
      console.log(`[tool-logger] Arguments: ${JSON.stringify({ name: args.name })}`)
    }

    const preview = result.content
      .flatMap(block => block.type === 'text' ? [block.text] : [])
      .join('\n')
      .slice(0, 200)
    console.log(`[tool-logger] Result: ${JSON.stringify(preview)}`)
  })
}
```

#### 第三步 配置 `cordis.yml`

用以下内容替换 `scratch-plugin/cordis.yml`。此前的 `my-plugin.ts` 也注册了 `greet`，本节只加载新的工具插件和日志插件。

```yaml


- insert:
    - id: tool-logger
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/tool-logger.ts'

    - id: greet-tool
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/greet-tool.ts'


```

#### 第四步 启动 Web UI

```bash
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

#### 第五步 在 DSH 中发起调用

```text
请调用 greet 工具，传入 name="Alice"，然后告诉我工具返回了什么。
```

调用成功后，终端应出现以下日志。其他工具的日志只含名称和执行状态。

```text
[tool-logger] Tool: greet
[tool-logger] Success: true
[tool-logger] Arguments: {"name":"Alice"}
[tool-logger] Result: "Hello, Alice!"
```

<a id="capability-design" name="capability-design"></a>

## 8. 能力的三角色设计

本节主要讲的是：**如何将一项业务能力拆分成可复用、可替换、可扩展的插件**。

对于需要替换实现的通用能力，DSH 官方文档建议区分三个角色。各角色需要独立演进或替换时，可以拆成不同的包。

| 角色 | 中文名称 | 核心职责 |
| --- | --- | --- |
| Service Definition | 服务定义 | 定义能力接口和请求、响应类型 |
| Service Provider | 服务提供方 | 实现能力的具体业务逻辑 |
| Consumer | 服务消费方 | 调用服务，并向 Agent 或其他模块暴露能力 |

例如实现一个 Bash 命令执行工具：

* dsh-shell 定义如何执行命令的接口。
* dsh-bash-local 负责在本地执行命令。
* dsh-tool-bash 将命令执行能力注册为 AI Agent 可以调用的 Tool。

假设你现在需要实现一个 Bash 工具，允许 AI Agent 在服务器上执行命令。

最直观的代码可能是：

```typescript
ctx.tools.register(defineTool({
  name: 'bash',

  async execute(args) {
    // 直接在工具内部执行命令
    return runLocalCommand(args.command)
  }
}))
```

虽然这种方式实现起来简单，但工具定义与具体执行方式耦合在一起。

未来如果希望：

* 从本地执行切换到 Docker 容器执行。
* 在远程服务器上执行。
* 为执行逻辑增加沙箱隔离。
* 同时提供 CLI、Agent Tool、HTTP API 三种调用入口。

就需要修改原来工具内部的代码。

如果采用三角色设计后，调用方只需要知道：

```typescript
await ctx.shell.execute(request)
```

至于 `ctx.shell` 由本地实现、远程实现还是容器实现提供，可以通过配置来组合。

**这一设计本质上是依赖倒置原则（DIP）、接口与实现分离，以及插件化架构的结合。**

### 8.1 实现并组合三个角色

下面沿用官方教程的 `myCap` 示例，在 `scratch-plugin` 中用三个本地 TypeScript 文件实现字符串转大写。[官方三角色设计教程](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/practice/index.md)

```text
scratch-plugin/
├── cordis.yml
└── src/
    ├── my-cap-service.ts
    ├── my-cap-local.ts
    └── my-cap-tool.ts
```

#### 服务定义（Service Definition）

文件路径为 `scratch-plugin/src/my-cap-service.ts`。

```typescript
import { Service, type Context } from '@deepseek-ai/cordis'

// 1. 扩展 Context 类型
declare module '@deepseek-ai/cordis' {
  interface Context {
    myCap: MyCapService
  }
}

// 2. 请求和响应类型
export interface MyCapRequest {
  input: string
}

export interface MyCapResult {
  output: string
}

// 3. 定义抽象服务
export abstract class MyCapService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'myCap')
  }

  abstract execute(
    request: MyCapRequest
  ): Promise<MyCapResult>
}
```

这里使用抽象类 `abstract class` 来约定接口，业务逻辑由服务提供方实现。

#### 服务提供方（Service Provider）

文件路径为 `scratch-plugin/src/my-cap-local.ts`。

```typescript
import type { Context } from '@deepseek-ai/cordis'

import {
  MyCapService,
  type MyCapRequest,
  type MyCapResult,
} from './my-cap-service.ts'

// 1. 实现抽象服务
class MyCapLocal extends MyCapService {
  async execute(
    request: MyCapRequest
  ): Promise<MyCapResult> {
    return {
      output: request.input.toUpperCase(),
    }
  }
}

// 2. 定义插件
export const name = 'my-cap-local'

// 3. 插件入口
export function apply(ctx: Context) {
  ctx.plugin(MyCapLocal)
}
```

`MyCapLocal` 实现了 `MyCapService` 定义的接口。需要改用远程服务或加入缓存时，可以通过同一个接口接入新的 Provider。

#### 服务消费方（Consumer）

文件路径为 `scratch-plugin/src/my-cap-tool.ts`。

```typescript
import type { Context } from '@deepseek-ai/cordis'
import type {} from './my-cap-service.ts'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'tool-my-cap'

// 声明需要的服务
export const inject = ['tools', 'myCap']

export function apply(ctx: Context) {
  ctx.tools.register(
    defineTool({
      name: 'my_cap',

      description: 'Convert input text to uppercase.',

      parameters: {
        input: {
          type: 'string',
          required: true,
        },
      },

      output: {
        schema: { type: 'string' },

        render: (_args, value) => [
          {
            type: 'text',
            text: value,
          },
        ],
      },

      async execute(args) {
        const result = await ctx.myCap.execute({
          input: args.input,
        })

        return result.output
      },
    })
  )
}
```

这个插件并不关心 `myCap` 的具体实现。

它只做三件事：

1. 使用 `ctx.tools.register()` 注册 Agent Tool。
2. 将模型传入的参数转换为服务请求。
3. 调用 `ctx.myCap.execute()` 并把结果交给 DSH Tools 框架。

#### 在 `cordis.yml` 中组合并验证

用以下内容替换 `scratch-plugin/cordis.yml`，并把占位路径替换为 DSH 源码仓库的绝对路径。`my-cap-service.ts` 提供服务契约，补丁挂载 Provider 和 Consumer。

```yaml
- insert:
    - id: my-cap-provider
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-cap-local.ts'
    - id: my-cap-tool
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-cap-tool.ts'
```

停止前一个示例的 DSH 进程，再从源码仓库根目录启动：

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

在 Web UI 中向已配置的模型发送：

```text
请调用 my_cap 工具，将 input 设为 "hello"。
```

打开工具调用详情，核对输入是 `{"input":"hello"}`，返回值是 `HELLO`。

#### 替换 Provider

新建 `scratch-plugin/src/my-cap-logged.ts`，实现一个会记录调用日志的 Provider：

```typescript
import type { Context } from '@deepseek-ai/cordis'
import { MyCapService, type MyCapRequest } from './my-cap-service.ts'

class MyCapLogged extends MyCapService {
  async execute(request: MyCapRequest) {
    console.log('[my-cap] logged provider')
    return { output: request.input.toUpperCase() }
  }
}

export const name = 'my-cap-logged'

export function apply(ctx: Context) {
  ctx.plugin(MyCapLogged)
}
```

在 `cordis.yml` 中，把 `id: my-cap-provider` 条目的 `name` 改为 `my-cap-logged.ts` 的绝对路径。重启并重复调用 `my_cap`。工具仍应返回 `HELLO`，终端会额外出现 `[my-cap] logged provider`，表明消费方已经通过同一服务接口调用了新的 Provider。

<a id="llm-adapters" name="llm-adapters"></a>

## 9. LLM 适配器

假设你现在正在开发一个 AI Agent，希望能够调用三种不同的模型：

* DeepSeek：提供 DeepSeek API。
* OpenAI：提供 OpenAI API。
* Anthropic：提供 Claude API。

虽然它们都能完成大模型推理，但是 API 格式、模型名称、流式事件和工具调用协议可能不同。

例如，模型 A 的流式响应可能采用：

```json
{
  "choices": [
    {
      "delta": {
        "content": "Hello"
      }
    }
  ]
}
```

而模型 B 可能采用：

```json
{
  "type": "content_block_delta",
  "delta": {
    "type": "text_delta",
    "text": "Hello"
  }
}
```

如果 Agent Loop 直接与不同模型 API 通信，就需要为每种格式编写专门的解析逻辑。

DSH 通过 Adapter 解决这个问题。

![Agent Loop 通过统一的 LLM 服务调用不同模型提供商的适配器](assets/6.webp)

这样做有三个明显好处：

1. Agent Loop 不需要关心不同模型厂商的底层 API 格式。
2. 新增一个模型提供商，通常只需要新增 Adapter 插件。
3. 工具调用、模型回复和 Token 统计可以使用统一的数据结构。

从设计模式来看，这属于典型的 **Adapter Pattern（适配器模式）**，同时利用了 DSH 的 Service 注册与插件机制。

### 9.1 LLM 适配器注册骨架

```typescript
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'

import {
  LlmAdapter,
  type GenerateOptions,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm'

class MyAdapter extends LlmAdapter {
  constructor(private apiKey: string) {
    super()
  }

  async *stream(
    options: GenerateOptions
  ): AsyncIterable<StreamChunk> {
    // 1. 将 DSH 消息转换为模型 API 消息
    // 2. 调用模型提供商的流式 API
    // 3. 转换为 DSH StreamChunk
  }
}

export interface Config {
  apiKey: string
  providers: string[]
}

export const Config: Schema<Config> = Schema.object({
  apiKey: Schema.string().required(),
  providers: Schema.array(Schema.string()).required(),
})

export const name = 'my-llm-adapter'
export const inject = ['llm']

export function apply(ctx: Context, config: Config) {
  const adapter = new MyAdapter(config.apiKey)

  ctx.llm.registerAdapter(config.providers, adapter)
}
```

这个骨架展示了适配器的注册方式。接入模型时，需要在 `stream()` 中实现上游请求、流式解析和错误处理。需要为界面提供可选模型列表时，可以实现 `listModels()`。[DSH 流式模型接口](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/llm-streaming.md)

### 9.2 `StreamChunk`

`StreamChunk` 是 DSH 对模型流式输出的统一表示。

无论上游模型使用 SSE、SDK 流式接口还是其他协议，Adapter 都需要将其转换成 DSH 认识的分片类型。

核心类型如下：

| 类型 | 含义 |
| --- | --- |
| `block-start` | 一个内容块开始 |
| `text-delta` | 新增一段文本 |
| `reasoning-delta` | 新增一段推理内容 |
| `tool-call-delta` | 新增一段工具调用信息 |
| `block-end` | 内容块结束，提供完整内容 |
| `usage` | Token 用量统计 |
| `finish` | 本次模型生成结束 |

这些类型在 `packages/llm/llm/src/types.ts` 中定义。

#### 普通文本流式输出

假设模型回答：`Hello World`

Adapter 可以生成：

```typescript
async function* stream() {
  yield {
    type: 'block-start',
    index: 0,
    blockType: 'text',
  }

  yield {
    type: 'text-delta',
    index: 0,
    text: 'Hello',
  }

  yield {
    type: 'text-delta',
    index: 0,
    text: ' World',
  }

  yield {
    type: 'block-end',
    index: 0,
    block: {
      type: 'text',
      text: 'Hello World',
    },
  }

  yield {
    type: 'usage',
    usage: {
      inputTokens: 100,
      outputTokens: 50,
    },
  }

  yield {
    type: 'finish',
    reason: { kind: 'stop' },
  }
}
```

需要注意：`block-end` 并不是简单表示“文本结束”，还必须携带完整的内容块。

因此 Adapter 在处理 `text-delta` 时，通常需要维护一个字符串缓冲区，以便在最后形成完整的 `block-end`。

#### 工具调用的流式输出

假设模型决定调用如下的工具：

```json
{
  "name": "greet",
  "arguments": {
    "name": "Alice"
  }
}
```

Adapter 需要把工具调用转换为 DSH 的工具调用内容块。

```typescript
import { brandString } from '@deepseek-ai/dsh-brand'
import type { StreamChunk, ToolCallId } from '@deepseek-ai/dsh-llm'

async function* streamToolCall(): AsyncIterable<StreamChunk> {
  const callId = brandString<ToolCallId>('call-001')

  yield {
    type: 'block-start',
    index: 0,
    blockType: 'tool-call',
  }

  yield {
    type: 'tool-call-delta',
    index: 0,
    id: callId,
    name: 'greet',
    argumentsDelta: '{"name":"Alice"}',
  }

  yield {
    type: 'block-end',
    index: 0,
    block: {
      type: 'tool-call',
      id: callId,
      name: 'greet',
      arguments: '{"name":"Alice"}',
    },
  }

  yield {
    type: 'finish',
    reason: { kind: 'tool-calls' },
  }
}
```

### 9.3 `GenerateOptions`

前面重点讲的是模型响应，现在看调用模型的请求参数。

```typescript
async *stream(
  options: GenerateOptions
): AsyncIterable<StreamChunk>
```

这个 `options` 并不是某个模型供应商的原生请求对象，而是 DSH 定义的标准化模型请求。

其核心字段包括：

| 字段 | 作用 |
| --- | --- |
| `provider` | 选择使用哪个 Adapter |
| `model` | 指定模型 ID |
| `messages` | 对话历史 |
| `system` | 单次调用的系统提示词 |
| `tools` | Agent 可调用的工具定义 |
| `reasoningEffort` | 推理强度 |
| `temperature` | 采样温度 |
| `maxTokens` | 最大输出 Token 数 |
| `stop` | 停止序列 |
| `signal` | 取消信号（AbortSignal） |

实际类型还有其他字段，完整定义见 [GenerateOptions 源码](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/llm/llm/src/types.ts)

例如，DSH 可能向 Adapter 传入一个包含以下信息的请求：

```typescript
const options = {
  provider: 'my-provider',
  model: 'my-model-v1',
  messages: [
    // DSH 的 RequestMessage 对象
  ],
  temperature: 0.7,
  maxTokens: 2048
}
```

Adapter 需要将它转换成具体 Provider 的 API 请求格式。
