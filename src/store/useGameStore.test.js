import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './useGameStore.js';
import { BOT_DIFFICULTY, BOT_NAME_POOL } from '../components/Player/BotAI.jsx';
import {LOBBY_RESTART_SPAWN, LOBBY_SPAWN_Y, PLATFORM_ZONES, START_GAME_POSITION} from '../shared/TeleportManager.js';

describe('CPU bot store state', () => {
  beforeEach(() => {
    useGameStore.setState({
      bots: [],
      botCount: 0,
      botDifficulty: BOT_DIFFICULTY.normal,
      matchScore: { player: 0, bots: 0 },
    });
  });

  it('always runs 3 bots on normal skill — the setters are locked no-ops', () => {
    useGameStore.getState().setBotCount(1);
    useGameStore.getState().setBotDifficulty(BOT_DIFFICULTY.insane);

    const { bots, botCount, botDifficulty } = useGameStore.getState();
    expect(botCount).toBe(3);
    expect(botDifficulty).toBe(BOT_DIFFICULTY.normal);
    expect(bots).toHaveLength(3);
    // Names are random from the food-fighter pool (unique within the batch)
    expect(bots.map(b => b.name).every(name => BOT_NAME_POOL.includes(name))).toBe(true);
    expect(new Set(bots.map(b => b.name)).size).toBe(3);
    expect(bots.every(b => b.difficulty === BOT_DIFFICULTY.normal)).toBe(true);
  });

  it('credits match score to the side that earned it', () => {
    useGameStore.getState().addMatchScore('bots', 2);
    useGameStore.getState().addMatchScore('player');

    expect(useGameStore.getState().matchScore).toEqual({ player: 1, bots: 2 });
  });

  it('never lets a match score go negative', () => {
    useGameStore.getState().addMatchScore('player', -5);

    expect(useGameStore.getState().matchScore.player).toBe(0);
  });

  it('awards the player a point for collecting a power-up, which drives bot difficulty', () => {
    useGameStore.getState().collectPowerUp('speed', 'gold');

    expect(useGameStore.getState().matchScore.player).toBe(1);
  });

  it('resets both match scores', () => {
    useGameStore.getState().addMatchScore('player', 3);
    useGameStore.getState().addMatchScore('bots', 4);
    useGameStore.getState().resetMatchScore();

    expect(useGameStore.getState().matchScore).toEqual({ player: 0, bots: 0 });
  });
});

describe('Ripple debug state', () => {
  beforeEach(() => {
    useGameStore.setState({
      debugRipple: {
        enabled: true,
        worldPosition: { x: 0, y: 0, z: 0 },
        screenPosition: { x: 0, y: 0 },
      },
    });
  });

  it('stores the latest player world position for debugging', () => {
    useGameStore.getState().setRippleDebugPosition({ x: 12, y: 3, z: -4 });

    expect(useGameStore.getState().debugRipple.worldPosition).toEqual({ x: 12, y: 3, z: -4 });
  });
});

describe('Multiplayer tick and velocity state', () => {
  beforeEach(() => {
    useGameStore.setState({
      game: {
        state: 'PLAYING',
        networkStatus: 'ONLINE',
        networkId: 'test-id',
        remotePlayers: [],
        phase: 'BATTLE',
        countdown: 0,
        currentLevel: 'kitchen_table',
        startTime: Date.now(),
        latency: 0,
        serverTick: 0,
        desyncCount: 0,
      },
      player: {
        networkId: 'test-id',
      },
      lastServerState: null,
    });
  });

  it('stores lastServerState with pos, vel, tick, serverTick', () => {
    const serverState = {
      pos: [10, 100, 20],
      vel: [5, 0, -3],
      tick: 100,
      serverTick: 105,
    };
    
    useGameStore.getState().updateRemotePlayers([{
      id: 'test-id',
      pos: serverState.pos,
      vel: serverState.vel,
      tick: serverState.tick,
    }]);

    const state = useGameStore.getState().lastServerState;
    expect(state).not.toBeNull();
    expect(state.pos).toEqual(serverState.pos);
    expect(state.tick).toBe(serverState.tick);
  });

  it('increments desyncCount on reconciliation', () => {
    expect(useGameStore.getState().game.desyncCount).toBe(0);
    
    useGameStore.getState().incrementDesyncCount();
    expect(useGameStore.getState().game.desyncCount).toBe(1);
    
    useGameStore.getState().incrementDesyncCount();
    expect(useGameStore.getState().game.desyncCount).toBe(2);
    
    useGameStore.getState().resetDesyncCount();
    expect(useGameStore.getState().game.desyncCount).toBe(0);
  });

  it('stores and retrieves serverTick', () => {
    expect(useGameStore.getState().game.serverTick).toBe(0);
    
    useGameStore.getState().setServerTick(100);
    expect(useGameStore.getState().game.serverTick).toBe(100);
    
    useGameStore.getState().setServerTick(200);
    expect(useGameStore.getState().game.serverTick).toBe(200);
  });
});

/**
 * Phase 04: Full State Snapshots
 * Tests that lastServerState captures lastProcessedSeq from server broadcast
 * so client can acknowledge sentInputs by sequenceId instead of tick.
 * Failure mode: lastProcessedSeq not captured → client can't match
 * acknowledgments → sentInputs never cleaned up → memory leak + wrong re-apply.
 */
