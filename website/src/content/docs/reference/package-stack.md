---
title: Package Stack
description: Core and optional Pi packages bundled with Feynman.
section: Reference
order: 3
---

Feynman is built on stock Pi and uses curated Pi packages for its capabilities. Feynman itself is a Pi package: its `package.json` `pi` manifest declares its extension, prompts, skills, theme, and subagent definitions. Feynman launches Pi with `PI_CODING_AGENT_DIR=~/.feynman/agent` and lists itself and its core packages in `~/.feynman/agent/settings.json` as local-path packages, so subagents load the same tools as the main session.

See Pi's upstream docs for [packages](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/packages.md), [extensions](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/extensions.md), and [skills](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md).

## Core packages

These are npm dependencies of Feynman, installed with it and loaded unmodified from its install directory.

| Package | Purpose |
| --- | --- |
| `pi-subagents` | The `subagent` tool, `/subagents`, and `/run`; powers delegated and parallel research runs |
| `pi-web-access` | `web_search`, `source_check`, `fetch_content`, and `get_search_content` for web search and page, PDF, and GitHub retrieval |
| `pi-docparser` | `document_parse`, `document_search`, and `document_screenshot` for local PDFs, Office documents, spreadsheets, and images |
| `pi-btw` | `/btw` side conversations while the main research agent is busy |
| `@companion-ai/alpha-hub` | alphaXiv client library behind Feynman's `alpha_*` tools and `feynman alpha` |

They update when you upgrade Feynman. You do not need to install them individually.

## Bundled research extension

Feynman's own extension registers these tools and commands:

| Group | Contents |
| --- | --- |
| AlphaXiv tools | `alpha_search`, `alpha_get_paper`, `alpha_ask_paper`, `alpha_read_code`, `alpha_annotate_paper`, `alpha_list_annotations` |
| Science database search | `feynman_science_database_search` over Semantic Scholar, OpenAlex, arXiv IDs, PubMed, Europe PMC, bioRxiv/medRxiv, and Crossref |
| Hugging Face Hub tools | `hf_dataset_info`, `hf_repo_files`, `hf_repo_read_file` |
| Scientific skills | Adds matching [K-Dense scientific skills](/docs/tools/scientific-skills) to each task after `feynman skills sync` |
| Commands | `/help`, `/init`, `/outputs`, `/tools`, `/service-tier`, `/skills` |

## Optional packages

Install on demand with `feynman packages install <preset>`.

| Package | Preset | Purpose |
| --- | --- | --- |
| `@samfp/pi-memory` | `memory` | Preference and correction memory across sessions |
| `@luxusai/pi-hindsight` | `hindsight` | Hindsight-backed long-term memory. Requires a Hindsight server or Hindsight Cloud account |
| `pi-claude-code` | `claude-code` | Claude models on your Claude Pro/Max plan, run through Claude Code as `claude-code/...` models. Requires a Claude Code login; the Nix package already includes it |

To search past Feynman sessions without a package, search the session files directly:

```bash
rg -n "protein folding" ~/.feynman/sessions
```

### Claude subscription models

The [pi-claude-code](https://github.com/earendil-works/pi-claude-code) extension runs each turn through the `claude` binary, so usage counts against the Claude Pro/Max plan that Claude Code itself is signed in to. The [Nix package](/docs/getting-started/installation#nix-and-nixos) includes it, so `claude-code/...` models exist on first run there; any other install adds it with `feynman packages install claude-code`. Claude Code owns the login: run `claude auth login` once, and Feynman neither stores nor copies those credentials. Anthropic may still bill some requests to Extra Usage; see the extension README for this and for its settings.

The extension reports its models only while Claude Code is installed and logged in, so `feynman status` lists `claude-code/...` models once `claude auth status` succeeds. To pick one, use `/model` inside Feynman and press Ctrl+S to keep it as your default, or pass it for one session:

```bash
feynman --model claude-code/claude-opus-5-5
```

Because the extension registers them when Feynman starts, `feynman model list` does not show them and `feynman model set` cannot set them. `feynman model login claude-code`, and **Claude Pro/Max plan through Claude Code** in `feynman setup`, check that the extension and Claude Code are ready, then make the recommended Claude model your default; setup keeps that default on later launches.

## Installing and managing packages

List core packages and optional presets:

```bash
feynman packages list
```

Install a specific optional preset:

```bash
feynman packages install memory
```

## Updating packages

Update the optional packages you installed, through Pi's own `pi update --extensions`:

```bash
feynman update
```

Update one package, by preset name or Pi package source:

```bash
feynman update memory
```

Core packages are not touched by `feynman update` because they ship with Feynman; to update them, upgrade Feynman itself (rerun the installer from the [Installation guide](/docs/getting-started/installation), or `npm install -g @companion-ai/feynman@latest`).

## Runtime versions

Feynman 0.5.81 runs Pi 1.8.0 with pi-subagents 0.90.0, pi-web-access 0.48.0, pi-docparser 4.0.0, pi-btw 0.9.0, and Alpha Hub 0.1.7 as ordinary npm dependencies, and does not modify any of them on disk. Every release is checked by booting the installed CLI in Pi RPC mode on Linux, macOS, and Windows.
