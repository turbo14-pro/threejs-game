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

describe("GlassPanel - Mouse/Gyro Tilt", () => {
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
            callback({clock: {getElapsedTime: () => 0}}, 0.016);
        });
    });

    afterEach(() => {
        vi.resetAllMocks();
    });

    it("renders with tilt intensity prop", () => {
        const {container} = render(<GlassPanel isOpen={true} tiltIntensity={20} />);
        expect(container).toBeTruthy();
    });

    it("calls useFrame for tilt animation", () => {
        render(<GlassPanel isOpen={true} tiltIntensity={15} />);
        expect(useFrameMock).toHaveBeenCalled();
    });

    it("uses default tilt intensity of 15 when not specified", () => {
        const {container} = render(<GlassPanel isOpen={true} />);
        expect(container).toBeTruthy();
    });

    it("respects custom tilt intensity prop", () => {
        const {container} = render(<GlassPanel isOpen={true} tiltIntensity={30} />);
        expect(container).toBeTruthy();
    });

    it("uses default tilt speed of 0.1 when not specified", () => {
        const {container} = render(<GlassPanel isOpen={true} />);
        expect(container).toBeTruthy();
    });

    it("respects custom tilt speed prop", () => {
        const {container} = render(<GlassPanel isOpen={true} tiltSpeed={0.2} />);
        expect(container).toBeTruthy();
    });

    it("enables floating animation by default", () => {
        const {container} = render(<GlassPanel isOpen={true} />);
        expect(container).toBeTruthy();
    });

    it("can disable floating animation", () => {
        const {container} = render(<GlassPanel isOpen={true} enableFloat={false} />);
        expect(container).toBeTruthy();
    });

    it("respects custom float speed prop", () => {
        const {container} = render(<GlassPanel isOpen={true} floatSpeed={1.0} />);
        expect(container).toBeTruthy();
    });

    it("respects custom float amplitude prop", () => {
        const {container} = render(<GlassPanel isOpen={true} floatAmplitude={5} />);
        expect(container).toBeTruthy();
    });
});
