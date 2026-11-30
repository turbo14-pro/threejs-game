# Decisions

- Architectural commitments made in this project.

- [shared-character-control-plan] Extracted shared character control logic into src/shared/characterControl.js for local, remote, and bot characters.

- [hook-integration-execute-plan] Updated plan-04 Execute.agent.md with Hook Integration section, hook catalogue, and revised step references to use vscode copilot hooks for task management, context handling, and verification.

- [glass-surface-tilt-props-removed] GlassSurface tilt props: Removed redundant maxTiltAngle prop. Component now uses only maxTiltAngleX (forward/backward) and maxTiltAngleY (side/side) with defaults 20 and 5 respectively.

- [glass-surface-floating-motion] GlassSurface floating/rocking motion: Added floatAmplitudeX, floatAmplitudeY, floatSpeed props. When not hovering, card oscillates around -12° (rotateY) and 2° (rotateX) with gentle sine wave animation. Hovering applies constrained tilt limits.
