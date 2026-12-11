{
  lib,
  stdenv,
  buildNpmPackage,
  nodejs_24,
  autoPatchelfHook,
  fetchFromGitHub,
  fetchgit,
  libxcb,
  versionCheckHook,
  # A Claude Code for the claude-code Pi extension to run instead of the
  # prebuilt binary it downloads, which on NixOS needs nix-ld. The flake passes
  # llm-agents.nix's claude-code. Not named `claude-code`, so that callPackage
  # never fills it with nixpkgs' unfree package by itself.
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
  # The claude-code extension (pi-claude-code) ships with the agent so its
  # provider exists on first run, and so a fixed revision runs against the Pi in
  # this package. It is raw TypeScript with pi-ai and pi-coding-agent as peer
  # dependencies, which Pi resolves itself, so nothing is built or installed.
  claudeCodeExtension = fetchFromGitHub {
    name = "pi-claude-code";
    owner = "earendil-works";
    repo = "pi-claude-code";
    rev = "d5b5e04c314d3452d357174d16d10dda34daa2d2";
    hash = "sha256-86zfGr9YoM+I/PmWHDJb8AbcxhYC1m8aOeghJjvN414=";
  };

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

  # The extension lives in Feynman's node_modules so `resolvePackageRoot` finds
  # it and launch names it with --extension. All of src is copied because the
  # extension imports its .ts siblings and src/inert-mcp.mjs, none of which Pi
  # resolves from outside the package directory.
  postInstall = ''
    extension="$out/lib/node_modules/@companion-ai/feynman/node_modules/@earendil-works/pi-claude-code"
    mkdir -p "$extension"
    cp -r ${claudeCodeExtension}/src ${claudeCodeExtension}/package.json "$extension"/
  '' + lib.optionalString stdenv.hostPlatform.isGnu ''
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
  # pi-claude-code runs this Claude Code, and only falls back to the `claude`
  # on PATH when nothing is set.
  ++ lib.optionals (claudeCode != null) [
    "--set-default"
    "PI_CLAUDE_CODE_COMMAND"
    (lib.getExe claudeCode)
  ];

  passthru = { inherit claudeCodeExtension scientificSkills claudeCode; };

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
