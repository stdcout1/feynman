{
  self,
  nixpkgs,
  pkgs,
}:

let
  inherit (pkgs) lib;
  inherit (pkgs.stdenv.hostPlatform) system;
  inherit (self.packages.${system}) feynman feynman-skills;
  appRoot = "${feynman}/lib/node_modules/@companion-ai/feynman";
  inherit (feynman) claudeCode;
in
{
  inherit feynman feynman-skills;

  # A first run of the built package with an empty HOME, the package read-only
  # in the store, and no network, as a new user would start it: no setup
  # script runs first.
  first-run =
    pkgs.runCommand "feynman-first-run-check"
      {
        nativeBuildInputs = [
          feynman
          pkgs.nodejs_24
          pkgs.jq
        ];
      }
      (
        ''
          export HOME=$(mktemp -d) FEYNMAN_TELEMETRY=off PI_OFFLINE=1

          test "$(feynman --version)" = ${lib.escapeShellArg feynman.version}
          feynman --help > /dev/null
          feynman status

          # User state lands in ~/.feynman and stays editable.
          test -w $HOME/.feynman/agent/keybindings.json
          test -w $HOME/.feynman/agent/settings.json
          # Pi loads Feynman and its bundled Pi packages straight from the store,
          # so nothing is installed at runtime.
          jq -e --arg root ${appRoot} \
            '.packages | length == 5 and all(startswith($root))' \
            $HOME/.feynman/agent/settings.json

          # The bundled K-Dense scientific skills count as installed without
          # `feynman skills sync`; sync and remove leave the store copy alone and
          # need neither git nor network.
          feynman skills status | grep -F 'bundled with this install'
          feynman skills sync | grep -F 'Nothing to download'
          feynman skills remove | grep -F 'comes with this install and stays'
          test ! -e $HOME/.feynman/agent/scientific-skills

          # Stock Pi in RPC mode registers every Feynman prompt, skill, and
          # extension plus the bundled Pi packages, with empty stderr.
          node ${appRoot}/scripts/check-pi-rpc.mjs
        ''
        + lib.optionalString (claudeCode != null) ''

          # The bundled claude-code extension runs the Claude Code this package
          # includes: the wrapper points PI_CLAUDE_CODE_COMMAND at it, and that
          # binary starts with no nix-ld.
          grep -F 'PI_CLAUDE_CODE_COMMAND' "$(command -v feynman)" > /dev/null
          grep -F ${lib.escapeShellArg (lib.getExe claudeCode)} "$(command -v feynman)" > /dev/null
          env -u NIX_LD -u NIX_LD_LIBRARY_PATH ${lib.escapeShellArg (lib.getExe claudeCode)} --version > claude-version
          grep -F ${lib.escapeShellArg claudeCode.version} claude-version
        ''
        + ''

          touch $out
        ''
      );
}
// lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
  # The NixOS module installs the package, and pandoc when preview is enabled.
  nixos-module =
    let
      nixos = nixpkgs.lib.nixosSystem {
        modules = [
          self.nixosModules.default
          {
            nixpkgs.hostPlatform = system;
            boot.isContainer = true;
            system.stateVersion = lib.trivial.release;
            programs.feynman = {
              enable = true;
              preview.enable = true;
            };
          }
        ];
      };
      installed = map (p: p.outPath) nixos.config.environment.systemPackages;
      withoutClaudeCode = nixos.extendModules {
        modules = [ { programs.feynman.claudeCode.enable = false; } ];
      };
      installedWithoutClaudeCode = map (p: p.outPath) withoutClaudeCode.config.environment.systemPackages;
    in
    assert lib.elem feynman.outPath installed;
    assert lib.elem nixos.pkgs.pandoc.outPath installed;
    # Opting out of the bundled Claude Code installs the same package without it.
    assert lib.elem (feynman.override { claudeCode = null; }).outPath installedWithoutClaudeCode;
    assert claudeCode != null -> !(lib.elem feynman.outPath installedWithoutClaudeCode);
    pkgs.runCommand "feynman-nixos-module-check" { } "touch $out";
}
