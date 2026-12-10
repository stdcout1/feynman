# NixOS module: `programs.feynman`. Feynman keeps all state (settings, model
# logins, sessions, optional Pi packages) under each user's ~/.feynman, created
# on first run, so the system side only installs the package.
self:
{
  config,
  lib,
  pkgs,
  ...
}:

let
  cfg = config.programs.feynman;
  package =
    if cfg.claudeCode.enable then cfg.package else cfg.package.override { claudeCode = null; };
in
{
  options.programs.feynman = {
    enable = lib.mkEnableOption "Feynman, the open source AI research agent";

    package = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.feynman;
      defaultText = lib.literalExpression "feynman.packages.\${pkgs.stdenv.hostPlatform.system}.feynman";
      description = "The Feynman package to install.";
    };

    preview.enable = lib.mkEnableOption ''
      pandoc, which renders Feynman's Markdown research artifacts to HTML or
      PDF. This is what `feynman setup preview` installs on other systems'';

    claudeCode.enable = lib.mkOption {
      type = lib.types.bool;
      default = true;
      example = false;
      description = ''
        Whether the optional claude-agent-sdk Pi package
        (`feynman packages install claude-agent-sdk`) runs the Claude Code from
        llm-agents.nix that the Feynman package includes. Disable it to leave
        Claude Code out of the closure; the Pi package then runs the Claude
        Code binary it downloads, which on NixOS needs
        `programs.nix-ld.enable`. Applies to packages built from the Feynman
        flake's `nix/package.nix`.
      '';
    };
  };

  config = lib.mkIf cfg.enable {
    environment.systemPackages = [ package ] ++ lib.optional cfg.preview.enable pkgs.pandoc;
  };
}
