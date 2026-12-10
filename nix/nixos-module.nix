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
  };

  config = lib.mkIf cfg.enable {
    environment.systemPackages = [ cfg.package ] ++ lib.optional cfg.preview.enable pkgs.pandoc;
  };
}
