import { useDashController } from './useDashController.js';

test('returns isDashing=false when no dash input', () => {
    const result = useDashController({
        dashInput: false,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: { current: { translation: () => ({x:0,y:0,z:0}), linvel: () => ({x:0,y:0,z:0}), setLinvel: () => {} } },
        playerGroupRef: { current: null },
        delta: 1/60,
        powerUp: null,
    });
    expect(result.isDashing).toBe(false);
    expect(result.activateDash).toBeDefined();
});