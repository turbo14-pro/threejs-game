import {describe, expect, test, vi} from "vitest";
import {installAudioListenerGuard} from "./SoundManager.js";

function finiteElements() {
    return new Array(16).fill(1);
}

function makeListener() {
    const base = vi.fn();
    const listener = {
        matrixAutoUpdate: false,
        matrix: {elements: finiteElements()},
        parent: {
            matrixAutoUpdate: false,
            matrix: {elements: finiteElements()},
            matrixWorld: {elements: finiteElements()},
        },
        context: {currentTime: 1},
        timeDelta: 0.016,
        updateMatrixWorld: base,
    };
    installAudioListenerGuard(listener);
    return {listener, base};
}

describe("AudioListener guard", () => {
    test("passes through when the camera/listener transform is finite", () => {
        const {listener, base} = makeListener();
        listener.updateMatrixWorld(false);
        expect(base).toHaveBeenCalledTimes(1);
    });

    test("skips the update when the camera world matrix is non-finite", () => {
        const {listener, base} = makeListener();
        listener.parent.matrixWorld.elements[0] = NaN;
        expect(() => listener.updateMatrixWorld(false)).not.toThrow();
        expect(base).not.toHaveBeenCalled();
    });

    test("skips the update when the camera local matrix is non-finite", () => {
        const {listener, base} = makeListener();
        listener.parent.matrix.elements[10] = Infinity;
        expect(() => listener.updateMatrixWorld(false)).not.toThrow();
        expect(base).not.toHaveBeenCalled();
    });

    test("skips the update when the listener local matrix is non-finite", () => {
        const {listener, base} = makeListener();
        listener.matrix.elements[15] = NaN;
        expect(() => listener.updateMatrixWorld(false)).not.toThrow();
        expect(base).not.toHaveBeenCalled();
    });

    test("skips the update when audio time is non-finite", () => {
        const {listener, base} = makeListener();
        listener.context.currentTime = NaN;
        expect(() => listener.updateMatrixWorld(false)).not.toThrow();
        expect(base).not.toHaveBeenCalled();

        const second = makeListener();
        second.listener.timeDelta = Infinity;
        expect(() => second.listener.updateMatrixWorld(false)).not.toThrow();
        expect(second.base).not.toHaveBeenCalled();
    });

    test("is idempotent", () => {
        const {listener, base} = makeListener();
        const original = listener.updateMatrixWorld;
        installAudioListenerGuard(listener);
        expect(listener.updateMatrixWorld).toBe(original);
        expect(base).toHaveBeenCalledTimes(0);
    });
});