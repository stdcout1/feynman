---
title: Installation
description: Install Feynman on macOS, Linux, or Windows with curl, PowerShell, npm, or Nix.
section: Getting Started
order: 1
---

Feynman installs either as a standalone bundle or as an npm package. The standalone installer is the simplest path: it downloads a prebuilt bundle with its own Node.js runtime and verifies the release SHA-256 before installing.

## One-line installer (recommended)

On **macOS or Linux**:

```bash
curl -fsSL https://feynman.is/install | bash
```

The installer supports macOS (Apple Silicon and Intel) and Linux (x64 and arm64). It installs the launcher to `~/.local/bin`, unpacks the bundle into `~/.local/share/feynman`, and updates your `PATH` when needed.

If you previously installed Feynman with npm and your shell still runs the old binary, run `which -a feynman`, then `hash -r`, or launch `~/.local/bin/feynman` directly.

On **Windows**, in PowerShell:

```powershell
irm https://feynman.is/install.ps1 | iex
```

This installs the Windows x64 bundle under `%LOCALAPPDATA%\Programs\feynman` and adds its launcher to your user `PATH`. Windows 11 on Arm runs the same bundle through x64 emulation.

Feynman runs shell commands with Bash, so on Windows also install [Git for Windows](https://git-scm.com/download/win), which provides it. Without Bash, research runs fail at the first shell command with `No bash shell found`. To use another Bash (MSYS2, Cygwin), set `shellPath` in `~/.feynman/agent/settings.json`.

## Alternative: npm

To install into an existing Node.js environment instead:

```bash
npm install -g @companion-ai/feynman
```

This uses your local Node.js, which must satisfy `>=22.22.0`. npm installs Feynman's Pi runtime as a peer dependency, so if your npm config sets `legacy-peer-deps`, add `--legacy-peer-deps=false`.

If you installed the interim `@advaitpaliwal/feynman` package, migrate once:

```bash
npm uninstall -g @advaitpaliwal/feynman
npm install -g @companion-ai/feynman
```

## Nix and NixOS

The repository is a Nix flake for Linux and macOS (x86_64 and arm64). The package builds with its own Node.js 24 and all of Feynman's Pi packages, so there is no installer or setup script to run; Feynman creates `~/.feynman` the first time it starts, as with the other installs.

To try it without installing:

```bash
nix run github:Companion-Inc/feynman
```

To install it into your user profile (`nix profile install` on older Nix versions):

```bash
nix profile add github:Companion-Inc/feynman
```

To pin a release, add its tag to the flake reference: `github:Companion-Inc/feynman/v<version>`. Releases from before Nix support have no flake.

On **NixOS**, add the flake as an input and enable the module:

```nix
{
  inputs.feynman.url = "github:Companion-Inc/feynman";

  outputs = { nixpkgs, feynman, ... }: {
    nixosConfigurations.my-host = nixpkgs.lib.nixosSystem {
      modules = [
        feynman.nixosModules.default
        {
          programs.feynman.enable = true;
          # Optional: pandoc for rendering artifacts, as `feynman setup preview` installs elsewhere.
          programs.feynman.preview.enable = true;
        }
      ];
    };
  };
}
```

With **home-manager**, import `feynman.homeModules.default` and set the same `programs.feynman` options in your home configuration. To build Feynman against your own nixpkgs instead of the flake's pinned one, add `feynman.overlays.default` to `nixpkgs.overlays` and use `pkgs.feynman`.

The package includes the K-Dense [scientific skills](/docs/tools/scientific-skills) at Feynman's pinned commit, so `feynman skills sync` is not needed; `feynman skills status` reports them as bundled with this install.

Optional Pi packages (`feynman packages install`) still install into `~/.feynman/agent/npm` at runtime, using the npm that ships with the package.

The package also includes the [pi-claude-code](https://github.com/earendil-works/pi-claude-code) extension at a pinned revision, and Claude Code from [llm-agents.nix](https://github.com/numtide/llm-agents.nix) for it to run. Without that Claude Code, the extension uses the `claude` on your `PATH`, or a prebuilt one that NixOS starts only with nix-ld. Feynman points the extension at the included Claude Code with `PI_CLAUDE_CODE_COMMAND` in the wrapper, so nothing is written into your home directory. Claude Code is unfree software (no `allowUnfree` needed) and adds about 300 MB to the install. To leave it out, set `programs.feynman.claudeCode.enable = false;` in the NixOS or home-manager module; `feynman model login claude-code` then explains what to install, which on NixOS needs `programs.nix-ld.enable = true;`. llm-agents.nix has no Claude Code for Intel Macs, where the extension's own binary works as is. If your flake already has an `llm-agents` input, add `inputs.feynman.inputs.llm-agents.follows = "llm-agents";` to share its Claude Code. Either way, sign in once with `claude auth login`; see [Claude subscription models](/docs/reference/package-stack#claude-subscription-models).

## Updating

Rerun the installer you originally used to get the latest tagged release. For npm installs:

```bash
npm install -g @companion-ai/feynman@latest
```

For Nix, run `nix profile upgrade feynman`, or `nix flake update feynman` in the flake that uses it as an input.

`feynman update` only updates optional Pi packages you installed with `feynman packages install`. The core packages update with Feynman itself.

## Pinned releases

To install an exact version:

```bash
curl -fsSL https://feynman.is/install | bash -s -- 0.5.3
```

On Windows:

```powershell
& ([scriptblock]::Create((irm https://feynman.is/install.ps1))) -Version 0.5.3
```

## Uninstalling

Feynman has no `uninstall` command. Remove the launcher and bundle, and optionally the Feynman home directory (settings, sessions, installed packages) and `~/.ahub` (alphaXiv login).

On macOS or Linux:

```bash
rm -f ~/.local/bin/feynman
rm -rf ~/.local/share/feynman
# optional: settings, sessions, and installed packages
rm -rf ~/.feynman
# optional: alphaXiv login
rm -rf ~/.ahub
```

On Windows PowerShell:

```powershell
Remove-Item "$env:LOCALAPPDATA\Programs\feynman" -Recurse -Force
# optional: settings, sessions, and installed packages
Remove-Item "$HOME\.feynman" -Recurse -Force
# optional: alphaXiv login
Remove-Item "$HOME\.ahub" -Recurse -Force
```

Then remove `%LOCALAPPDATA%\Programs\feynman\bin` from your user `PATH`.

For npm installs:

```bash
npm uninstall -g @companion-ai/feynman
```

For Nix, run `nix profile remove feynman`, or remove `programs.feynman` from your NixOS or home-manager configuration. Your `~/.feynman` stays until you delete it.

## Skills only

To install only Feynman's research skills, without the terminal app, into `~/.codex/skills/feynman` for Codex:

```bash
curl -fsSL https://feynman.is/install-skills | bash
```

To name the target explicitly, use `--codex`. For a repo-local install into `.agents/skills/feynman`, or an OpenCode install into `.opencode/skills/feynman`, pass a scope:

```bash
curl -fsSL https://feynman.is/install-skills | bash -s -- --codex
curl -fsSL https://feynman.is/install-skills | bash -s -- --repo
curl -fsSL https://feynman.is/install-skills | bash -s -- --opencode
```

On Windows:

```powershell
irm https://feynman.is/install-skills.ps1 | iex
& ([scriptblock]::Create((irm https://feynman.is/install-skills.ps1))) -Scope Codex
& ([scriptblock]::Create((irm https://feynman.is/install-skills.ps1))) -Scope Repo
& ([scriptblock]::Create((irm https://feynman.is/install-skills.ps1))) -Scope OpenCode
```

These installers copy the `skills/` and `prompts/` trees plus `AGENTS.md` and `CONTRIBUTING.md`. They do not install the Feynman terminal, its Node.js runtime, or Pi packages.

With home-manager, the flake's module installs the same files declaratively, into `~/.codex/skills/feynman` by default:

```nix
programs.feynman.skills.enable = true;
# To install them elsewhere, give a path relative to your home directory:
# programs.feynman.skills.directory = ".agents/skills/feynman";
```

For a repo-local copy without home-manager, copy the flake's `feynman-skills` package:

```bash
cp -R "$(nix build --no-link --print-out-paths github:Companion-Inc/feynman#feynman-skills)" .agents/skills/feynman
chmod -R u+w .agents/skills/feynman
```

## After installing

Check the install:

```bash
feynman --version
```

Then run `feynman setup` to connect a model provider (see [Setup](/docs/getting-started/setup)). `feynman doctor` diagnoses configuration, authentication, and runtime problems.
