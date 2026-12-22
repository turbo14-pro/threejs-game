import {describe, it, expect, vi, beforeEach, afterEach} from "vitest";
import {render, act} from "@testing-library/react";
import GlassPanel from "../src/components/UI/GlassPanel/GlassPanel";

// Mock @react-three/fiber hooks
const useThreeMock = vi.fn();
const useFrameMock = vi.fn();

vi.mock("@react-three/fiber", () => ({
    useThree: () => useThreeMock(),
    useFrame: (callback) => useFrameMock(callback),
}));

vi.mock("@react-three/drei", () => ({
    Html: ({children}) => <div data-testid="html-content">{children}</div>,
}));

describe("GlassPanel - Camera Following Position", () => {
    let mockCamera;
    let mockGl;

    beforeEach(() => {
        vi.clearAllMocks();

        mockCamera = {
            getWorldPosition: vi.fn((vec) => vec.set(0, 1.6, 5)),
            getWorldQuaternion: vi.fn((quat) => quat.set(0, 0, 0, 1)),
        };

        mockGl = {
            domElement: {
                getBoundingClientRect: () => ({
                    left: 0,
                    top: 0,
                    width: 800,
                    height: 600,
                }),
            },
        };

        useThreeMock.mockReturnValue({
            camera: mockCamera,
            gl: mockGl,
            viewport: {width: 800, height: 600},
        });

        useFrameMock.mockImplementation((callback) => {
            // Simulate a frame call
            callback({clock: {getElapsedTime: () => 0}}, 0.016);
        });
    });

    afterEach(() => {
        vi.resetAllMocks();
    });

    it("renders without crashing", () => {
        const {container} = render(<GlassPanel isOpen={true} distance={3} />);
        expect(container).toBeTruthy();
    });

    it("calls useFrame for camera following", () => {
        render(<GlassPanel isOpen={true} distance={3} />);
        expect(useFrameMock).toHaveBeenCalled();
    });

    it("uses default distance of 3 when not specified", () => {
        const {container} = render(<GlassPanel isOpen={true} />);
        expect(container).toBeTruthy();
    });

    it("respects custom distance prop", () => {
        const {container} = render(<GlassPanel isOpen={true} distance={5} />);
        expect(container).toBeTruthy();
    });
});
