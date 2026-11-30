# Quirks

- Project-specific weirdness — the non-obvious stuff.

- [glass-surface-isovercard-scope] GlassSurface isOverCard scope fix: Variable `isOverCard` was defined inside handleMouseMove but referenced in update function, causing "isOverCard is not defined" error. Fixed by moving state to useEffect level with `let currentIsOverCard = false;` and updating it inside handleMouseMove.
