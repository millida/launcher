<p align="center">
  <img src="public/rillida-logo.svg" width="112" alt="Rillida">
</p>

<h1 align="center">Rillida Launcher</h1>
<p align="center">A free, community-maintained Minecraft launcher fork.</p>

> **Experimental fork — not ready for general use.** This repository currently contains the inherited Millida codebase with initial Rillida branding changes. No Rillida installers have been published. Do not use upstream Millida installers as Rillida builds.

## Project goals

- Free launcher experience without paid catalog features or in-app monetization.
- A refreshed interface with dark and light appearance options.
- Preserve core Minecraft installation and mod-loader functionality.
- Audit inherited code, dependencies, network destinations, updater configuration, and release artifacts before publishing builds.
- Avoid collecting usage telemetry by default.

## Current status

The `rillida/brand-foundation` branch contains initial package, window, application identity, and logo changes. It is **not** a completed rebrand or security audit. Some inherited Millida service integrations and update settings still need review and migration. Do not treat this branch as a verified malware-free build.

## Building

The project uses Tauri 2, React, TypeScript, and Rust. See [BUILDING.md](BUILDING.md) for development prerequisites and build steps. Build only from source after reviewing the code and dependencies.

## Upstream and license

Rillida is derived from [Millida Launcher](https://github.com/millida/launcher). The upstream project is licensed under **GPL-3.0-only**. This fork retains the license and upstream notices; see [LICENSE](LICENSE) and [NOTICE](NOTICE).

Rillida is an independent community fork and is not affiliated with or endorsed by the Millida project.
