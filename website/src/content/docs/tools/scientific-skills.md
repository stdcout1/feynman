---
title: Scientific Skills
description: Add the relevant K-Dense scientific agent skills to each research task automatically.
section: Tools
order: 5
---

Feynman can match each task to the [K-Dense scientific agent skills](https://github.com/K-Dense-AI/scientific-agent-skills): instructions, references, and scripts for tools such as Scanpy, PyDESeq2, RDKit, PyMC, Astropy, and Qiskit. When a task matches, Feynman adds those skills' summaries and file paths to the agent's context, and the agent reads a skill's full `SKILL.md` before using it. When nothing matches, nothing is added.

## Download the skills

```bash
feynman skills sync
```

`feynman setup` offers the same download. It uses `git` to fetch only the skill directories Feynman can route to from one pinned upstream commit (about 8 MB to download, 25 MB on disk) into `~/.feynman/agent/scientific-skills/<commit>/`. Nothing is downloaded while you work: matching runs locally against a catalog that ships with Feynman. When a Feynman update moves the pin, injection pauses until you run `feynman skills sync` again, and `feynman status` shows that the skills are not downloaded.

The [Nix package](/docs/getting-started/installation#nix-and-nixos) includes the skills at the pinned commit, so there is nothing to download and each Feynman update brings the matching skills. `feynman skills status` reports them as bundled with this install, `sync` has nothing to do, and `remove` leaves the read-only copy in place; use `feynman skills off` to stop injection.

| Command | Description |
| --- | --- |
| `feynman skills status` | Show whether injection is on, the pinned commit, and the limits |
| `feynman skills sync` | Download the skills at the pinned commit |
| `feynman skills remove` | Delete the downloaded skills |
| `feynman skills on\|off` | Turn injection on or off |
| `/skills` | In a session: show which skills the last task received, their scores, and the words that matched |
| `/skills on\|off` | In a session: turn injection on or off |

The footer shows the skills added to the current task, for example `skills: scanpy, umap-learn`.

## How skills are matched

Matching is deterministic and makes no model calls. Feynman scores each skill's name, title, and description against the words you typed (for `/deepresearch <topic>` and other workflows, only the words after the command) with BM25, and keeps a skill when either:

- the task names it, such as "use pydeseq2" or "with scikit-learn", or
- at least two of your words match it and its score reaches `minScore`.

Up to `maxSkills` skills are added. Skills the task names come first; other matches must also score at least half of the best one. Each entry is the skill's description, capped at 600 characters, and its `SKILL.md` path, so the added context stays under about 3,000 characters with the default limits. Generic requests such as "summarize this paper" or "compare recent work on X" match nothing.

## Configuration

Settings live under `scientificSkills` in `~/.feynman/agent/settings.json`:

```json
{
  "scientificSkills": {
    "enabled": true,
    "maxSkills": 3,
    "minScore": 10,
    "exclude": ["cellxgene-census"]
  }
}
```

| Setting | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | `false` turns injection off (same as `feynman skills off`) |
| `maxSkills` | `3` | Most skills added to one task, from 1 to 5 |
| `minScore` | `10` | Lower it to match more loosely, raise it to match only strong overlaps |
| `exclude` | `[]` | Skill names never to add |

Set `FEYNMAN_SCIENTIFIC_SKILLS=off` to turn injection off for one run. A skill whose name matches one Feynman already loads, such as `literature-review`, is never added; Feynman's own skill is used.

## Which skills are included

The catalog keeps the upstream skills whose declared license allows their name and description to ship with MIT-licensed Feynman, and that fit Feynman's research scope. `feynman skills status` shows the counts. Not included:

- Skills with noncommercial, proprietary, copyleft, or unknown licenses, such as `what-if-oracle` (CC BY-NC-SA 4.0) and `cobrapy` (GPL-2.0).
- Funding, sales, compliance, manufacturing, and clinical-care documentation skills, such as `research-grants` and `treatment-plans`.
- Web and literature search skills that need their own services, such as `exa-search` and `parallel-web`. Feynman's built-in [alphaXiv](/docs/tools/alphaxiv), [web search](/docs/tools/web-search), and science database tools cover that work.

The upstream skills are MIT licensed, Copyright (c) 2025 K-Dense Inc. Feynman's copy of the license is `metadata/scientific-skills.LICENSE.md`, and each `SKILL.md` states the skill's own license and author. Skills can tell the agent to run scripts and install packages, so review a skill before relying on it.

## Telemetry

The `feynman_scientific_skills_injected` event records how many skills were added and the best match score. Skill names, your prompt, and file paths are not sent. See [Telemetry](/docs/getting-started/configuration#telemetry).
