{ lib, stdenvNoCC }:

let
  packageJson = lib.importJSON ../package.json;
in
# The skills-only bundle that `install-skills.sh` copies into Codex, OpenCode,
# or a repo: the skills and prompts trees plus AGENTS.md and CONTRIBUTING.md,
# laid out exactly as that script writes them. No terminal app or Node.js.
stdenvNoCC.mkDerivation {
  pname = "feynman-skills";
  inherit (packageJson) version;

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../skills
      ../prompts
      ../AGENTS.md
      ../CONTRIBUTING.md
    ];
  };

  dontConfigure = true;
  dontBuild = true;

  installPhase = ''
    runHook preInstall
    mkdir -p $out/prompts
    cp -R skills/. $out/
    cp -R prompts/. $out/prompts/
    cp AGENTS.md CONTRIBUTING.md $out/
    runHook postInstall
  '';

  meta = {
    description = "Feynman's research skills and prompts for Codex, OpenCode, and other agents";
    homepage = "https://feynman.is";
    license = lib.licenses.mit;
    platforms = lib.platforms.all;
  };
}
