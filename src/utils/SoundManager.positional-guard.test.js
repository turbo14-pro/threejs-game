import {describe, expect, test} from "vitest";
import * as THREE from "three";
import {installPositionalAudioGuard} from "./SoundManager.js";

function makeRack() {
    const calls = [];
    const param = () => ({
        linearRampToValueAtTime: (value, time) => calls.push({value, time}),
    });
    const panner = {
        positionX: param(),
        positionY: param(),
        positionZ: param(),
        orientationX: param(),
        orientationY: param(),
        orientationZ: param(),
    };
    return {calls, panner};
}

function makeSound(parent) {
    const {calls, panner} = makeRack();
    const sound = new THREE.Object3D();
    sound.panner = panner;
    sound.listener = {timeDelta: 0.016};
    sound.context = {currentTime: 1};
    sound.hasPlaybackControl = false;
    sound.isPlaying = true;
    installPositionalAudioGuard(sound);
    parent.add(sound);
    return {sound, calls};
}

describe("PositionalAudio guard", () => {
    test("skips the panner ramp when the parent (camera) world matrix is non-finite", () => {
        const parent = new THREE.Object3D();
        parent.position.set(Infinity, 0, 0);
        parent.updateMatrix();
        parent.updateMatrixWorld(true);

        const {calls} = makeSound(parent);
        parent.updateMatrixWorld(true);

        expect(calls).toHaveLength(0);
    });

    test("ramps the panner when the parent world matrix is finite", () => {
        const parent = new THREE.Object3D();
        parent.position.set(3, 4, 5);

        const {calls} = makeSound(parent);
        parent.updateMatrixWorld(true);

        expect(calls).toHaveLength(6);
    });

    test("skips the ramp when the sound local matrix is non-finite", () => {
        const parent = new THREE.Object3D();
        const {sound, calls} = makeSound(parent);

        sound.position.set(NaN, 0, 0);
        parent.updateMatrixWorld(true);

        expect(calls).toHaveLength(0);
    });

    test("skips the ramp when audio time is non-finite", () => {
        const parent = new THREE.Object3D();
        const {sound, calls} = makeSound(parent);

        sound.listener.timeDelta = NaN;
        parent.updateMatrixWorld(true);

        expect(calls).toHaveLength(0);
    });
});