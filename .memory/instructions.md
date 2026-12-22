# Instructions

- How Copilot should behave in this project.


- [glasspanel-tilt-fix-instruction] GlassPanel tilt fix: Added lastPointerPosition state for continuous tilt tracking, effectiveTiltIntensity for hover reduction (5deg vs 15deg), and updated pointer event handlers. Tilt remains camera-relative via cameraWorldQuaternion.multiply. Build and 644 tests pass.

- [all-fixes-summary] Summary of all fixes implemented:

- 1. GlassPanel tilt/camera fix: Transform tilt from world space to camera local space by inverting camera quaternion and multiplying tilt quaternion by it. Build and 644 tests pass.
- 2. MainMenu HTML duplication fix: Added key={page} prop to GlassPanel component in MainMenu.jsx to force React to unmount old content and mount new content when switching pages. Build and 644 tests pass.
- 3. GlassPanel HTML key fix: Removed key={isHovering ? "hover" : page} from Html component inside GlassPanel to avoid ReferenceError since page is not a GlassPanel prop. Build and 644 tests pass.

1. GlassPanel tilt/camera fix: Transform tilt from world space to camera local space by inverting camera quaternion and multiplying tilt quaternion by it. Build and 644 tests pass.
2. MainMenu HTML duplication fix: Added key={page} prop to GlassPanel component in MainMenu.jsx to force React to unmount old content and mount new content when switching pages. Build and 644 tests pass.
3. GlassPanel HTML key fix: Removed key={isHovering ? "hover" : page} from Html component inside GlassPanel to avoid ReferenceError since page is not a GlassPanel prop. Build and 644 tests pass.

1. GlassPanel tilt/camera fix: Transform tilt from world space to camera local space by inverting camera quaternion and multiplying tilt quaternion by it. Build and 644 tests pass.
2. MainMenu HTML duplication fix: Added key={page} prop to GlassPanel component in MainMenu.jsx to force React to unmount old content and mount new content when switching pages. Build and 644 tests pass.
3. GlassPanel HTML key fix: Removed key={isHovering ? "hover" : page} from Html component inside GlassPanel to avoid ReferenceError since page is not a GlassPanel prop. Build and 644 tests pass.

1. GlassPanel tilt/camera fix: Transform tilt from world space to camera local space by inverting camera quaternion and multiplying tilt quaternion by it. Build and 644 tests pass.
2. MainMenu HTML duplication fix: Added key={page} prop to GlassPanel component in MainMenu.jsx to force React to unmount old content and mount new content when switching pages. Build and 644 tests pass.
3. GlassPanel HTML key fix: Removed key={isHovering ? "hover" : page} from Html component inside GlassPanel to avoid ReferenceError since page is not a GlassPanel prop. Build and 644 tests pass.

1. GlassPanel tilt/camera fix: Transform tilt from world space to camera local space by inverting camera quaternion and multiplying tilt quaternion by it. Build and 644 tests pass.
2. MainMenu HTML duplication fix: Added key={page} prop to GlassPanel component in MainMenu.jsx to force React to unmount old content and mount new content when switching pages. Build and 644 tests pass.
3. GlassPanel HTML key fix: Removed key={isHovering ? "hover" : page} from Html component inside GlassPanel to avoid ReferenceError since page is not a GlassPanel prop. Build and 644 tests pass.

1. GlassPanel tilt/camera fix: Transform tilt from world space to camera local space by inverting camera quaternion and multiplying tilt quaternion by it. Build and 644 tests pass.
2. MainMenu HTML duplication fix: Added key={page} prop to GlassPanel component in MainMenu.jsx to force React to unmount old content and mount new content when switching pages. Build and 644 tests pass.
3. GlassPanel HTML key fix: Removed key={isHovering ? "hover" : page} from Html component inside GlassPanel to avoid ReferenceError since page is not a GlassPanel prop. Build and 644 tests pass.

1. GlassPanel tilt/camera fix: Transform tilt from world space to camera local space by inverting camera quaternion and multiplying tilt quaternion by it. Build and 644 tests pass.
2. MainMenu HTML duplication fix: Added key={page} prop to GlassPanel component in MainMenu.jsx to force React to unmount old content and mount new content when switching pages. Build and 644 tests pass.
3. GlassPanel HTML key fix: Removed key={isHovering ? "hover" : page} from Html component inside GlassPanel to avoid ReferenceError since page is not a GlassPanel prop. Build and 644 tests pass.

- [all-fixes-summary-instruction] Summary of all fixes implemented:
1. GlassPanel tilt/camera fix: Transform tilt from world space to camera local space by inverting camera quaternion and multiplying tilt quaternion by it. Build and 644 tests pass.
2. MainMenu HTML duplication fix: Added key={page} prop to GlassPanel component in MainMenu.jsx to force React to unmount old content and mount new content when switching pages. Build and 644 tests pass.
3. GlassPanel HTML key fix: Removed key={isHovering ? "hover" : page} from Html component inside GlassPanel to avoid ReferenceError since page is not a GlassPanel prop. Build and 644 tests pass.
