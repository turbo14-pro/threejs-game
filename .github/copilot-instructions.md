# Copilot Instructions for threejs-game

A 3D multiplayer game using React, Three.js (React Three Fiber), Rapier physics, Zustand state management, and Geckos.io networking.

## Tech Stack
- **Frontend**: React 19, Three.js, React Three Fiber, @react-three/rapier, @react-three/drei, @react-three/postprocessing, Zustand, Vite
- **Networking**: Geckos.io (UDP/WebRTC), Geckos.io snapshot-interpolation
- **Server**: Node.js, Express, server/index.js, server/physics-worker.js
- **Testing**: Vitest (unit), Playwright (e2e)
- **Styling**: CSS, framer-motion

## Key Commands
- 
pm install � install dependencies
- 
pm run dev � start frontend (Vite, http://localhost:5173)
- 
pm run server � start multiplayer server (server/index.js)
- 
pm run test � run Vitest unit tests
- 
pm run test:e2e � run Playwright browser tests
- 
pm run build � production build (vite build)
- 
pm run deploy � build + deploy via deploy.cjs

## File Organization
- src/components/ � React and R3F components, grouped by feature
- src/components/Player/ � Character controller, model, animations
- src/components/World/ � Arena, environment, obstacles
- src/components/UI/ � Menus, HUD, overlays
- src/store/ � Zustand stores
- src/data/ � Static data (registries, configs)
- src/utils/ � Helper functions (Logger, math, SoundManager, etc.)
- src/hooks/ � Custom React hooks
- server/ � Multiplayer server code
- 	ests/ � Playwright e2e spec files

## Naming Conventions
- React components: PascalCase.jsx (e.g., PlayerController.jsx)
- Functions/variables: camelCase (e.g., calculateSpeed)
- Constants: UPPER_SNAKE_CASE (e.g., MAX_HEALTH)
- CSS classes: kebab-case (e.g., game-hud)
- Unit tests: [name].test.js
- E2E tests: [name].spec.js

## Multiplayer & Physics Rules
- The server (server/index.js) is authoritative � it keeps track of all player positions
- Players send moves to the server via Geckos.io; server broadcasts snapshots to all clients
- Physics bodies should be simple (boxes, capsules) for performance
- Don't move physics objects by changing position directly � use impulses or forces
- Remote player rotation comes from client's camRot broadcast in the snapshot

## Hard constraints & conventions (must / never / do not)
- Never commit hardcoded tokens or secrets (enforced by Security section)
- **Do not claim done until tests pass**: explicitly run 
pm run lint and 
pm test; do not mark any task complete unless all verification commands pass
- Never start a second feature when current feature status is not "done"
- **Work on one feature at a time**: focus on completing one feature from feature_list.json before starting the next; see feature_list.json for status tracking
- **applyTo**: .github/instructions/*.instructions.md � rules scoped to specific file patterns; work on one feature at a time
- Hard constraints apply to all code changes and agent sessions
- Instructions must point the agent at PROGRESS.md and feature_list.json on startup

## Session rules

1. Run ash scripts/init.sh before substantive edits
2. Log work in PROGRESS.md before ending each session � include feature status and next steps
3. Update eature_list.json to reflect progress
4. Create SESSION_HANDOFF.md entry at session end with checklist
5. Resume from last PROGRESS.md entry when starting a new session
6. **Session workflow**: start with ootstrap (init.sh) + read state (PROGRESS.md, feature_list.json); end with log + handoff (update PROGRESS.md + SESSION_HANDOFF.md)

## Oracle Server (Production)
- Server IP: 192.9.188.215
- SSH Key: u:\My Games\three.js\ssh-key-2026-04-22.key
- Production URL: https://ff-server-9208.duckdns.org
- Environment variables in .env: VITE_SERVER_URL_LOCAL, VITE_SERVER_URL_PRODUCTION, IP_ADDRESS, USERNAME

## Security
- Never commit hardcoded tokens or secrets
- SSH keys (*.key, *.key.pub) must not be committed
- Use ${env:VAR} substitution for any credential references

<!-- hacklm-memory:start -->
## Memory-Augmented Context

Read memory files on-demand — not all at once.

| File | When to read |
|------|-------------|
| [.memory/instructions.md](.memory/instructions.md) | How to behave |
| [.memory/quirks.md](.memory/quirks.md) | When something breaks unexpectedly |
| [.memory/preferences.md](.memory/preferences.md) | Style/design/naming choices |
| [.memory/decisions.md](.memory/decisions.md) | Architectural changes |
| [.memory/security.md](.memory/security.md) | **ALWAYS — before any code change** |

### Memory Tools

Call `queryMemory` before answering anything about architecture, conventions, or style.

Call `storeMemory` (with a kebab-case `slug`) when:
1. User states a preference or rule → store as Instruction or Preference **before** acting
2. User corrects you → store the correction
3. A command or build fails → store root cause and fix
4. After completing any implementation task → store each architectural decision, convention, or pattern applied that is not already in memory. Do this **before ending the turn**.

Same slug = update, not duplicate.

### Writing Style for Memory Entries
Hemingway style. Short sentences. No jargon. No filler. Be blunt.
Bad: "The system employs an asynchronous locking mechanism to serialise concurrent write operations."
Good: "Use a lock before writing. One write at a time."

### Categories
| Category | Use for |
|----------|---------|
| Instruction | How to behave |
| Quirk | Project-specific weirdness |
| Preference | Style/design/naming |
| Decision | Architectural commitments |
| Security | Rules that must NEVER be broken |
<!-- hacklm-memory:end -->
