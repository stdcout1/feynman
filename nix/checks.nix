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

          # Once the claude-agent-sdk Pi package is installed (here a no-op local
          # stand-in, since the sandbox has no network), a launch points it at the
          # included Claude Code through a link Feynman owns, and that Claude Code
          # starts with no nix-ld.
          mkdir -p $HOME/stand-in/pi-claude-agent-sdk
          echo '{"name": "pi-claude-agent-sdk", "version": "0.0.0"}' > $HOME/stand-in/pi-claude-agent-sdk/package.json
          echo 'export default function () {}' > $HOME/stand-in/pi-claude-agent-sdk/index.js
          settings=$HOME/.feynman/agent/settings.json
          jq --arg stand_in $HOME/stand-in/pi-claude-agent-sdk '.packages += [$stand_in]' $settings > settings.json.new
          mv settings.json.new $settings
          feynman --mode rpc --no-session < /dev/null
          link=$HOME/.feynman/claude-code/claude
          jq -e --arg link $link '.provider.pathToClaudeCodeExecutable == $link' \
            $HOME/.feynman/agent/claude-bridge.json
          test "$(readlink $link)" = ${lib.escapeShellArg (lib.getExe claudeCode)}
          env -u NIX_LD -u NIX_LD_LIBRARY_PATH $link --version | grep -F ${lib.escapeShellArg claudeCode.version}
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
