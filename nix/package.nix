{
  lib,
  stdenv,
  buildNpmPackage,
  nodejs_24,
  autoPatchelfHook,
  fetchgit,
  libxcb,
  versionCheckHook,
  # A Claude Code for the optional claude-agent-sdk Pi package to run instead
  # of the prebuilt binary it downloads, which on NixOS needs nix-ld. The flake
  # passes llm-agents.nix's claude-code. Not named `claude-code`, so that
  # callPackage never fills it with nixpkgs' unfree package by itself.
  claudeCode ? null,
}:

let
  packageJson = lib.importJSON ../package.json;
  skillsCatalog = lib.importJSON ../metadata/scientific-skills.json;
  skillNames = map (skill: skill.name) skillsCatalog.skills;

  # The K-Dense scientific skills that `feynman skills sync` downloads at run
  # time, fetched here instead: the commit pinned in
  # metadata/scientific-skills.json, the same sparse patterns (the routable
  # skills plus LICENSE.md), and the install marker sync writes. Refresh the
  # hash whenever that catalog changes. The name covers the commit and the
  # skill list, so a changed catalog never reuses an older fetch.
  scientificSkills = fetchgit {
    name = "feynman-scientific-skills-${lib.substring 0 7 skillsCatalog.source.commit}-${
      lib.substring 0 8 (builtins.hashString "sha256" (builtins.toJSON skillNames))
    }";
    url = skillsCatalog.source.repository;
    rev = skillsCatalog.source.commit;
    nonConeMode = true;
    sparseCheckout = [ "/LICENSE.md" ] ++ map (name: "/skills/${name}/") skillNames;
    postFetch = ''
      for name in ${lib.escapeShellArgs skillNames}; do
        if [ ! -f "$out/skills/$name/SKILL.md" ]; then
          echo "K-Dense commit ${skillsCatalog.source.commit} is missing skill $name" >&2
          exit 1
        fi
      done
      echo ${
        lib.escapeShellArg (
          builtins.toJSON {
            inherit (skillsCatalog.source) commit repository;
            skillCount = lib.length skillNames;
          }
        )
      } > $out/.feynman-scientific-skills.json
    '';
    hash = "sha256-7YSkZKckNwuXp+W1Rg0WKBCnJzW6aBk2zswzbIbFG9A=";
  };
in
buildNpmPackage {
  pname = "feynman";
  inherit (packageJson) version;

  # Only what `npm run build` and `npm pack` read; docs, tests, and the website
  # stay out so editing them does not rebuild the package.
  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../package.json
      ../package-lock.json
      ../tsconfig.json
      ../tsconfig.build.json
      ../.nvmrc
      ../.env.example
      ../AGENTS.md
      ../CONTRIBUTING.md
      ../README.md
      ../RELEASES.md
      ../logo.mjs
      ../logo.d.mts
      ../bin
      ../src
      ../metadata
      ../extensions
      ../prompts
      ../skills
      ../scripts
      ../.feynman/agents
      ../.feynman/config
      ../.feynman/themes
      ../.feynman/settings.json
      ../.feynman/SYSTEM.md
    ];
  };

  # .nvmrc pins Node 24 for releases; package.json requires >=22.22.0.
  nodejs = nodejs_24;

  # Hash of the npm dependency cache fetched from package-lock.json. Refresh it
  # after any lockfile change with `prefetch-npm-deps package-lock.json`
  # (in `nix develop`), or build once and copy the hash Nix reports.
  npmDepsHash = "sha256-CqQ456qHsGeJhwqyf/Z5mh2nGALtaIma6K0wUZCsbqw=";

  # The release bundles install with `npm ci --ignore-scripts` too: no runtime
  # dependency needs an install script (the root `preinstall` only checks the
  # Node version, which `nodejs` above fixes).
  npmRebuildFlags = [ "--ignore-scripts" ];
  # `prepack` would delete dist/ and rebuild it; the build phase already did.
  npmPackFlags = [ "--ignore-scripts" ];

  # Prebuilt Node addons: pi-docparser's LiteParse links libstdc++, and Pi's
  # X11 clipboard reader (used for image paste when DISPLAY is set) links
  # libxcb.
  nativeBuildInputs = lib.optionals stdenv.hostPlatform.isLinux [ autoPatchelfHook ];
  buildInputs = lib.optionals stdenv.hostPlatform.isLinux [
    stdenv.cc.cc.lib
    libxcb
  ];

  # npm also installs LiteParse's musl build on Linux; Nix's Node uses glibc, so
  # it is never loaded and its libc++/musl dependencies do not exist here.
  postInstall = lib.optionalString stdenv.hostPlatform.isGnu ''
    rm -rf $out/lib/node_modules/@companion-ai/feynman/node_modules/@llamaindex/liteparse-linux-*-musl
  '';

  makeWrapperArgs = [
    # Pi installs optional packages (`feynman packages install`) with npm, and
    # the agent-dir `feynman` shim falls back to `node` on PATH. Suffix keeps
    # any user-chosen Node first.
    "--suffix"
    "PATH"
    ":"
    (lib.makeBinPath [ nodejs_24 ])
    # The bundled scientific skills stand in for `feynman skills sync`.
    "--set-default"
    "FEYNMAN_SCIENTIFIC_SKILLS_DIR"
    "${scientificSkills}"
  ]
  # Feynman points claude-agent-sdk's pathToClaudeCodeExecutable at this,
  # unless the user set one (src/pi/claude-code.ts).
  ++ lib.optionals (claudeCode != null) [
    "--set-default"
    "FEYNMAN_CLAUDE_CODE_EXECUTABLE"
    (lib.getExe claudeCode)
  ];

  passthru = { inherit scientificSkills claudeCode; };

  doInstallCheck = true;
  nativeInstallCheckInputs = [ versionCheckHook ];
  versionCheckProgramArg = "--version";

  meta = {
    description = "Open source AI research agent";
    longDescription = ''
      Feynman is a research agent for literature reviews, deep research,
      paper audits, and replications. It runs on the Pi coding agent with
      bundled research tools, prompts, skills, and subagents.
    '';
    homepage = "https://feynman.is";
    changelog = "https://github.com/Companion-Inc/feynman/blob/v${packageJson.version}/RELEASES.md";
    license = lib.licenses.mit;
    mainProgram = "feynman";
    platforms = [
      "x86_64-linux"
      "aarch64-linux"
      "x86_64-darwin"
      "aarch64-darwin"
    ];
  };
}
