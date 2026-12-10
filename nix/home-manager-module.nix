# home-manager module: `programs.feynman`, plus `programs.feynman.skills`,
# the declarative form of the `install-skills` script.
self:
{
  config,
  lib,
  pkgs,
  ...
}:

let
  cfg = config.programs.feynman;
  flakePackages = self.packages.${pkgs.stdenv.hostPlatform.system};
in
{
  options.programs.feynman = {
    enable = lib.mkEnableOption "Feynman, the open source AI research agent";

    package = lib.mkOption {
      type = lib.types.package;
      default = flakePackages.feynman;
      defaultText = lib.literalExpression "feynman.packages.\${pkgs.stdenv.hostPlatform.system}.feynman";
      description = "The Feynman package to install.";
    };

    preview.enable = lib.mkEnableOption ''
      pandoc, which renders Feynman's Markdown research artifacts to HTML or
      PDF. This is what `feynman setup preview` installs on other systems'';

    skills = {
      enable = lib.mkEnableOption ''
        Feynman's research skills and prompts for another agent, such as Codex
        or OpenCode, without the Feynman terminal app. This is what the
        `install-skills` script installs'';

      package = lib.mkOption {
        type = lib.types.package;
        default = flakePackages.feynman-skills;
        defaultText = lib.literalExpression "feynman.packages.\${pkgs.stdenv.hostPlatform.system}.feynman-skills";
        description = "The Feynman skills bundle to install.";
      };

      directory = lib.mkOption {
        type = lib.types.str;
        default = ".codex/skills/feynman";
        example = ".agents/skills/feynman";
        description = ''
          Where to install the skills, relative to the home directory. The
          default is the Codex user skills directory.
        '';
      };
    };
  };

  config = lib.mkMerge [
    (lib.mkIf cfg.enable {
      home.packages = [ cfg.package ] ++ lib.optional cfg.preview.enable pkgs.pandoc;
    })
    (lib.mkIf cfg.skills.enable {
      home.file.${cfg.skills.directory} = {
        source = cfg.skills.package;
        recursive = true;
      };
    })
  ];
}
