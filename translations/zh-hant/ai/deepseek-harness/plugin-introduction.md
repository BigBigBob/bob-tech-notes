---
translation_id: dsh-plugin-introduction
description: "從 TypeScript 範例入門 DeepSeek Harness 外掛開發，涵蓋工具註冊、設定熱重載、打包、服務、事件和 LLM 配接器。"
---

# DSH 外掛入門

本文面向熟悉 TypeScript、初次開發 DeepSeek Harness（DSH）外掛的讀者。依序完成第 1–3 章，你會從輸出一則啟動日誌開始，逐步做出可設定的 `greet` 工具。後續章節可依需要查閱打包、生命週期、服務、事件和模型配接器。

[DeepSeek Harness 官方外掛開發文件](https://deepseek-harness.github.io/deepseek-harness/develop/basic/)

**目錄**

1. [第一個 DSH 外掛](#first-plugin)
2. [開發一個 Tool](#build-a-tool)
3. [外掛設定](#plugin-config)
4. [打包與安裝外掛](#package-a-plugin)
5. [外掛的生命週期](#plugin-lifecycle)
6. [服務](#services)
7. [事件系統](#events)
8. [能力的三角色設計](#capability-design)
9. [LLM 配接器](#llm-adapters)

<a id="first-plugin" name="first-plugin"></a>

## 1. 第一個 DSH 外掛

外掛的定義是什麼？

Harness 載入的外掛可以使用函式、物件或類三種形式。本文先使用具名匯出 `apply(ctx)` 的 TypeScript 模組。外掛需要使用其他服務時，透過 `inject` 宣告相依。

外掛的載入及執行機制：

本例透過 `--patch` 把 `scratch-plugin/cordis.yml` 疊加到 Web Profile。Harness 按設定載入模組，執行函式外掛的入口或物件外掛的 `apply()`，也可以實例化類外掛。外掛透過傳入的 `ctx` 存取服務和註冊功能。

最重要的是理解三個關鍵詞：apply、ctx 和 inject。

* apply：外掛的初始化入口。
* ctx：框架提供的上下文，可以存取服務、註冊工具和事件。
* inject：宣告外掛執行需要哪些服務。

### 1.1 建立外掛

先準備 DeepSeek Harness 原始碼，並依儲存庫根目錄 `package.json` 的 `engines.node` 和 `packageManager` 選擇 Node.js 與 pnpm。在儲存庫根目錄執行 `pnpm install` 和 `pnpm run build`，再用 `pnpm dsh web` 確認 Web UI 能啟動。驗證後停止該處理程序，再繼續以下步驟。[官方原始碼啟動說明](https://github.com/deepseek-ai/deepseek-harness#run-from-source)

#### 第一步 建立項目目錄

在 DSH 原始碼根目錄使用 Bash：

```bash
mkdir -p scratch-plugin/src
```

如果使用 PowerShell，執行：

```powershell
New-Item -ItemType Directory -Path 'scratch-plugin/src' -Force
```

目錄結構如下：

```text
deepseek-harness/
├── scratch-plugin/
│   ├── src/
│   │   └── my-plugin.ts
│   └── cordis.yml
└── ...
```

其中：

* `my-plugin.ts`：負責外掛的具體實作。
* `cordis.yml`：用於向 Harness 載入設定中插入本地外掛。

#### 第二步 編寫 `my-plugin.ts`

在 `my-plugin.ts` 中編寫：

```typescript
import type { Context } from '@deepseek-ai/cordis';

export const name = 'hello-plugin';

export function apply(ctx: Context) {
  console.log('Hello from Harness plugin!');
}
```

上面的程式碼中有三個重要部分。

1. `name` 定義外掛名稱，便於框架識別及管理。
2. `apply(ctx)` 是外掛的初始化函式。Harness 載入外掛時會呼叫該函式。
3. `Context` 是 Cordis 框架提供的上下文物件。可以將它簡單理解為 Spring Boot 的 `ApplicationContext`，但兩者並非完全等價。例如，透過 `ctx` 可以存取框架提供的服務、註冊工具和事件監聽器。

#### 第三步 註冊外掛

在 `scratch-plugin/cordis.yml` 中添加：

```yaml
- insert:
    - id: hello
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-plugin.ts'
```

這裡需要注意：

* id 是設定中的外掛實例識別碼。
* YAML 中的 `name` 是模組路徑。把 `/absolute/path/to/deepseek-harness` 替換為你的儲存庫根目錄，例如 Windows 上的 `E:/code/deepseek-harness`。後續 YAML 裡的同一占位路徑也要替換。

#### 第四步 啟動 Harness

啟動命令如下：

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

如果成功，終端會輸出：

```text
Hello from Harness plugin!
```

至此，一個最小的 Harness 外掛就開發完成了。 這個外掛只是在初始化時輸出日誌，並沒有註冊實際的 AI 工具，也不會自動在聊天介面顯示一個新功能。

### 1.2 外掛的生命週期管理

在傳統的 Node.js 開發中，如果建立了定時器、網路連線或事件監聽器，通常需要手動釋放。

例如：

```typescript
const timer = setInterval(() => {
  console.log('heartbeat');
}, 5000);
```

當模組被卸載時，如果沒有執行 `clearInterval()`，定時器可能會繼續執行。

而DeepSeek Harness 提供了 `ctx.effect()` 來管理這些資源。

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

其執行過程大致可以分為以下幾塊：

1. 外掛載入：Harness 呼叫 `apply(ctx)`
2. 註冊effect：`ctx.effect()` 建立定時器或連線
3. 外掛正常執行：執行外掛功能
4. 外掛卸載：執行回傳的清理函式 `clearInterval()`

對於熟悉 Spring Boot 的讀者，傳給 `ctx.effect()` 的回呼所回傳的清理函式可以類比為 `@PreDestroy` 回呼。

### 1.3 相依性注入機制

DeepSeek Harness 使用 inject 宣告外掛需要的服務。

例如：

```typescript
import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-tools';

export const name = 'search-plugin';

export const inject = ['tools'];

export function apply(ctx: Context) {
  // 此時 ctx.tools 已就緒，完整的工具註冊範例見第 2 章。
  console.log('Tools service ready:', Boolean(ctx.tools));
}
```

這段程式碼主要體現兩個概念。

1. 在 `inject` 中列出 `tools`，表示外掛需要這個服務。
2. 透過 Context 的 `ctx.tools` 存取工具服務。

框架會確保宣告的必要相依就緒後，才執行外掛的初始化邏輯。

可以將這種模式與Spring Boot進行對比：

```java
@Component
public class SearchPlugin {

    private final ToolService toolService;

    public SearchPlugin(ToolService toolService) {
        this.toolService = toolService;
    }

    @PostConstruct
    public void init() {
        // 註冊工具
    }
}
```

兩者的共同點是：外掛不需要自行建立每個基礎服務，而是宣告所需相依，並且最終由框架提供。

### 1.4 外掛支持的三種開發形式

#### 函式形式

```typescript
import type { Context } from '@deepseek-ai/cordis';

export function apply(ctx: Context) {
  // 初始化邏輯
}
```

特色是簡單，適合工具註冊、事件處理等輕量功能。

#### 物件形式

```typescript
import type { Context } from '@deepseek-ai/cordis';

export default {
  name: 'example-plugin',
  inject: ['tools'],

  apply(ctx: Context) {
    // 初始化邏輯
  },
};
```

在物件形式中，外掛的中繼資料、相依服務和初始化邏輯都封裝在同一個物件中。

#### 類形式

```typescript
import { Service, type Context } from '@deepseek-ai/cordis';

export default class ExampleService extends Service {
  static inject = ['tools'];

  constructor(ctx: Context) {
    super(ctx, 'exampleService');
  }
}
```

適合需要將自身能力作為服務提供給其他外掛的情境。

<a id="build-a-tool" name="build-a-tool"></a>

## 2. 開發一個 Tool

這裡我們使用 greet 作為範例，實作一個簡單功能：輸入一個名字，回傳一句問候語。

具體流程如下：

1. 使用者輸入： Use the greet tool to greet Ada.
2. LLM 選擇呼叫 `greet`，傳入參數 `{"name": "Ada"}`。
3. 工具執行： Hello, Ada!
4. LLM 收到工具結果，隨後生成回覆。

需要明確的是：Tool 不是 LLM，而是由 LLM 可以呼叫的外部程式能力。

### 2.1 註冊並測試 `greet`

#### 第一步 建立工具外掛

工具外掛的目錄結構繼續保持為：

```text
deepseek-harness/
├── scratch-plugin/
│   ├── cordis.yml
│   └── src/
│       └── my-plugin.ts
```

將 `my-plugin.ts` 修改為以下程式碼（官方完整範例）：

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

這裡有兩個不同的 name：

* `export const name = 'greet-tool'` 宣告外掛名稱。
* `defineTool({ name: 'greet', … })` 中的 `greet` 是模型呼叫工具時使用的名稱。

一個外掛也可以註冊多個 Tool，因此外掛和 Tool 不是一對一關係。

#### 第二步 重複使用外掛設定

繼續使用第 1.1 節的 `scratch-plugin/cordis.yml`。`id: hello` 對應的模組仍然是 `scratch-plugin/src/my-plugin.ts`。

#### 第三步 啟動並測試

如果上一章的 DSH 處理程序仍在執行，先停止它。然後在原始碼儲存庫根目錄重新啟動：

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

開啟 Web UI 的預設位址 [http://127.0.0.1:3080](http://127.0.0.1:3080)，選擇工作區並設定可用模型，然後在對話方塊輸入：

```text
Use the greet tool to greet Ada.
```

![Web UI 對話顯示“已呼叫工具”](assets/1.webp)

展開工具呼叫詳細資料，確認工具名稱為 `greet`、參數為 `{"name":"Ada"}`，結果為 `Hello, Ada!`。

![greet 工具詳細資料顯示 Ada 參數和 Hello, Ada! 回傳值](assets/2.webp)

#### 完整執行流程

1. 使用者發送消息 ：Use the greet tool to greet Ada
2. DeepSeek Harness 組裝 LLM 請求 ：附帶工具的 name / description / parameters
3. LLM 決定呼叫 `greet`，生成工具名稱和參數 `{"name": "Ada"}`。
4. DeepSeek Harness 執行工具 ：參數驗證 → `execute()` → 輸出驗證 → `render()`
5. 工具結果回傳 LLM ：Hello, Ada!
6. LLM 生成最終回覆 ：Agent 向使用者回傳回覆內容

### 2.2 理解程式碼

#### `inject` 宣告相依

```typescript
export const inject = ['tools']
```

它告訴 Cordis：當前外掛相依 DeepSeek Harness 的 tools 服務。

Cordis 會等待該服務就緒後再初始化外掛。

這與 Spring Boot 中構造器注入 ToolService 的思想類似。

#### `defineTool()` 宣告工具

```typescript
defineTool({
  name: 'greet',
  description: 'Greet someone by name.',
})
```

其中：

* name：用於識別碼和呼叫工具。
* description：告訴模型這個工具能做什麼。

description 尤其重要，因為它會影響模型選擇工具的行為。

例如，如果一個工具叫 search\_product，那么描述應該明確說明它是用於商品搜索，而不是僅僅寫成 Search something。

#### `parameters` 定義參數

```typescript
parameters: {
  name: {
    type: 'string',
    required: true,
    description: 'The name to greet'
  }
}
```

上面的程式碼表示工具需要一個必填字串參數 name。

defineTool 會根據 parameters 推導 TypeScript 參數類型，並在執行時驗證實際傳入的參數。也就是說，它不僅有類型提示，還具有執行時參數約束。

#### `execute()` 執行工具邏輯

```typescript
async execute(args) {
  return `Hello, ${args.name}!`
}
```

這一部分才是真正的業務實作。

在實際項目中，可以執行資料庫查詢、呼叫 HTTP API、進行商品分析或者執行其他業務服務。

注意：`execute()` 是 DeepSeek Harness 調度執行的函式，不是 LLM 自己執行的程式碼。

#### `output.schema` 與 `output.render()`

```typescript
output: {
  schema: { type: 'string' },
  render: (_args, value) => [
    { type: 'text', text: value }
  ],
}
```

`output.schema` 負責宣告並驗證 `execute()` 回傳的規範資料。

`output.render()` 負責把規範資料轉換為提供給模型的內容。

### 2.3 排解外掛載入和工具呼叫

先確認 `hello` 條目是否進入 Web Profile 的合成設定。在 DSH 原始碼儲存庫根目錄執行：

```shell
pnpm dsh --profile web --patch ./scratch-plugin/cordis.yml --dump-config
```

| 現象 | 檢查方法 |
| --- | --- |
| 合成設定中找不到 `hello` | 檢查 `--patch` 是否指向當前的 `scratch-plugin/cordis.yml`，並確認外掛條目位於 `insert` 下。 |
| 能找到 `hello`，啟動時卻報錯 | 確認條目的 `name` 指向實際存在的 `my-plugin.ts`，再查看終端輸出的模組載入或相依錯誤。 |
| 模型回覆了問候，介面沒有工具呼叫卡片 | 確認工作區和模型可用，再明確要求呼叫 `greet`。呼叫成功後，展開工具記錄核對名稱與參數。 |
| `greet` 已執行，問候語與預期不符 | 確認載入的是本章的 `my-plugin.ts`。如果已經做到第 3 章，再檢查 `config.greeting` 和設定是否已重載。 |

若要單獨驗證工具執行，可依官方 Cordis 教學直接呼叫工具執行服務，無須向模型送出請求即可檢查回傳值。[官方工具執行範例](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-tutorial/07-into-the-harness.md)

<a id="plugin-config" name="plugin-config"></a>

## 3. 外掛設定

DeepSeek Harness 外掛透過 Config 定義設定結構，透過 Schemastery 實作執行時驗證，再透過 `apply(ctx, config)` 取得最終設定。

### 3.1 為什麼需要外掛設定？

先看一個簡單例子，假設我們建立了一個 greet Tool：

```typescript
async execute(args) {
  return `Hello, ${args.name}!`
}
```

現在有一個新需求：希望在不同的部署環境使用不同的問候語。

例如：

* 開發環境使用 Hello。
* 測試環境使用 Hi。
* 生產環境使用 Welcome。

最簡單的方法是直接修改程式碼，但這樣存在問題：每次修改問候語，都需要修改 TypeScript 源程式碼。

更合理的方式是讓問候語變成一個設定項：

```yaml
config:
  greeting: 'Welcome'
```

這樣的話，外掛在執行時就可以從外部讀取設定，同一份外掛程式碼可以在不同環境下使用不同設定。

```typescript
return `${config.greeting}, ${args.name}!`
```

### 3.2 定義設定類型和 Schema

```typescript

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'

export const name = 'my-plugin'

// 1. 宣告 TypeScript 設定類型
export interface Config {
  greeting: string
  maxRetries: number
  verbose?: boolean
}

// 2. 定義執行時設定 Schema
export const Config: Schema<Config> = Schema.object({
  greeting: Schema.string().default('Hello'),
  maxRetries: Schema.number().default(3),
  verbose: Schema.boolean().default(false),
})

// 3. 取得設定並初始化外掛
export function apply(ctx: Context, config: Config) {
  console.log(config.greeting)
}

```

為什麼同時定義 interface Config 和 const Config？

這是因為 TypeScript 的類型檢查與 JavaScript 執行時驗證是兩回事。

* interface Config 表示TypeScript 類型宣告，在編譯階段生效，主要用於編輯器提示、靜態類型檢查
* const Config 表示JavaScript 執行時物件，在執行階段生效，主要用於驗證實際傳入的設定資料

### 3.3 設定如何傳入外掛？

設定傳入外掛的過程如下：

1. `cordis.yml` ：在設定檔案中，宣告 greeting、maxRetries、verbose
2. Cordis 讀取設定 ：將 YAML 設定對應給外掛實例
3. Config Schema 驗證 ：驗證類型、必填欄位、填充預設值
4. `apply(ctx, config)`：接收經過 Schema 處理的設定
5. 外掛業務邏輯 ：使用 config.greeting 等參數

### 3.4 讓問候語可設定

#### 第一步 修改 `my-plugin.ts`

```typescript

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'greet-plugin'
export const inject = ['tools']

// 設定類型
export interface Config {
  greeting: string
  verbose: boolean
}

// 設定 Schema
export const Config: Schema<Config> = Schema.object({
  greeting: Schema.string().default('Hello'),
  verbose: Schema.boolean().default(false),
})

// 外掛初始化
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

在 `scratch-plugin/cordis.yml` 的 `id: hello` 條目下添加 `config`，修改後的檔案如下。

```yaml
- insert:
    - id: hello
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-plugin.ts'
      config:
        greeting: 'Welcome'
        verbose: true
```

#### 第三步 重新啟動 DSH 並測試

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

在 Web UI 輸入：

```text
Use the greet tool to greet Ada.
```

當 Agent 成功呼叫 greet Tool 後，工具結果應為：

```text
Welcome, Ada!
```

![greet 工具詳細資料顯示設定生效後的回傳值 Welcome, Ada!](assets/3.webp)

*展開工具呼叫詳細資料，在「結果」一欄查看 YAML 設定是否生效。*

### 3.5 HMR 與設定熱重載

接著第 3.4 節測試。保持預設 Web Profile 執行，先在工具詳細資料中確認當前結果是 `Welcome, Ada!`。

1. 在 `scratch-plugin/cordis.yml` 中僅刪除 `greeting: 'Welcome'`，保留 `verbose: true` 和 `id: hello` 條目，儲存檔案。
2. 等終端再次輸出 `[greet-plugin] config:` 後，用同一條提示呼叫 `greet`。工具應回傳 `Hello, Ada!`，其中 `Hello` 來自 Schema 的預設值。
3. 在原位置加回 `greeting: 'Welcome'` 並儲存。等設定日誌再次出現後，呼叫 `greet`，工具應再次回傳 `Welcome, Ada!`。

預設 Web Profile 會監聽 YAML 補丁的變化。本例中，設定更新會觸發外掛重新載入，舊實例的範圍資源隨之清理，新實例透過 `apply(ctx, config)` 重新註冊工具。若使用的 Profile 關閉了設定熱重載，儲存 YAML 後需重新啟動。替換 `my-plugin.ts` 原始碼時按前文步驟重新啟動。[官方啟動與熱重載說明](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/boot/app-boot/README.md)

<a id="package-a-plugin" name="package-a-plugin"></a>

## 4. 打包與安裝外掛

本章節主要介紹如何把自己開發的 Harness 外掛從本地 TypeScript 檔案，轉變為可以安裝、重複使用和分發的外掛套件。

### 4.1 Bundle 和 Profile

#### Bundle

Bundle 本質上是一個 npm 包，但它包含 DeepSeek Harness 專用的中繼資料：

```json
{
  "dsh": {
    "bundle": {
      "patch": "./cordis.patch.yml"
    }
  }
}
```

這個宣告告訴 DeepSeek Harness： 安裝這個 npm 包後，還應該讀取 `cordis.patch.yml`，將其中的外掛註冊設定加入執行環境。 因此 Bundle 不只是一個普通的 JavaScript 庫，還攜帶了如何將外掛接入DeepSeek Harness 的設定。

#### Profile

Profile 是 Deepseek Harness 用來描述一套執行環境的目錄。

例如：

```text
\Users\Administrator\.dsh\
└── profiles\
    ├── web\
    ├── headless\
    └── demo\
```

每個 Profile 可以擁有自己的：

* 已安裝 npm 相依
* Bundle 列表及載入順序
* `cordis.patch.yml` 使用者設定

例如，web Profile 用來啟動 Web UI，而 demo 可以是我們專門建立的實驗環境。

DeepSeek Harness 官方內建了 5 種 Profile 模板：

* web：用於啟動瀏覽器 Web UI，進行交互式 Agent 開發，執行命令：pnpm dsh web
* headless：用於執行一次性 Agent 任務，不啟動 Web UI，執行命令：pnpm dsh headless "任務"
* sdk：用於透過 JSON-RPC stdio 為 SDK 提供執行時，執行命令：pnpm dsh sdk
* sdk-minimal：用於精簡的 SDK 執行時，不載入完整基礎 Bundle，執行命令：pnpm dsh sdk-minimal
* acp：用於提供 ACP（Agent Client Protocol）介面，執行命令：pnpm dsh acp

總結來說就是，Bundle 是開發者分發的功能包，而Profile 是使用者執行這些功能包的環境。

### 4.2 如何將外掛打包為 Bundle？

#### 第一步 建立目錄結構

```text
deepseek-harness/
└── hello-plugin/
    ├── package.json
    ├── cordis.patch.yml
    └── index.js
```

* `package.json`檔案用於描述：npm 中繼資料、Bundle 宣告
* `cordis.patch.yml`檔案用於宣告：該 Bundle 應載入的外掛
* `index.js`檔案用於描述：外掛的實際 JavaScript 程式碼

#### 第二步 編寫 `package.json`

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

* `name` 是 npm 套件名稱，用於安裝和引用。
* `main` 指定包的入口檔案 `index.js`。
* `files` 指定打包時包含的檔案，這裡包括 `index.js` 和 `cordis.patch.yml`。
* `dsh.bundle.patch` 指向這個 Bundle 提供的補丁檔案。

#### 第三步 編寫 `index.js`

```javascript
export const name = 'hello-plugin'

export function apply() {
  console.log('[hello-plugin] plugin loaded!')
}
```

#### 第四步 編寫 `cordis.patch.yml`

```yaml
- insert:
    - id: hello
      name: dsh-hello-plugin
```

### 4.3 安裝 Bundle 到指定 Profile

從 DeepSeek Harness 原始碼執行 CLI 時，在包含 `hello-plugin/` 的儲存庫根目錄執行：

```shell
pnpm dsh plugin --profile web add ./hello-plugin
```

具體的流程如下：

1. 初始化 Profile。首次使用 `web` 時，從內建 Web 模板建立。
2. 安裝 npm 包。pnpm 鏈接本地的 `hello-plugin` 目錄。
3. 更新 Bundle 列表。DSH 識別 `dsh.bundle`，將新 Bundle 加到 `web` 的列表中。

使用預設 Web 模板時，安裝後的 `package.json` 類似下面這樣：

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

`dsh.profile.bundles` 中的順序就是 Bundle 的載入順序。

先檢查合成後的設定是否包含 `dsh-hello-plugin` 提供的設定層和 `hello` 外掛條目：

```shell
pnpm dsh --profile web --dump-config
```

停止前一章的 DSH 處理程序，然後直接執行 `pnpm dsh web`，在終端尋找 `[hello-plugin] plugin loaded!`。此時由已安裝的 Bundle 註冊 `hello`。

Bundle 可以提供穩定的基礎功能，而 `--patch` 可以用於開發或部署時的臨時覆蓋。

卸載命令如下：

```shell
pnpm dsh plugin --profile web remove dsh-hello-plugin
```

### 4.4 Harness 的多層設定載入機制

官方規定了按照以下的順序載入設定：

1. **Bundle 設定（最低優先級）**

   按照 `dsh.profile.bundles` 中的順序載入。後續補丁可以按 `id` 更新已有條目。覆蓋 `config` 時會替換整個設定值，需要保留的欄位應一並寫入。

2. **Profile 設定**

   `$DSH_HOME/profiles/web/cordis.patch.yml`

3. **Home 全局設定**

   `$DSH_HOME/cordis.patch.yml`

4. **命令行 `--patch`（最高優先級）**

   臨時覆蓋設定，多個 `--patch` 按命令行順序應用

### 4.5 如何發布 Harness Bundle？

#### 透過 npm 發布

正式發布時，可以先建置 TypeScript 原始碼，再執行：

```shell
pnpm publish
```

使用者隨後可以安裝：

```shell
dsh plugin --profile web add your-package
```

如果程式碼使用 TypeScript，應確保發布之前已經建置出 lib/ 等 JavaScript 產物，並且 main、files 等欄位指向真實檔案。

#### 透過 GitHub 安裝

```shell
dsh plugin --profile demo add github:you/hello-plugin
```

但這裡有一個重要問題。

如果 GitHub 儲存庫只有 TypeScript 原始碼，而外掛入口指向 `lib/index.js`，安裝過程中需要先生成這個檔案。

官方推薦在 `package.json` 中提供 prepare 指令碼。

範例：

```json
{
  "scripts": {
    "build": "tsdown",
    "prepare": "pnpm run build"
  }
}
```

如果 pnpm 提示 Git 相依的建置指令碼被阻止，在對應 Profile 的 `pnpm-workspace.yaml` 中用 `allowBuilds` 放行提示中列出的套件名稱，再重試安裝。[官方打包與安裝說明](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md#installing-from-github-the-build-script-catch)

#### 透過 tarball 安裝

開發者先執行下面的打包命令，隨後將生成的 .tgz 檔案交付給使用者。（注意：需要在待打包的外掛目錄下執行這個命令）

```shell
pnpm pack
```

按前面的套件名稱和版本，生成的檔案是 `dsh-hello-plugin-0.1.0.tgz`。進入該檔案所在目錄後安裝：

```shell
dsh plugin --profile demo add ./dsh-hello-plugin-0.1.0.tgz
```

以上安裝命令使用已安裝的 `dsh` CLI。從原始碼儲存庫執行時，使用 `pnpm dsh`，並按實際位置調整本地歸檔路徑。

這種方式特別適合內網分發或者無需公開到 npm 的外掛。

<a id="plugin-lifecycle" name="plugin-lifecycle"></a>

## 5. 外掛的生命週期

DeepSeek Harness 的每個外掛都擁有獨立的 Fiber 範圍。Cordis 根據服務相依決定外掛何時載入，並在外掛卸載時自動清理該範圍所擁有的資源。

### 5.1 Fiber

在 DeepSeek Harness 中，每次外掛被載入時，Cordis 都會為該外掛建立一個獨立的 Fiber 範圍。

可以把 Fiber 理解為： 一個負責跟蹤外掛狀態、註冊資源以及清理過程的執行時管理單元。

Fiber定義了六種狀態：

* PENDING ：等待相依，tools 服務尚未就緒
* LOADING ：執行初始化，正在執行 `apply(ctx)`
* FAILED ：初始化失敗，`apply()` 拋出異常
* ACTIVE ：正常執行，Tool 已註冊，可以被呼叫
* UNLOADING ：釋放資源，關閉連線、注銷 Tool
* DISPOSED ： 卸載完成，外掛範圍已結束

### 5.2 用 `inject` 宣告服務相依

```typescript
import type { Context } from '@deepseek-ai/cordis'

export const name = 'my-agent-plugin'
export const inject = ['tools', 'llm']

export function apply(ctx: Context) {
  // tools 和 llm 已經就緒
  console.log('Agent plugin activated')
}
```

這段程式碼告訴 Cordis： 當前外掛必須相依 tools 和 llm 兩項服務。只有它們都就緒時，才能執行 `apply()`。

當外掛相依的必需服務消失時，Cordis 會自動卸載相依它的外掛；服務恢復後，再重新載入。

### 5.3 外掛嵌套

通常我們會透過 `cordis.yml` 來註冊外掛。 但 Cordis 也允許在一個外掛內部動態建立另一個外掛：ctx.plugin(childPlugin)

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

這裡需要注意的是：子外掛擁有自己獨立的Fiber生命週期。

DeepSeek Harness 官方還提供了主動卸載能力：

```typescript
import type { Context } from '@deepseek-ai/cordis'

declare const ctx: Context
declare function myPlugin(ctx: Context): void

const fiber = ctx.plugin(myPlugin)

// 主動卸載外掛
await fiber.dispose()
```

<a id="services" name="services"></a>

## 6. 服務

Service 主要解決的是：一個外掛如何向其他外掛提供可重複使用的能力，而不需要外掛之間直接建立或管理對方的實例。

假設你正在開發一個包含多個外掛的 Agent 系統：

```text
Agent Runtime
│
├── 商品搜索外掛
├── 商品分析外掛
├── 利潤計算外掛
└── 日誌監控外掛
```

在上面的這幾個外掛可能都需要呼叫相同的資料庫、快取或者日誌服務。

如果每個外掛都獨立建立這些資源，會帶來資源重複建立、設定分散和生命週期難以管理的問題。

DeepSeek Harness 的解決方式是讓某個外掛提供 Service，其他外掛透過 Context 使用它。

這與 Spring Boot 的相依性注入思想非常類似。

```java
@Service
public class DatabaseService {
    public void save(String data) {
        // 資料持久化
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

### 6.1 開發自定義 Service

官方推薦使用 Cordis 提供的 Service 基類。

例如，我們開發一個日誌指標服務 MetricsService，讓其他外掛能夠統一記錄業務指標。

#### 定義 Service 類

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

super(ctx, 'metrics') 這行程式碼會將當前服務實例註冊為名為 metrics 的服務，供其他外掛透過 ctx.metrics 使用。

Service 子類自身也是一種類形式的 Cordis 外掛，因此它可以由外掛載入器直接載入，也可以透過 `ctx.plugin()` 動態掛載。

#### 在消費方呼叫自定義 Service

```typescript
import type { Context } from '@deepseek-ai/cordis'

export const name = 'business-plugin'
export const inject = ['metrics']

export function apply(ctx: Context) {
  ctx.metrics.record('tool_call', 1)
}
```

### 6.2 必須相依和可選相依

官方將服務相依分為兩種使用方式。

#### 用 `inject` 宣告必需相依

例如，商品搜索外掛中沒有資料庫就無法工作：

```typescript
export const inject = ['database']
```

如果 database 沒有提供，外掛維持 `PENDING`，不會執行 `apply()`。

#### 用 `ctx.get()` 取得可選服務

例如，日誌統計服務缺失不應該阻止商品搜索功能：

```typescript
export function apply(ctx: Context) {
  const metrics = ctx.get('metrics')

  metrics?.record('plugin_loaded', 1)
}
```

上面程式碼中的 `ctx.get('metrics')`，表示用於取得服務，如果服務不存在，可以得到 undefined。

metrics?.record(...) 是 TypeScript 的可選鏈語法，只有服務存在時才執行方法。

### 6.3 註冊並呼叫 Greeter 服務

#### 第一步 建立目錄結構

```text
scratch-plugin/
├── cordis.yml
└── src/
    ├── greeter.ts
    └── consumer.ts
```

#### 第二步 實作服務提供方 `greeter.ts`

```typescript

import { Service, type Context } from '@deepseek-ai/cordis'

// 擴展 Context 類型
declare module '@deepseek-ai/cordis' {
  interface Context {
    greeter: GreeterService
  }
}

// 定義服務
export class GreeterService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'greeter')
  }

  greet(name: string): string {
    return `Hello, ${name}!`
  }
}

// 定義外掛入口
export const name = 'greeter-provider'

export function apply(ctx: Context) {
  console.log('[provider] loading')
  ctx.plugin(GreeterService)
}

```

#### 第三步 實作服務消費方 `consumer.ts`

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

#### 第四步 設定 `cordis.yml`

用以下內容替換 `scratch-plugin/cordis.yml`。

```yaml
- insert:
    - id: greeter-provider
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/greeter.ts'

    - id: greeter-consumer
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/consumer.ts'
```

#### 第五步 驗證相依機制

在原始碼儲存庫根目錄執行 `pnpm dsh web --patch ./scratch-plugin/cordis.yml`，終端應出現 `[provider] loading` 和 `[consumer] Hello, Ada!`。

然後暫時移除 `greeter-provider` 條目，只保留消費方：

```yaml
- insert:
    - id: greeter-consumer
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/consumer.ts'
```

重新啟動後，消費方會因為缺少 greeter 服務而維持 `PENDING`，正常情況下不會執行其 `apply()`。

這是 Cordis 相依性注入機制最直觀的驗證方法。

<a id="events" name="events"></a>

## 7. 事件系統

外掛不僅可以透過 Service 直接呼叫其他外掛提供的能力，還可以透過 Event 實作松耦合通信。

假設我們正在開發一個 AI Agent 平臺，需要支持下面三個外掛：

* tool-executor：負責執行 Agent 的工具呼叫。
* tool-logger：負責記錄工具執行日誌。
* tool-monitor：負責統計工具執行情況。

如果不使用事件系統，tool-executor（工具執行外掛）需要直接呼叫tool-logger（記錄日誌外掛）和tool-monitor（統計指標外掛）。它們之間形成了直接的相依。

這種設計存在一定的耦合：

* 增加審計外掛，可能需要修改工具執行邏輯。
* 移除日誌外掛，需要確保相關呼叫不受影響。
* 外掛之間存在顯式相依關係。

使用事件系統後，結構就發生了變化，就可以彌補上面的這些缺陷。

![工具執行完成後，tools/result 事件分派給日誌、監控和審計外掛](assets/4.webp)

這樣，新增一個 tool-audit 審計外掛時，只需要監聽對應事件，不必修改工具執行外掛。

這就是 DSH 文件所強調的 松耦合擴展機制。

### 7.1 事件系統的五種分派模式

| 模式 | 執行方式 | 回傳值與控制 | 典型用途 |
| --- | --- | --- | --- |
| `emit` | 同步廣播 | 忽略回傳值 | 日誌、通知 |
| `parallel` | 非同步並行 | 等待所有監聽器，匯總失敗 | 並行執行獨立任務 |
| `bail` | 同步依序執行 | 遇到有效回傳值立即停止 | 權限判斷、規則比對 |
| `serial` | 非同步順序 | 等待並支持提前停止 | 非同步驗證、決策 |
| `waterfall` | 中間件呼叫鏈 | 使用 `next()` 控制下游 | 請求攔截、資料包裝 |

emit 和 parallel 適合通知多個外掛；bail 和 serial 適合讓多個外掛參與同一個決策；waterfall 則適合在執行過程前後插入可組合的邏輯。

下面的 `demo/*` 是自定義事件。第一個範例透過 TypeScript 的模組擴展宣告這些事件。其余範例中的 `ctx` 同樣來自外掛入口，其中 `saveLog()`、`updateMetrics()` 和兩個檢查函式代表業務邏輯。

#### `emit` 同步廣播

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
  // 監聽器 A
  ctx.on('demo/ready', (data) => {
    console.log('外掛 A 收到：', data)
  })

  // 監聽器 B
  ctx.on('demo/ready', (data) => {
    console.log('外掛 B 收到：', data)
  })

  // 觸發事件
  ctx.emit('demo/ready', { id: 'agent-001' })
}
```

當執行 `ctx.emit()` 時，事件分派器會呼叫相應監聽器。

emit() 不會等待非同步監聽器完成。因此，如果業務要求監聽器完成特定動作後，才能執行下一步，就不能簡單地相依 emit()。

#### `parallel` 並行執行

如果希望觸發所有監聽器，並且等所有非同步工作完成，可以使用 parallel()。

```typescript
ctx.on('demo/process', async () => {
  await saveLog()
})

ctx.on('demo/process', async () => {
  await updateMetrics()
})

await ctx.parallel('demo/process')
console.log('監聽器全部完成')
```

`parallel()` 並行執行監聽器，等待所有監聽器結束。如果其中有失敗，回傳的 Promise 會以 `AggregateError` 拒絕。範例中的“監聽器全部完成”會在所有監聽器成功時輸出。[Cordis 事件實作](https://github.com/deepseek-ai/deepseek-harness/blob/master/vendor/cordis/src/events.ts)

#### `bail` 同步短路

bail() 的特色是：監聽器按照順序執行，一旦某個監聽器回傳有效結果，就不再繼續執行後續監聽器。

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

這裡有一個容易忽略的細節：

bail() 的短路條件不是回傳 true，官方定義為回傳值不是 null、false 或 undefined 就短路。

#### `serial` 非同步短路

serial() 和 bail() 的核心區別是非同步等待。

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

我們可以這樣理解：

* bail：同步職責鏈。
* serial：非同步職責鏈。

但它們的監聽器仍然可以透過回傳值影響後續分發，並非無條件執行完所有監聽器。

#### `waterfall` 中間件呼叫鏈

它不是單純地從前往後執行監聽器，而是允許每個監聽器透過 `next()` 包裝下游執行過程。

這非常類似於 Java Spring 的 Filter、Interceptor，以及 Python Web 框架的 Middleware。

```typescript
ctx.on('demo/execute', async (input, next) => {
  console.log('A：執行前')

  const result = await next()

  console.log('A：執行後')
  return `[A] ${result}`
})

ctx.on('demo/execute', async (input, next) => {
  console.log('B：執行前')

  const result = await next()

  console.log('B：執行後')
  return `[B] ${result}`
})

const result = await ctx.waterfall(
  'demo/execute',
  'hello',
  async () => '原始結果'
)

console.log(result)
```

上面的程式碼的執行結果為：

```text
A：執行前
B：執行前
B：執行後
A：執行後
[A] [B] 原始結果
```

**這裡需要額外說明一點：如果監聽器沒有呼叫** `next()`**，就可以阻止後續執行。**

```typescript
ctx.on('demo/execute', async (input, next) => {
  if (input === 'dangerous') {
    return '已攔截'
  }

  return next()
})
```

當輸入 `dangerous` 時，後續監聽器以及最終執行函式都不會執行。

這正是 DSH 實作權限審批、工具執行攔截、請求參數調整等外掛擴展能力的基礎。

### 7.2 內建事件

DeepSeek Harness的內建事件：

| 事件 | 用途 | 模式 |
| --- | --- | --- |
| `agent/status` | Agent 狀態變化 | `emit` |
| `agent/pre-step` | 進入 Step 前進行決策 | `waterfall` |
| `agent/request` | 調整 LLM 呼叫設定 | `waterfall` |
| `agent/request-error` | 請求失敗處理 | `waterfall` |
| `tools/result` | 觀察工具執行結果 | `emit` |
| `session/event` | 監聽會話日誌追加 | `emit` |
| `session/flush` | 等待會話持久化檢查點 | `parallel` |

這些都是 DSH 外掛可以訂閱的 Cordis 事件。各自的參數和分派模式在官方子系統參考文件中有明確宣告。

### 7.3 事件監聽器的自動清理

```typescript
export function apply(ctx: Context) {
  ctx.on('tools/result', handler)
}
```

在上面的程式碼中，透過 `ctx.on()` 註冊的監聽器由當前外掛的生命週期管理。

也就是說，當外掛被卸載時，Cordis 會自動注銷它關聯的監聽器，從而避免外掛已經卸載，但事件回呼仍然執行的情況。

官方 API 還提供兩個補充能力：

```typescript
// 只監聽一次
ctx.once('demo/ready', handler)

// 顯式取消監聽
const dispose = ctx.on('demo/ready', handler)
dispose()
```

### 7.4 用 Tool-Logger 記錄工具呼叫

外掛的整體工作流程如下：

1. **Agent 呼叫工具**：例如 greet、bash、web\_search
2. **DSH ToolsService**：執行工具並處理結果
3. 觸發 `tools/result` 事件：Cordis Event / emit
4. **tool-logger 外掛**：`ctx.on('tools/result', callback)`
5. **終端輸出工具執行日誌**

#### 第一步 建立外掛目錄

`deepseek-harness/scratch-plugin`

![Tool-Logger 範例目錄包含 tool-logger.ts、greet-tool.ts 和 cordis.yml](assets/5.webp)

#### 第二步 實作外掛程式碼

`greet-tool.ts` 註冊用於測試的 `greet` 工具。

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

`tool-logger.ts` 訂閱工具執行結果，記錄工具名稱和執行狀態。對於範例中的 `greet`，呼叫成功時額外記錄 `name` 和一段文字結果，便於核對輸入與輸出。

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

#### 第三步 設定 `cordis.yml`

用以下內容替換 `scratch-plugin/cordis.yml`。此前的 `my-plugin.ts` 也註冊了 `greet`，本節只載入新的工具外掛和日誌外掛。

```yaml


- insert:
    - id: tool-logger
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/tool-logger.ts'

    - id: greet-tool
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/greet-tool.ts'


```

#### 第四步 啟動 Web UI

```bash
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

#### 第五步 在 DSH 中發起呼叫

```text
請呼叫 greet 工具，傳入 name="Alice"，然後告訴我工具回傳了什麼。
```

呼叫成功後，終端應出現以下日誌。其他工具的日誌只含名稱和執行狀態。

```text
[tool-logger] Tool: greet
[tool-logger] Success: true
[tool-logger] Arguments: {"name":"Alice"}
[tool-logger] Result: "Hello, Alice!"
```

<a id="capability-design" name="capability-design"></a>

## 8. 能力的三角色設計

本節主要講的是：**如何將一項業務能力拆分成可重複使用、可替換、可擴展的外掛**。

對於需要替換實作的通用能力，DSH 官方文件建議區分三個角色。各角色需要獨立演進或替換時，可以拆成不同的包。

| 角色 | 中文名稱 | 核心職責 |
| --- | --- | --- |
| Service Definition | 服務定義 | 定義能力介面和請求、響應類型 |
| Service Provider | 服務提供方 | 實作能力的具體業務邏輯 |
| Consumer | 服務消費方 | 呼叫服務，並向 Agent 或其他模組暴露能力 |

例如實作一個 Bash 命令執行工具：

* dsh-shell 定義如何執行命令的介面。
* dsh-bash-local 負責在本地執行命令。
* dsh-tool-bash 將命令執行能力註冊為 AI Agent 可以呼叫的 Tool。

假設你現在需要實作一個 Bash 工具，允許 AI Agent 在伺服器上執行命令。

最直觀的程式碼可能是：

```typescript
ctx.tools.register(defineTool({
  name: 'bash',

  async execute(args) {
    // 直接在工具內部執行命令
    return runLocalCommand(args.command)
  }
}))
```

雖然這種方式實作起來簡單，但工具定義與具體執行方式耦合在一起。

未來如果希望：

* 從本地執行切換到 Docker 容器執行。
* 在遠程伺服器上執行。
* 為執行邏輯增加沙箱隔離。
* 同時提供 CLI、Agent Tool、HTTP API 三種呼叫入口。

就需要修改原來工具內部的程式碼。

如果采用三角色設計後，呼叫方只需要知道：

```typescript
await ctx.shell.execute(request)
```

至於 `ctx.shell` 由本地實作、遠程實作還是容器實作提供，可以透過設定來組合。

**這一設計本質上是相依反轉原則（DIP）、介面與實作分離，以及外掛化架構的結合。**

### 8.1 實作並組合三個角色

下面沿用官方教學的 `myCap` 範例，在 `scratch-plugin` 中用三個本地 TypeScript 檔案實作字串轉大寫。[官方三角色設計教學](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/practice/index.md)

```text
scratch-plugin/
├── cordis.yml
└── src/
    ├── my-cap-service.ts
    ├── my-cap-local.ts
    └── my-cap-tool.ts
```

#### 服務定義（Service Definition）

檔案路徑為 `scratch-plugin/src/my-cap-service.ts`。

```typescript
import { Service, type Context } from '@deepseek-ai/cordis'

// 1. 擴展 Context 類型
declare module '@deepseek-ai/cordis' {
  interface Context {
    myCap: MyCapService
  }
}

// 2. 請求和響應類型
export interface MyCapRequest {
  input: string
}

export interface MyCapResult {
  output: string
}

// 3. 定義抽象服務
export abstract class MyCapService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'myCap')
  }

  abstract execute(
    request: MyCapRequest
  ): Promise<MyCapResult>
}
```

這裡使用抽象類 `abstract class` 來約定介面，業務邏輯由服務提供方實作。

#### 服務提供方（Service Provider）

檔案路徑為 `scratch-plugin/src/my-cap-local.ts`。

```typescript
import type { Context } from '@deepseek-ai/cordis'

import {
  MyCapService,
  type MyCapRequest,
  type MyCapResult,
} from './my-cap-service.ts'

// 1. 實作抽象服務
class MyCapLocal extends MyCapService {
  async execute(
    request: MyCapRequest
  ): Promise<MyCapResult> {
    return {
      output: request.input.toUpperCase(),
    }
  }
}

// 2. 定義外掛
export const name = 'my-cap-local'

// 3. 外掛入口
export function apply(ctx: Context) {
  ctx.plugin(MyCapLocal)
}
```

`MyCapLocal` 實作了 `MyCapService` 定義的介面。需要改用遠程服務或加入快取時，可以透過同一個介面接入新的 Provider。

#### 服務消費方（Consumer）

檔案路徑為 `scratch-plugin/src/my-cap-tool.ts`。

```typescript
import type { Context } from '@deepseek-ai/cordis'
import type {} from './my-cap-service.ts'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'tool-my-cap'

// 宣告需要的服務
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

這個外掛並不關心 `myCap` 的具體實作。

它只做三件事：

1. 使用 `ctx.tools.register()` 註冊 Agent Tool。
2. 將模型傳入的參數轉換為服務請求。
3. 呼叫 `ctx.myCap.execute()` 並把結果交給 DSH Tools 框架。

#### 在 `cordis.yml` 中組合並驗證

用以下內容替換 `scratch-plugin/cordis.yml`，並把占位路徑替換為 DSH 原始碼儲存庫的絕對路徑。`my-cap-service.ts` 提供服務契約，補丁掛載 Provider 和 Consumer。

```yaml
- insert:
    - id: my-cap-provider
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-cap-local.ts'
    - id: my-cap-tool
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-cap-tool.ts'
```

停止前一個範例的 DSH 處理程序，再從原始碼儲存庫根目錄啟動：

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

在 Web UI 中向已設定的模型發送：

```text
請呼叫 my_cap 工具，將 input 設為 "hello"。
```

開啟工具呼叫詳細資料，核對輸入是 `{"input":"hello"}`，回傳值是 `HELLO`。

#### 替換 Provider

新建 `scratch-plugin/src/my-cap-logged.ts`，實作一個會記錄呼叫日誌的 Provider：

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

在 `cordis.yml` 中，把 `id: my-cap-provider` 條目的 `name` 改為 `my-cap-logged.ts` 的絕對路徑。重新啟動並重複呼叫 `my_cap`。工具仍應回傳 `HELLO`，終端會額外出現 `[my-cap] logged provider`，表明消費方已經透過同一服務介面呼叫了新的 Provider。

<a id="llm-adapters" name="llm-adapters"></a>

## 9. LLM 配接器

假設你現在正在開發一個 AI Agent，希望能夠呼叫三種不同的模型：

* DeepSeek：提供 DeepSeek API。
* OpenAI：提供 OpenAI API。
* Anthropic：提供 Claude API。

雖然它們都能完成大型模型推理，但是 API 格式、模型名稱、串流事件和工具呼叫協定可能不同。

例如，模型 A 的串流響應可能采用：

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

如果 Agent Loop 直接與不同模型 API 通信，就需要為每種格式編寫專門的解析邏輯。

DSH 透過 Adapter 解決這個問題。

![Agent Loop 透過統一的 LLM 服務呼叫不同模型提供商的配接器](assets/6.webp)

這樣做有三個明顯好處：

1. Agent Loop 不需要關心不同模型廠商的底層 API 格式。
2. 新增一個模型提供商，通常只需要新增 Adapter 外掛。
3. 工具呼叫、模型回覆和 Token 統計可以使用統一的資料結構。

從設計模式來看，這屬於典型的 **Adapter Pattern（配接器模式）**，同時利用了 DSH 的 Service 註冊與外掛機制。

### 9.1 LLM 配接器註冊骨架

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
    // 1. 將 DSH 消息轉換為模型 API 消息
    // 2. 呼叫模型提供商的串流 API
    // 3. 轉換為 DSH StreamChunk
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

這個骨架展示了配接器的註冊方式。接入模型時，需要在 `stream()` 中實作上游請求、串流解析和錯誤處理。需要為介面提供可選模型列表時，可以實作 `listModels()`。[DSH 串流模型介面](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/llm-streaming.md)

### 9.2 `StreamChunk`

`StreamChunk` 是 DSH 對模型串流輸出的統一表示。

無論上游模型使用 SSE、SDK 串流介面還是其他協定，Adapter 都需要將其轉換成 DSH 認識的分片類型。

核心類型如下：

| 類型 | 含義 |
| --- | --- |
| `block-start` | 一個內容區塊開始 |
| `text-delta` | 新增一段文字 |
| `reasoning-delta` | 新增一段推理內容 |
| `tool-call-delta` | 新增一段工具呼叫資訊 |
| `block-end` | 內容區塊結束，提供完整內容 |
| `usage` | Token 用量統計 |
| `finish` | 本次模型生成結束 |

這些類型在 `packages/llm/llm/src/types.ts` 中定義。

#### 普通文字串流輸出

假設模型回答：`Hello World`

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

需要注意：`block-end` 並不是簡單表示“文字結束”，還必須攜帶完整的內容區塊。

因此 Adapter 在處理 `text-delta` 時，通常需要維護一個字串緩沖區，以便在最後形成完整的 `block-end`。

#### 工具呼叫的串流輸出

假設模型決定呼叫如下的工具：

```json
{
  "name": "greet",
  "arguments": {
    "name": "Alice"
  }
}
```

Adapter 需要把工具呼叫轉換為 DSH 的工具呼叫內容區塊。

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

前面重點講的是模型響應，現在看呼叫模型的請求參數。

```typescript
async *stream(
  options: GenerateOptions
): AsyncIterable<StreamChunk>
```

這個 `options` 並不是某個模型供應商的原生請求物件，而是 DSH 定義的標準化模型請求。

其核心欄位包括：

| 欄位 | 作用 |
| --- | --- |
| `provider` | 選擇使用哪個 Adapter |
| `model` | 指定模型 ID |
| `messages` | 對話歷史 |
| `system` | 單次呼叫的系統提示詞 |
| `tools` | Agent 可呼叫的工具定義 |
| `reasoningEffort` | 推理強度 |
| `temperature` | 采樣溫度 |
| `maxTokens` | 最大輸出 Token 數 |
| `stop` | 停止序列 |
| `signal` | 取消信號（AbortSignal） |

實際類型還有其他欄位，完整定義見 [GenerateOptions 原始碼](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/llm/llm/src/types.ts)

例如，DSH 可能向 Adapter 傳入一個包含以下資訊的請求：

```typescript
const options = {
  provider: 'my-provider',
  model: 'my-model-v1',
  messages: [
    // DSH 的 RequestMessage 物件
  ],
  temperature: 0.7,
  maxTokens: 2048
}
```

Adapter 需要將它轉換成具體 Provider 的 API 請求格式。