describe('lastServerState captures lastProcessedSeq', () => {
  beforeEach(() => {
    useGameStore.setState({
      remotePlayers: {},
      lastServerState: null,
      player: { networkId: 'local1', health: 100 },
    });
  });

  it('captures lastProcessedSeq for the local player', () => {
    useGameStore.getState().updateRemotePlayers([
      { id: 'local1', pos: [0, 0, 0], vel: [0, 0, 0], tick: 42, lastProcessedSeq: 7 },
      { id: 'remote1', pos: [10, 0, 0], vel: [0, 0, 0], tick: 42, lastProcessedSeq: 3 },
    ]);

    const { lastServerState } = useGameStore.getState();
    expect(lastServerState).not.toBeNull();
    expect(lastServerState.lastProcessedSeq).toBe(7);
  });

  it('captures pos, tick, vel alongside lastProcessedSeq', () => {
    useGameStore.getState().updateRemotePlayers([
      { id: 'local1', pos: [1, 2, 3], vel: [4, 5, 6], tick: 100, lastProcessedSeq: 9 },
    ]);

    const { lastServerState } = useGameStore.getState();
    expect(lastServerState.pos).toEqual([1, 2, 3]);
    expect(lastServerState.tick).toBe(100);
    expect(lastServerState.vel).toEqual([4, 5, 6]);
    expect(lastServerState.lastProcessedSeq).toBe(9);
  });

  it('lastServerState is null when local player not in list', () => {
    useGameStore.getState().updateRemotePlayers([
      { id: 'remote1', pos: [0, 0, 0], vel: [0, 0, 0], tick: 1, lastProcessedSeq: 0 },
    ]);

    expect(useGameStore.getState().lastServerState).toBeNull();
  });
});

describe('spawnPlayerAtRandomLocation', () => {
  beforeEach(() => {
    useGameStore.setState({teleportCount: 0, pendingTeleportTarget: null});
  });

  it('stores the generated target with the teleportCount increment', () => {
    const seen = [];
    const unsubscribe = useGameStore.subscribe(
      (state) => state.teleportCount,
      (count, previous) => {
        if (count !== previous) seen.push(useGameStore.getState().pendingTeleportTarget);
      }
    );

    useGameStore.getState().spawnPlayerAtRandomLocation();
    unsubscribe();

    expect(useGameStore.getState().teleportCount).toBe(1);
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toBeNull();
    expect(seen[0]).toEqual(useGameStore.getState().pendingTeleportTarget);
    expect(seen[0].y).toBe(15);
  });
it('generates a spawn target outside platform zones', () => {
    useGameStore.getState().spawnPlayerAtRandomLocation();

    const target = useGameStore.getState().pendingTeleportTarget;
    expect(target).not.toBeNull();
    expect(target.y).toBe(15);
    for (const z of PLATFORM_ZONES) {
      const inZone = Math.abs(target.x - z.cx) < z.rx && Math.abs(target.z - z.cz) < z.rz;
      expect(inZone).toBe(false);
    }
  });
});

describe('restartPlayer', () => {
  beforeEach(() => {
    useGameStore.setState({
      teleportCount: 5,
      pendingTeleportTarget: {x: 1, y: 2, z: 3},
      powerUp: {category: 'speed', rarity: 'bronze', expiresAt: Date.now() + 1000},
      player: {health: 20, position: {x: 9, y: 9, z: 9}},
      game: {state: 'PAUSED', phase: 'BATTLE'},
    });
  });

  it('teleports to the lobby spawn, heals, clears the power-up, and resumes in one atomic update', () => {
    const seen = [];
    const unsubscribe = useGameStore.subscribe(
      (state) => state.teleportCount,
      (count, previous) => {
        if (count !== previous) {
          const s = useGameStore.getState();
          seen.push({
            target: s.pendingTeleportTarget,
            state: s.game.state,
            health: s.player.health,
            powerUp: s.powerUp,
            position: s.player.position,
          });
        }
      }
    );

    useGameStore.getState().restartPlayer();
    unsubscribe();

    expect(useGameStore.getState().teleportCount).toBe(6);
    expect(useGameStore.getState().pendingTeleportTarget).toEqual(LOBBY_RESTART_SPAWN);
    expect(useGameStore.getState().game.state).toBe('PLAYING');
    expect(useGameStore.getState().player.health).toBe(100);
    expect(useGameStore.getState().player.position).toEqual(LOBBY_RESTART_SPAWN);
    expect(useGameStore.getState().powerUp).toBeNull();

    // Restart must land on the Lobby platform within 10m of the start game position.
    const dx = LOBBY_RESTART_SPAWN.x - START_GAME_POSITION.x;
    const dz = LOBBY_RESTART_SPAWN.z - START_GAME_POSITION.z;
    expect(Math.hypot(dx, dz)).toBeLessThanOrEqual(10);
    expect(LOBBY_RESTART_SPAWN.y).toBe(LOBBY_SPAWN_Y);

    // The subscriber must observe the intended target in the same update, not a
    // stale/null target from a separate setPendingTeleportTarget + triggerWorldReset.
    expect(seen).toHaveLength(1);
    expect(seen[0].target).toEqual(LOBBY_RESTART_SPAWN);
    expect(seen[0].state).toBe('PLAYING');
    expect(seen[0].health).toBe(100);
    expect(seen[0].powerUp).toBeNull();
    expect(seen[0].position).toEqual(LOBBY_RESTART_SPAWN);
  });

  it('does not reset the match phase', () => {
    useGameStore.getState().restartPlayer();
    expect(useGameStore.getState().game.phase).toBe('BATTLE');
  });
});
