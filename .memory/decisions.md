# Decisions

Architectural commitments made in this project.


- [skin-materials-audit] Skin materials audit completed: Three skins (avo, egg, hdog) use GLB files with consistent material processing via applyCharacterMaterials() adding rim lighting. Materials are cloned and processed uniformly across all skins.

- [hooks-fix-bump-maps] Hooks-in-useMemo fix completed: moved useGameStore() call to top level of PlayerModel component. Bump map utility module created at src/utils/bumpMapUtils.js with procedural noise-based bump maps for avo/egg/hdog skins. Material-name targeting: egg.shell→eggShell preset, avo.dark→avoSkin preset. All Hooks now at top level per React Rules of Hooks.

- [import-fix-applyBumpMapToMaterial] Import fix completed: added applyBumpMapToMaterial to the import statement from "../../utils/bumpMapUtils" in PlayerModel.jsx. Error "applyBumpMapToMaterial is not defined" resolved. All three functions now imported: applyBumpMapToMaterial, applyBumpMapsToScene, getBumpConfigForMaterial.

- [fix-require-esm-module] Fixed require() in ESM module: replaced require("../../utils/bumpMapUtils").BumpMapPresets with directly imported BumpMapPresets object. Error "require is not defined" resolved while preserving all bump map functionality.

- [final-fix-bump-map-imports] Final fix: Added BumpMapPresets to the import statement from "../../utils/bumpMapUtils" in PlayerModel.jsx. This resolves the "BumpMapPresets is not defined" error. All three previous errors (applyBumpMapToMaterial, require, BumpMapPresets) are now fixed. Material-name targeting works: egg.shell→eggShell preset, avo.dark→avoSkin preset.
