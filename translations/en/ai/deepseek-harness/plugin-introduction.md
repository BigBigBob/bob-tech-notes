---
translation_id: dsh-plugin-introduction
description: "Build a DeepSeek Harness plugin in TypeScript and learn tool registration, configuration reloads, packaging, services, events, and LLM adapters."
---

# Getting Started with DeepSeek Harness Plugins

This tutorial is for TypeScript developers writing their first DeepSeek Harness (DSH) plugin. Follow chapters 1–3 to go from a startup message to a configurable `greet` tool. Later chapters cover packaging, lifecycle, services, events, and model adapters.

See the [official DeepSeek Harness plugin documentation](https://deepseek-harness.github.io/deepseek-harness/develop/basic/).

**Contents**

1. [Your first DSH plugin](#first-plugin)
2. [Build a tool](#build-a-tool)
3. [Plugin configuration](#plugin-config)
4. [Package and install a plugin](#package-a-plugin)
5. [Plugin lifecycle](#plugin-lifecycle)
6. [Services](#services)
7. [Events](#events)
8. [Three-role capability design](#capability-design)
9. [LLM adapters](#llm-adapters)

<a id="first-plugin" name="first-plugin"></a>

## 1. Your first DSH plugin

What is a plugin?

Harness can load plugins as functions, objects, or classes. We'll start with a TypeScript module that exports a named `apply(ctx)` function. Use `inject` to declare any services the plugin needs.

How Harness loads and runs a plugin

This example uses `--patch` to overlay `scratch-plugin/cordis.yml` on the Web Profile. Harness loads the configured module, calls the function entry point or the object's `apply()` method, or instantiates the class. Plugins use the supplied `ctx` to access services and register capabilities.

Three names come up throughout the tutorial:

* `apply` is the plugin's initialization entry point.
* `ctx` is the framework context for accessing services and registering tools and events.
* `inject` declares the services the plugin needs.

### 1.1 Create a plugin

Check out the DeepSeek Harness source and use the Node.js and pnpm versions specified by `engines.node` and `packageManager` in the root `package.json`. From the repository root, run `pnpm install` and `pnpm run build`, then run `pnpm dsh web` to confirm the Web UI starts. Stop that process before continuing. [Official guide to running from source](https://github.com/deepseek-ai/deepseek-harness#run-from-source)

#### Step 1. Create the project directory

From the DSH repository root, run the following in Bash:

```bash
mkdir -p scratch-plugin/src
```

In PowerShell, run:

```powershell
New-Item -ItemType Directory -Path 'scratch-plugin/src' -Force
```

The directory layout looks like this:

```text
deepseek-harness/
├── scratch-plugin/
│   ├── src/
│   │   └── my-plugin.ts
│   └── cordis.yml
└── ...
```

The two files serve different purposes:

* `my-plugin.ts` contains the implementation.
* `cordis.yml` inserts the local plugin into the Harness configuration.

#### Step 2. Write `my-plugin.ts`

Add the following to `my-plugin.ts`:

```typescript
import type { Context } from '@deepseek-ai/cordis';

export const name = 'hello-plugin';

export function apply(ctx: Context) {
  console.log('Hello from Harness plugin!');
}
```

There are three important parts:

1. `name` identifies the plugin so the framework can manage it.
2. `apply(ctx)` initializes the plugin. Harness calls it when loading the plugin.
3. `Context` is the context Cordis provides. Spring Boot's `ApplicationContext` is a rough analogy. Cordis uses `ctx` to give a plugin access to framework services and let it register tools and event listeners.

#### Step 3. Register the plugin

Add the following to `scratch-plugin/cordis.yml`:

```yaml
- insert:
    - id: hello
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-plugin.ts'
```

Two fields matter here:

* `id` identifies the plugin instance in the configuration.
* In YAML, `name` is the module path. Replace `/absolute/path/to/deepseek-harness` with your repository root, such as `E:/code/deepseek-harness` on Windows. Make the same substitution in later YAML examples.

#### Step 4. Start Harness

Run:

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

On success, the terminal prints:

```text
Hello from Harness plugin!
```

You've built a minimal Harness plugin. It logs a message during initialization. Tool registration and chat behavior come in the next chapter.

### 1.2 Manage the plugin lifecycle

In ordinary Node.js code, you typically need to release timers, network connections, and event listeners manually.

For example:

```typescript
const timer = setInterval(() => {
  console.log('heartbeat');
}, 5000);
```

A timer may keep running after the module unloads unless you call `clearInterval()`.

DeepSeek Harness provides `ctx.effect()` to manage these resources.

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

The lifecycle proceeds as follows:

1. Plugin load. Harness calls `apply(ctx)`.
2. Effect registration. `ctx.effect()` creates the timer or connection.
3. Normal operation. The plugin runs its functionality.
4. Plugin unload. Cordis runs the returned cleanup, which calls `clearInterval()`.

If you're familiar with Spring Boot, the cleanup returned by the `ctx.effect()` callback plays a role similar to an `@PreDestroy` callback.

### 1.3 Dependency injection

DeepSeek Harness uses `inject` to declare the services a plugin needs.

For example:

```typescript
import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-tools';

export const name = 'search-plugin';

export const inject = ['tools'];

export function apply(ctx: Context) {
  // ctx.tools is ready here. Chapter 2 shows the complete registration example.
  console.log('Tools service ready:', Boolean(ctx.tools));
}
```

The example illustrates two parts of service injection:

1. Declaring a dependency. Including `tools` in `inject` requires the tool service.
2. Accessing the service. Use `ctx.tools` to obtain it from the context.

The framework waits for all declared required dependencies before running the initialization logic.

Spring Boot offers a comparable pattern:

```java
@Component
public class SearchPlugin {

    private final ToolService toolService;

    public SearchPlugin(ToolService toolService) {
        this.toolService = toolService;
    }

    @PostConstruct
    public void init() {
        // Register a tool
    }
}
```

In both patterns, the plugin declares the services it needs and the framework supplies them.

### 1.4 Three plugin forms

#### Function form

```typescript
import type { Context } from '@deepseek-ai/cordis';

export function apply(ctx: Context) {
  // Initialization logic
}
```

The function form works well for small tasks such as tool registration or event handling.

#### Object form

```typescript
import type { Context } from '@deepseek-ai/cordis';

export default {
  name: 'example-plugin',
  inject: ['tools'],

  apply(ctx: Context) {
    // Initialization logic
  },
};
```

The object form keeps metadata, dependencies, and initialization logic together.

#### Class form

```typescript
import { Service, type Context } from '@deepseek-ai/cordis';

export default class ExampleService extends Service {
  static inject = ['tools'];

  constructor(ctx: Context) {
    super(ctx, 'exampleService');
  }
}
```

The class form is useful when a plugin provides a service to other plugins.

<a id="build-a-tool" name="build-a-tool"></a>

## 2. Build a tool

The `greet` tool takes a name and returns a greeting.

Here's what happens:

1. The user enters `Use the greet tool to greet Ada.`
2. The LLM selects `greet` and sends the arguments `{"name": "Ada"}`.
3. The tool runs and returns `Hello, Ada!`.
4. The LLM receives the tool result and generates a reply.

A tool exposes an external program capability that the LLM can call.

### 2.1 Register and test `greet`

#### Step 1. Create the tool plugin

Keep the same directory structure:

```text
deepseek-harness/
├── scratch-plugin/
│   ├── cordis.yml
│   └── src/
│       └── my-plugin.ts
```

Replace `my-plugin.ts` with this complete example from the official guide:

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

There are two different names:

* `export const name = 'greet-tool'` names the plugin.
* In `defineTool({ name: 'greet', … })`, `greet` is the name the model uses to call the tool.

A plugin can register more than one tool.

#### Step 2. Reuse the plugin configuration

Keep the `scratch-plugin/cordis.yml` from section 1.1. The module for `id: hello` is still `scratch-plugin/src/my-plugin.ts`.

#### Step 3. Start and test

Stop any DSH process left running from the previous chapter, then restart it from the repository root:

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

Open the Web UI at its default address, [http://127.0.0.1:3080](http://127.0.0.1:3080). Select a workspace, configure an available model, and enter this prompt:

```text
Use the greet tool to greet Ada.
```

![Web UI conversation showing the tool-call indicator](assets/1.webp)

Expand the tool-call details. Check that the tool is `greet`, the arguments are `{"name":"Ada"}`, and the result is `Hello, Ada!`.

![greet tool details showing the name Ada and the result Hello, Ada!](assets/2.webp)

#### The full execution flow

1. The user sends `Use the greet tool to greet Ada.`
2. DeepSeek Harness assembles the LLM request with the tool's `name`, `description`, and `parameters`.
3. The LLM chooses `greet` and produces the tool name and arguments `{"name": "Ada"}`.
4. DeepSeek Harness validates the arguments, runs `execute()`, validates the output, and calls `render()`.
5. The result `Hello, Ada!` goes back to the LLM.
6. The LLM generates the final message, which the agent returns to the user.

### 2.2 Understand the code

#### `inject` declares dependencies

```typescript
export const inject = ['tools']
```

This tells Cordis that the plugin depends on the DeepSeek Harness `tools` service.

Cordis waits for the service to become ready before initializing the plugin.

This follows the same idea as constructor injection of a `ToolService` in Spring Boot.

#### `defineTool()` declares a tool

```typescript
defineTool({
  name: 'greet',
  description: 'Greet someone by name.',
})
```

Two fields describe the tool to the model:

* `name` identifies the tool and is used to call it.
* `description` tells the model what the tool does.

The description matters because it helps the model decide whether to select the tool.

For example, a tool called `search_product` should say it searches a product catalog. A phrase like “Search something” gives little guidance.

#### `parameters` defines the arguments

```typescript
parameters: {
  name: {
    type: 'string',
    required: true,
    description: 'The name to greet'
  }
}
```

This example requires a string argument named `name`.

`defineTool` infers the TypeScript argument type from `parameters` and validates the supplied arguments at runtime. You get both editor hints and runtime constraints.

#### `execute()` runs the tool logic

```typescript
async execute(args) {
  return `Hello, ${args.name}!`
}
```

This is where the application logic lives.

Real tools might query a database, call an HTTP API, analyze products, or run another service.

DeepSeek Harness schedules and runs `execute()`. The LLM decides when to request the call.

#### `output.schema` and `output.render()`

```typescript
output: {
  schema: { type: 'string' },
  render: (_args, value) => [
    { type: 'text', text: value }
  ],
}
```

`output.schema` declares and validates the canonical value returned by `execute()`.

`output.render()` turns that value into content for the model.

### 2.3 Troubleshoot plugin loading and tool calls

First check whether the `hello` entry is present in the Web Profile's composed configuration. From the DSH repository root, run:

```shell
pnpm dsh --profile web --patch ./scratch-plugin/cordis.yml --dump-config
```

| Symptom | What to check |
| --- | --- |
| `hello` is missing from the composed configuration | Check that `--patch` points to this `scratch-plugin/cordis.yml` and that the entry is under `insert`. |
| `hello` is present, but startup fails | Check that its `name` points to an actual `my-plugin.ts` file, then read the module-loading or dependency error in the terminal. |
| The model replies with a greeting, but the UI shows no tool call | Check the workspace and model, then explicitly ask the model to call `greet`. Once it calls the tool, expand the record to check the name and arguments. |
| `greet` runs but returns an unexpected greeting | Check that the example's `my-plugin.ts` is loaded. If you've reached chapter 3, check `config.greeting` and whether the configuration reloaded. |

To test tool execution by itself, follow the official Cordis tutorial. It calls the execution service directly and checks the result without making a model request. [Official tool execution example](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-tutorial/07-into-the-harness.md)

<a id="plugin-config" name="plugin-config"></a>

## 3. Plugin configuration

A DeepSeek Harness plugin describes its configuration with `Config`, uses Schemastery to validate it at runtime, and receives the resolved configuration in `apply(ctx, config)`.

### 3.1 Why configure a plugin?

Start with the `greet` tool from the previous chapter:

```typescript
async execute(args) {
  return `Hello, ${args.name}!`
}
```

Suppose different deployments need different greetings:

For example:

* Development uses Hello.
* Testing uses Hi.
* Production uses Welcome.

Editing the hard-coded greeting would require a TypeScript change every time.

Move the greeting into a configuration field:

```yaml
config:
  greeting: 'Welcome'
```

The plugin reads the greeting at runtime, so the same code can serve several environments with different configurations.

```typescript
return `${config.greeting}, ${args.name}!`
```

### 3.2 Define the configuration type and schema

```typescript

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'

export const name = 'my-plugin'

// 1. Declare the TypeScript configuration type
export interface Config {
  greeting: string
  maxRetries: number
  verbose?: boolean
}

// 2. Define the runtime configuration schema
export const Config: Schema<Config> = Schema.object({
  greeting: Schema.string().default('Hello'),
  maxRetries: Schema.number().default(3),
  verbose: Schema.boolean().default(false),
})

// 3. Read the configuration and initialize the plugin
export function apply(ctx: Context, config: Config) {
  console.log(config.greeting)
}

```

Why define both `interface Config` and `const Config`?

TypeScript type checking and JavaScript runtime validation happen at different stages.

* `interface Config` declares the TypeScript type for editor hints and static type checking.
* `const Config` is the JavaScript value that validates the actual configuration at runtime.

### 3.3 How configuration reaches the plugin

Configuration follows this path:

1. `cordis.yml` supplies fields such as `greeting`, `maxRetries`, and `verbose`.
2. Cordis reads the YAML and associates the configuration with the plugin instance.
3. The schema validates types and required fields and fills in defaults.
4. `apply(ctx, config)` receives the resolved configuration.
5. The plugin uses fields such as `config.greeting`.

### 3.4 Make the greeting configurable

#### Step 1. Edit `my-plugin.ts`

```typescript

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'greet-plugin'
export const inject = ['tools']

// Configuration type
export interface Config {
  greeting: string
  verbose: boolean
}

// Configuration schema
export const Config: Schema<Config> = Schema.object({
  greeting: Schema.string().default('Hello'),
  verbose: Schema.boolean().default(false),
})

// Initialize the plugin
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

#### Step 2. Edit `cordis.yml`

Add `config` under the `id: hello` entry in `scratch-plugin/cordis.yml`:

```yaml
- insert:
    - id: hello
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-plugin.ts'
      config:
        greeting: 'Welcome'
        verbose: true
```

#### Step 3. Restart DSH and test

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

In the Web UI, enter:

```text
Use the greet tool to greet Ada.
```

When the agent calls `greet`, the tool should return:

```text
Welcome, Ada!
```

![greet tool details showing the configured result Welcome, Ada!](assets/3.webp)

*Expand the tool-call details and check the result to see whether the YAML configuration took effect.*

### 3.5 Hot module replacement and configuration reload

Continue from section 3.4. Keep the default Web Profile running and confirm that the tool currently returns `Welcome, Ada!`.

1. In `scratch-plugin/cordis.yml`, remove only `greeting: 'Welcome'`. Keep `verbose: true` and the `id: hello` entry, then save.
2. When the terminal prints `[greet-plugin] config:` again, repeat the `greet` prompt. The tool should return `Hello, Ada!` using the schema's default greeting.
3. Put `greeting: 'Welcome'` back and save. Wait for the configuration message to appear again. Then call `greet` and confirm that it returns `Welcome, Ada!` again.

The default Web Profile watches the YAML patch. In this example, the update reloads the plugin, cleans up resources owned by the previous instance, and registers the tool again through `apply(ctx, config)`. Restart DSH after editing YAML if the profile has configuration reload disabled. Follow the earlier restart instructions when replacing `my-plugin.ts`. [Official startup and hot-reload documentation](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/boot/app-boot/README.md)

<a id="package-a-plugin" name="package-a-plugin"></a>

## 4. Package and install a plugin

This chapter packages a local TypeScript plugin so you can install, reuse, and distribute it.

### 4.1 Bundles and Profiles

#### Bundle

A Bundle is an npm package with metadata specific to DeepSeek Harness:

```json
{
  "dsh": {
    "bundle": {
      "patch": "./cordis.patch.yml"
    }
  }
}
```

After installation, DeepSeek Harness uses this declaration to read `cordis.patch.yml` and add its plugin entries to the runtime configuration. A Bundle carries both JavaScript code and the configuration that connects it to Harness.

#### Profile

A Profile is a directory that defines a DeepSeek Harness runtime environment.

For example:

```text
\Users\Administrator\.dsh\
└── profiles\
    ├── web\
    ├── headless\
    └── demo\
```

Each Profile can have its own:

* Installed npm dependencies
* List of Bundles and their load order
* User configuration in `cordis.patch.yml`

The `web` Profile starts the Web UI. A custom `demo` Profile can keep experiments separate.

DeepSeek Harness ships five Profile templates:

* `web` starts the browser UI for interactive agent development. Run `pnpm dsh web`.
* `headless` runs a one-off agent task without a Web UI. Run `pnpm dsh headless "task"`.
* `sdk` provides the SDK runtime over JSON-RPC on standard input and output. Run `pnpm dsh sdk`.
* `sdk-minimal` provides a smaller SDK runtime without the full base Bundle. Run `pnpm dsh sdk-minimal`.
* `acp` provides an Agent Client Protocol (ACP) interface. Run `pnpm dsh acp`.

A Bundle is what developers distribute. A Profile is the environment where users run their selected Bundles.

### 4.2 Package a plugin as a Bundle

#### Step 1. Create the directory structure

```text
deepseek-harness/
└── hello-plugin/
    ├── package.json
    ├── cordis.patch.yml
    └── index.js
```

* `package.json` contains npm metadata and declares the Bundle.
* `cordis.patch.yml` declares the plugins to load from this Bundle.
* `index.js` contains the plugin implementation.

#### Step 2. Write `package.json`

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

* `name` is the npm package name used for installation and references.
* `main` points to the entry file, `index.js`.
* `files` selects the files to package, in this case `index.js` and `cordis.patch.yml`.
* `dsh.bundle.patch` points to the patch supplied by the Bundle.

#### Step 3. Write `index.js`

```javascript
export const name = 'hello-plugin'

export function apply() {
  console.log('[hello-plugin] plugin loaded!')
}
```

#### Step 4. Write `cordis.patch.yml`

```yaml
- insert:
    - id: hello
      name: dsh-hello-plugin
```

### 4.3 Install a Bundle into a Profile

When running the CLI from source, run this from the repository root that contains `hello-plugin/`:

```shell
pnpm dsh plugin --profile web add ./hello-plugin
```

The command does three things:

1. It initializes the Profile. On first use, `web` is created from the built-in Web template.
2. It installs the package. pnpm links the local `hello-plugin` directory.
3. It updates the Bundle list. DSH recognizes `dsh.bundle` and adds the new Bundle to the `web` list.

With the default Web template, the installed `package.json` looks like this:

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

The order in `dsh.profile.bundles` is the Bundle load order.

Check that the composed configuration contains the `dsh-hello-plugin` layer and the `hello` plugin entry:

```shell
pnpm dsh --profile web --dump-config
```

Stop the DSH process from the previous chapter. Run `pnpm dsh web` and look for `[hello-plugin] plugin loaded!` in the terminal. The installed Bundle now registers `hello`.

Bundles provide a shared base of features. Use `--patch` for temporary development or deployment overrides.

To uninstall:

```shell
pnpm dsh plugin --profile web remove dsh-hello-plugin
```

### 4.4 How Harness layers configuration

Harness loads configuration in this order:

1. **Bundle configuration (lowest priority)**

   Bundles load in `dsh.profile.bundles` order. Later patches can update entries by `id`. A patch that overrides `config` replaces the whole value, so include every field you want to keep.

2. **Profile configuration**

   `$DSH_HOME/profiles/web/cordis.patch.yml`

3. **Global home configuration**

   `$DSH_HOME/cordis.patch.yml`

4. **Command-line `--patch` (highest priority)**

   Use patches for temporary overrides. Multiple `--patch` options are applied in command-line order.

### 4.5 Publish a Harness Bundle

#### Publish to npm

Build the TypeScript source, if applicable, before publishing:

```shell
pnpm publish
```

Users can then install the package:

```shell
dsh plugin --profile web add your-package
```

If your plugin uses TypeScript, build the JavaScript output, such as `lib/`, before publishing. Check that fields like `main` and `files` point to files that exist.

#### Install from GitHub

```shell
dsh plugin --profile demo add github:you/hello-plugin
```

A source-only repository needs an extra build step.

If the GitHub repository contains only TypeScript source and the plugin entry is `lib/index.js`, installation needs to generate that file.

The official guide recommends adding a `prepare` script to `package.json`.

For example:

```json
{
  "scripts": {
    "build": "tsdown",
    "prepare": "pnpm run build"
  }
}
```

If pnpm blocks a Git dependency's build script, add the package named in the message to `allowBuilds` in that Profile's `pnpm-workspace.yaml`, then retry the installation. [Official packaging and installation guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md#installing-from-github-the-build-script-catch)

#### Install from a tarball

From the plugin directory, create a `.tgz` archive to give to users:

```shell
pnpm pack
```

With the package name and version used above, the file is `dsh-hello-plugin-0.1.0.tgz`. Install from the directory containing that archive:

```shell
dsh plugin --profile demo add ./dsh-hello-plugin-0.1.0.tgz
```

These installation commands use an installed `dsh` CLI. When running from the source repository, use `pnpm dsh` and adjust the path to the local archive.

A tarball works well for internal distribution and plugins you want to distribute outside npm.

<a id="plugin-lifecycle" name="plugin-lifecycle"></a>

## 5. Plugin lifecycle

Each DeepSeek Harness plugin has its own Fiber scope. Cordis uses service dependencies to decide when to load it and disposes of resources owned by its scope when the plugin unloads.

### 5.1 Fiber

When DeepSeek Harness loads a plugin, Cordis creates a Fiber scope for that plugin.

A Fiber tracks a plugin's runtime state, resource registrations, and cleanup.

A Fiber can be in any of six states:

* `PENDING` means it is waiting for a dependency, such as the `tools` service.
* `LOADING` means initialization is running in `apply(ctx)`.
* `FAILED` means initialization failed, for example because `apply()` threw.
* `ACTIVE` means the plugin is running. Any tool it registered can be called.
* `UNLOADING` means resources are being released, including connections and tool registrations.
* `DISPOSED` means the plugin's scope has ended.

### 5.2 Declare required services with `inject`

```typescript
import type { Context } from '@deepseek-ai/cordis'

export const name = 'my-agent-plugin'
export const inject = ['tools', 'llm']

export function apply(ctx: Context) {
  // The tools and llm services are ready.
  console.log('Agent plugin activated')
}
```

This plugin requires both `tools` and `llm`. Cordis waits for both services before calling `apply()`.

If a required service disappears, Cordis unloads the plugins that depend on it. It loads them again when the service returns.

### 5.3 Nest plugins

You can register a plugin in `cordis.yml`. Cordis also lets a plugin create another plugin dynamically with `ctx.plugin(childPlugin)`.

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

The child plugin has its own Fiber lifecycle.

DeepSeek Harness also lets you unload a plugin explicitly:

```typescript
import type { Context } from '@deepseek-ai/cordis'

declare const ctx: Context
declare function myPlugin(ctx: Context): void

const fiber = ctx.plugin(myPlugin)

// Unload the plugin
await fiber.dispose()
```

<a id="services" name="services"></a>

## 6. Services

A service lets a plugin provide reusable functionality to other plugins. The consumers can call it through the context and leave instance creation and management to the provider.

Suppose you're building an agent system with several plugins:

```text
Agent Runtime
│
├── Product search plugin
├── Product analysis plugin
├── Profit calculation plugin
└── Log monitoring plugin
```

Several plugins might need the same database, cache, or logging service.

Creating those resources independently duplicates work, scatters configuration, and complicates lifecycle management.

DeepSeek Harness lets one plugin provide a service that the others access through their Context.

The idea is similar to dependency injection in Spring Boot.

```java
@Service
public class DatabaseService {
    public void save(String data) {
        // Persist the data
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

### 6.1 Create a custom service

The official guide recommends using the Cordis `Service` base class.

This example builds a `MetricsService` that other plugins can use to record application metrics.

#### Define the Service class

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

`super(ctx, 'metrics')` registers the current instance as the `metrics` service. Other plugins can access it through `ctx.metrics`.

A `Service` subclass is itself a class-based Cordis plugin. The loader can load it directly, or another plugin can mount it with `ctx.plugin()`.

#### Call the service from a consumer

```typescript
import type { Context } from '@deepseek-ai/cordis'

export const name = 'business-plugin'
export const inject = ['metrics']

export function apply(ctx: Context) {
  ctx.metrics.record('tool_call', 1)
}
```

### 6.2 Required and optional dependencies

The official guide shows two ways to use service dependencies.

#### Declare a required dependency with `inject`

A product search plugin that needs a database can declare it as follows:

```typescript
export const inject = ['database']
```

Without a `database` provider, the plugin stays `PENDING` and Cordis does not call `apply()`.

#### Look up an optional service with `ctx.get()`

Metrics can be optional for a product search plugin:

```typescript
export function apply(ctx: Context) {
  const metrics = ctx.get('metrics')

  metrics?.record('plugin_loaded', 1)
}
```

`ctx.get('metrics')` looks up the service and returns `undefined` when it is unavailable.

The TypeScript optional chain `metrics?.record(...)` calls the method only when the service is present.

### 6.3 Register and call the Greeter service

#### Step 1. Create the directory structure

```text
scratch-plugin/
├── cordis.yml
└── src/
    ├── greeter.ts
    └── consumer.ts
```

#### Step 2. Implement the provider in `greeter.ts`

```typescript

import { Service, type Context } from '@deepseek-ai/cordis'

// Extend the Context type
declare module '@deepseek-ai/cordis' {
  interface Context {
    greeter: GreeterService
  }
}

// Define the service
export class GreeterService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'greeter')
  }

  greet(name: string): string {
    return `Hello, ${name}!`
  }
}

// Define the plugin entry point
export const name = 'greeter-provider'

export function apply(ctx: Context) {
  console.log('[provider] loading')
  ctx.plugin(GreeterService)
}

```

#### Step 3. Implement the consumer in `consumer.ts`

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

#### Step 4. Configure `cordis.yml`

Replace `scratch-plugin/cordis.yml` with the following:

```yaml
- insert:
    - id: greeter-provider
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/greeter.ts'

    - id: greeter-consumer
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/consumer.ts'
```

#### Step 5. Verify the dependency

Run `pnpm dsh web --patch ./scratch-plugin/cordis.yml` from the source repository root. The terminal should show `[provider] loading` and `[consumer] Hello, Ada!`.

Temporarily remove the `greeter-provider` entry, leaving the consumer:

```yaml
- insert:
    - id: greeter-consumer
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/consumer.ts'
```

After restarting, the consumer stays `PENDING` because the `greeter` service is missing. Its `apply()` function does not run.

This lets you see how Cordis handles a missing required dependency.

<a id="events" name="events"></a>

## 7. Events

Plugins can use services to call shared capabilities directly, or use events to communicate without depending on specific listeners.

Suppose an AI agent platform needs these plugins:

* `tool-executor` runs the agent's tool calls.
* `tool-logger` records tool execution logs.
* `tool-monitor` collects tool execution metrics.

Without events, `tool-executor` would have to call `tool-logger` and `tool-monitor` directly, creating explicit dependencies.

That design makes some changes harder:

* Adding an audit plugin may require changes to tool execution.
* Removing the logger requires checking that related calls still work.
* Each consumer adds an explicit dependency to the executor.

Events let the executor publish a result that independent listeners can use.

![After a tool completes, Cordis dispatches tools/result to the logging, monitoring, and audit plugins](assets/4.webp)

A new `tool-audit` plugin can subscribe to the event without any change to the executor.

This is the loose coupling described in the DSH documentation.

### 7.1 The five event dispatch modes

| Mode | Execution | Return values and control | Typical uses |
| --- | --- | --- | --- |
| `emit` | Synchronous broadcast | Ignores return values | Logs and notifications |
| `parallel` | Concurrent asynchronous execution | Waits for all listeners and collects failures | Independent tasks |
| `bail` | Synchronous sequential execution | Stops at the first accepted return value | Permission checks and rule matching |
| `serial` | Asynchronous sequential execution | Waits in order and can stop early | Asynchronous validation and decisions |
| `waterfall` | Middleware chain | Uses `next()` to control downstream execution | Request interception and response wrapping |

Use `emit` or `parallel` to notify multiple plugins. Use `bail` or `serial` when several listeners can contribute to a decision. Use `waterfall` to wrap an operation with logic that runs before and after it.

The `demo/*` names below are custom events. The first example declares them through TypeScript module augmentation. The other examples use the same plugin context. Supply your own implementations of `saveLog()`, `updateMetrics()`, and the two check functions.

#### `emit` for synchronous broadcasts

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
  // Listener A
  ctx.on('demo/ready', (data) => {
    console.log('Plugin A received:', data)
  })

  // Listener B
  ctx.on('demo/ready', (data) => {
    console.log('Plugin B received:', data)
  })

  // Emit the event
  ctx.emit('demo/ready', { id: 'agent-001' })
}
```

`ctx.emit()` invokes the listeners for the event.

`emit()` does not wait for asynchronous listeners. Use a mode that awaits them if later work depends on their completion.

#### `parallel` for concurrent listeners

Use `parallel()` when all listeners should run and the caller needs to wait for their asynchronous work.

```typescript
ctx.on('demo/process', async () => {
  await saveLog()
})

ctx.on('demo/process', async () => {
  await updateMetrics()
})

await ctx.parallel('demo/process')
console.log('All listeners finished')
```

`parallel()` runs the listeners concurrently and waits for them all to settle. If any fail, its promise rejects with an `AggregateError`. This example prints “All listeners finished” when all listeners succeed. [Cordis event implementation](https://github.com/deepseek-ai/deepseek-harness/blob/master/vendor/cordis/src/events.ts)

#### `bail` for synchronous short-circuiting

`bail()` runs listeners in order and stops when one returns an accepted value.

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

The exact return value matters:

Every value other than `null`, `false`, or `undefined` stops dispatch. A listener can return a value such as a string or `0` to short-circuit it.

#### `serial` for asynchronous short-circuiting

`serial()` follows the short-circuit pattern of `bail()` and awaits each listener.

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

The two modes are chains of responsibility:

* `bail` uses synchronous listeners.
* `serial` awaits asynchronous listeners.

In both modes, a return value can stop later listeners from running.

#### `waterfall` for middleware chains

`waterfall` lets each listener wrap downstream execution through `next()`.

This resembles filters and interceptors in Spring or middleware in Python web frameworks.

```typescript
ctx.on('demo/execute', async (input, next) => {
  console.log('A: before execution')

  const result = await next()

  console.log('A: after execution')
  return `[A] ${result}`
})

ctx.on('demo/execute', async (input, next) => {
  console.log('B: before execution')

  const result = await next()

  console.log('B: after execution')
  return `[B] ${result}`
})

const result = await ctx.waterfall(
  'demo/execute',
  'hello',
  async () => 'Original result'
)

console.log(result)
```

The example prints:

```text
A: before execution
B: before execution
B: after execution
A: after execution
[A] [B] Original result
```

**A listener can stop downstream execution by returning without calling `next()`.**

```typescript
ctx.on('demo/execute', async (input, next) => {
  if (input === 'dangerous') {
    return 'Blocked'
  }

  return next()
})
```

For the input `dangerous`, subsequent listeners and the final function are skipped.

DSH uses this mechanism for permission approvals, tool execution interception, and request parameter adjustments.

### 7.2 Built-in events

DeepSeek Harness exposes these events:

| Event | Purpose | Mode |
| --- | --- | --- |
| `agent/status` | Observe agent status changes | `emit` |
| `agent/pre-step` | Make a decision before entering a step | `waterfall` |
| `agent/request` | Adjust LLM request options | `waterfall` |
| `agent/request-error` | Handle a failed model request | `waterfall` |
| `tools/result` | Observe a tool result | `emit` |
| `session/event` | Observe entries appended to the session log | `emit` |
| `session/flush` | Await the session persistence checkpoint | `parallel` |

DSH plugins can subscribe to these Cordis events. The official subsystem reference documents their parameters and dispatch modes.

### 7.3 Automatic cleanup of event listeners

```typescript
export function apply(ctx: Context) {
  ctx.on('tools/result', handler)
}
```

`ctx.on()` ties the listener to the plugin's lifecycle.

Cordis removes the listener when the plugin unloads, so later events no longer invoke its callback.

The API also supports one-time listeners and explicit removal:

```typescript
// Listen once
ctx.once('demo/ready', handler)

// Remove the listener explicitly
const dispose = ctx.on('demo/ready', handler)
dispose()
```

### 7.4 Log tool calls with Tool-Logger

The example follows this sequence:

1. **The agent calls a tool** such as `greet`, `bash`, or `web_search`.
2. **DSH ToolsService** runs the tool and handles the result.
3. **Cordis emits** the `tools/result` event.
4. **The tool-logger plugin** receives it through `ctx.on('tools/result', callback)`.
5. **The terminal displays** the execution log.

#### Step 1. Create the plugin directory

`deepseek-harness/scratch-plugin`

![Tool-Logger example directory containing tool-logger.ts, greet-tool.ts, and cordis.yml](assets/5.webp)

#### Step 2. Implement the plugins

`greet-tool.ts` registers the `greet` tool for this test.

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

`tool-logger.ts` subscribes to tool results and records the tool name and execution status. A successful `greet` call also logs the `name` argument and a short text result so you can verify the input and output.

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

#### Step 3. Configure `cordis.yml`

Replace `scratch-plugin/cordis.yml` with the following. The earlier `my-plugin.ts` also registered `greet`, so this patch loads only the example tool and the logger.

```yaml


- insert:
    - id: tool-logger
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/tool-logger.ts'

    - id: greet-tool
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/greet-tool.ts'


```

#### Step 4. Start the Web UI

```bash
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

#### Step 5. Call the tool in DSH

```text
Call the greet tool with name="Alice", then tell me what the tool returned.
```

After the call succeeds, the terminal should show these lines. Other tools log only their names and execution status.

```text
[tool-logger] Tool: greet
[tool-logger] Success: true
[tool-logger] Arguments: {"name":"Alice"}
[tool-logger] Result: "Hello, Alice!"
```

<a id="capability-design" name="capability-design"></a>

## 8. Three-role capability design

This chapter shows how to split a capability into reusable, replaceable, and extensible plugins.

The DSH documentation recommends distinguishing three roles for a capability whose implementation may change. Put them in separate packages when they need to evolve or be replaced independently.

| Role | Responsibility | What it provides |
| --- | --- | --- |
| Service Definition | Define the contract | The capability interface and request and response types |
| Service Provider | Implement the capability | The concrete application logic |
| Consumer | Use the service | Access to the capability for an agent or another module |

DSH's Bash tool illustrates the pattern:

* `dsh-shell` defines the command execution interface.
* `dsh-bash-local` runs commands locally.
* `dsh-tool-bash` registers command execution as a tool an AI agent can call.

Suppose you need a Bash tool that lets an AI agent run commands on a server.

A straightforward implementation might look like this:

```typescript
ctx.tools.register(defineTool({
  name: 'bash',

  async execute(args) {
    // Run the command directly from the tool.
    return runLocalCommand(args.command)
  }
}))
```

This is simple to write, but it ties the tool definition to one execution strategy.

Later you might need to:

* Switch from local execution to a Docker container.
* Execute commands on a remote server.
* Add sandbox isolation to command execution.
* Expose the same capability through a CLI, an agent tool, and an HTTP API.

With the implementation embedded in the tool, each change requires editing the tool itself.

In a three-role design, the caller uses the service contract:

```typescript
await ctx.shell.execute(request)
```

Configuration selects the local, remote, or container implementation behind `ctx.shell`.

**The pattern combines dependency inversion, separation of interface and implementation, and a plugin architecture.**

### 8.1 Implement and compose the three roles

This version of the official `myCap` example uses three local TypeScript files in `scratch-plugin` to convert text to uppercase. [Official three-role design tutorial](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/practice/index.md)

```text
scratch-plugin/
├── cordis.yml
└── src/
    ├── my-cap-service.ts
    ├── my-cap-local.ts
    └── my-cap-tool.ts
```

#### Service Definition

File path: `scratch-plugin/src/my-cap-service.ts`.

```typescript
import { Service, type Context } from '@deepseek-ai/cordis'

// 1. Extend the Context type
declare module '@deepseek-ai/cordis' {
  interface Context {
    myCap: MyCapService
  }
}

// 2. Define request and response types
export interface MyCapRequest {
  input: string
}

export interface MyCapResult {
  output: string
}

// 3. Define the abstract service
export abstract class MyCapService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'myCap')
  }

  abstract execute(
    request: MyCapRequest
  ): Promise<MyCapResult>
}
```

The abstract class defines the contract. The provider supplies the application logic.

#### Service Provider

File path: `scratch-plugin/src/my-cap-local.ts`.

```typescript
import type { Context } from '@deepseek-ai/cordis'

import {
  MyCapService,
  type MyCapRequest,
  type MyCapResult,
} from './my-cap-service.ts'

// 1. Implement the abstract service
class MyCapLocal extends MyCapService {
  async execute(
    request: MyCapRequest
  ): Promise<MyCapResult> {
    return {
      output: request.input.toUpperCase(),
    }
  }
}

// 2. Define the plugin
export const name = 'my-cap-local'

// 3. Define the plugin entry point
export function apply(ctx: Context) {
  ctx.plugin(MyCapLocal)
}
```

`MyCapLocal` implements the contract of `MyCapService`. A remote or cached implementation can use the same contract.

#### Consumer

File path: `scratch-plugin/src/my-cap-tool.ts`.

```typescript
import type { Context } from '@deepseek-ai/cordis'
import type {} from './my-cap-service.ts'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'tool-my-cap'

// Declare the required services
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

The consumer relies on the `myCap` service contract.

It does three things:

1. Registers an agent tool with `ctx.tools.register()`.
2. Converts the model's arguments into a service request.
3. Calls `ctx.myCap.execute()` and passes the result to DSH Tools.

#### Compose and verify the plugins in `cordis.yml`

Replace `scratch-plugin/cordis.yml` with the following. Replace the placeholder with the absolute path to your DSH source checkout. `my-cap-service.ts` defines the contract. The patch mounts the provider and consumer.

```yaml
- insert:
    - id: my-cap-provider
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-cap-local.ts'
    - id: my-cap-tool
      name: '/absolute/path/to/deepseek-harness/scratch-plugin/src/my-cap-tool.ts'
```

Stop the DSH process from the previous example. Start it again from the repository root:

```shell
pnpm dsh web --patch ./scratch-plugin/cordis.yml
```

Send this prompt to a configured model in the Web UI:

```text
Call the my_cap tool with input set to "hello".
```

Open the tool-call details and check for input `{"input":"hello"}` and result `HELLO`.

#### Replace the provider

Create `scratch-plugin/src/my-cap-logged.ts` with a provider that logs each invocation:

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

In `cordis.yml`, change `name` on the `id: my-cap-provider` entry to the absolute path to `my-cap-logged.ts`. Restart and call `my_cap` again. The tool should still return `HELLO`. The terminal should also print `[my-cap] logged provider`, showing that the consumer reached the new provider through the same interface.

<a id="llm-adapters" name="llm-adapters"></a>

## 9. LLM adapters

Suppose you're building an AI agent that needs models from three providers:

* DeepSeek provides the DeepSeek API.
* OpenAI provides the OpenAI API.
* Anthropic provides the Claude API.

All three can run inference, but their API formats, model identifiers, streaming events, and tool-call protocols can differ.

For example, one model may stream a response like this:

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

Another model may use this format:

```json
{
  "type": "content_block_delta",
  "delta": {
    "type": "text_delta",
    "text": "Hello"
  }
}
```

If the agent loop spoke to each model API directly, it would need separate parsing logic for every format.

DSH handles these differences through adapters.

![The agent loop reaches adapters for different model providers through a unified LLM service](assets/6.webp)

This design gives you three benefits:

1. The agent loop can work with one representation across provider APIs.
2. Adding a model provider usually means adding an adapter plugin.
3. Tool calls, model replies, and token usage can share standard data structures.

This is the **adapter pattern**, implemented with DSH's service registration and plugin mechanisms.

### 9.1 An LLM adapter registration skeleton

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
    // 1. Convert DSH messages to the provider's API format
    // 2. Call the provider's streaming API
    // 3. Translate the response to DSH StreamChunk values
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

This skeleton shows how to register an adapter. To connect a model, implement the upstream request, stream parsing, and error handling in `stream()`. Implement `listModels()` if you want the UI to offer models to select. [DSH streaming LLM interface](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/llm-streaming.md)

### 9.2 `StreamChunk`

`StreamChunk` is DSH's common representation for streamed model output.

Convert the provider's stream into the chunk types DSH recognizes, whether the upstream protocol uses SSE, an SDK, or another transport.

These are the core chunk types:

| Type | Meaning |
| --- | --- |
| `block-start` | A content block starts |
| `text-delta` | A text fragment arrives |
| `reasoning-delta` | A reasoning fragment arrives |
| `tool-call-delta` | A tool-call fragment arrives |
| `block-end` | A content block ends and contains its complete value |
| `usage` | Token usage statistics |
| `finish` | This model generation ends |

These types are defined in `packages/llm/llm/src/types.ts`.

#### Stream a text response

Suppose the model says `Hello World`.

The adapter can yield:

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

`block-end` must include the complete content block.

An adapter can accumulate `text-delta` fragments in a string buffer, then emit the full text in `block-end`.

#### Stream a tool call

Suppose the model chooses the following tool call:

```json
{
  "name": "greet",
  "arguments": {
    "name": "Alice"
  }
}
```

The adapter converts the call into a DSH tool-call content block.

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

The previous section covered the response stream. Next, consider the model request.

```typescript
async *stream(
  options: GenerateOptions
): AsyncIterable<StreamChunk>
```

DSH defines `options` as a standard request that adapters translate to their provider's format.

Its core fields include:

| Field | Purpose |
| --- | --- |
| `provider` | Select the registered adapter |
| `model` | Specify a model ID |
| `messages` | Conversation history |
| `system` | System prompt for a one-shot request |
| `tools` | Definitions of tools the agent can call |
| `reasoningEffort` | Reasoning intensity |
| `temperature` | Sampling temperature |
| `maxTokens` | Maximum number of output tokens |
| `stop` | Stop sequences |
| `signal` | Cancellation via `AbortSignal` |

See the source for the complete field list. [GenerateOptions source](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/llm/llm/src/types.ts)

For example, DSH may send an adapter a request with these options:

```typescript
const options = {
  provider: 'my-provider',
  model: 'my-model-v1',
  messages: [
    // DSH RequestMessage objects
  ],
  temperature: 0.7,
  maxTokens: 2048
}
```

The adapter translates these options into its provider's API request.
