{
  description = "Feynman, the open source AI research agent";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    # Nixpkgs dropped x86_64-darwin after 26.05; that branch still gets
    # security fixes, so Intel Macs build from it.
    nixpkgs-x86_64-darwin.url = "github:NixOS/nixpkgs/nixpkgs-26.05-darwin";
  };

  outputs =
    {
      self,
      nixpkgs,
      nixpkgs-x86_64-darwin,
    }:
    let
      inherit (nixpkgs) lib;
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      nixpkgsFor = system: if system == "x86_64-darwin" then nixpkgs-x86_64-darwin else nixpkgs;
      forAllSystems = f: lib.genAttrs systems (system: f (nixpkgsFor system).legacyPackages.${system});
    in
    {
      packages = forAllSystems (pkgs: {
        feynman = pkgs.callPackage ./nix/package.nix { };
        feynman-skills = pkgs.callPackage ./nix/skills.nix { };
        default = self.packages.${pkgs.stdenv.hostPlatform.system}.feynman;
      });

      apps = forAllSystems (pkgs: {
        default = {
          type = "app";
          program = lib.getExe self.packages.${pkgs.stdenv.hostPlatform.system}.feynman;
          meta.description = "Run the Feynman research agent";
        };
      });

      overlays.default = final: _prev: {
        feynman = final.callPackage ./nix/package.nix { };
        feynman-skills = final.callPackage ./nix/skills.nix { };
      };

      nixosModules.default = import ./nix/nixos-module.nix self;
      homeModules.default = import ./nix/home-manager-module.nix self;

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [
            pkgs.nodejs_24
            # Recomputes npmDepsHash in nix/package.nix after a lockfile change.
            pkgs.prefetch-npm-deps
          ];
        };
      });

      checks = forAllSystems (pkgs: import ./nix/checks.nix { inherit self nixpkgs pkgs; });
    };
}
