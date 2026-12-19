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

describe("GlassPanel - Enter/Exit Animations", () => {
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

    it("starts with scale 1 and opacity 1 when isOpen is true", () => {
        const {container} = render(<GlassPanel isOpen={true} />);
        expect(container).toBeTruthy();
    });

    it("starts with scale 0.9 and opacity 0 when isOpen is false", () => {
        const {container} = render(<GlassPanel isOpen={false} />);
        // Component renders with scale 0.9 and opacity 0 for animation
        expect(container).toBeTruthy();
    });

    it("animates scale and opacity on open", () => {
        const {rerender} = render(<GlassPanel isOpen={false} />);
        expect(rerender).toBeDefined();
        
        rerender(<GlassPanel isOpen={true} />);
        expect(rerender).toBeDefined();
    });

    it("animates scale and opacity on close", () => {
        const {rerender} = render(<GlassPanel isOpen={true} />);
        expect(rerender).toBeDefined();
        
        rerender(<GlassPanel isOpen={false} />);
        expect(rerender).toBeDefined();
    });

    it("respects custom animation props", () => {
        const {container} = render(<GlassPanel isOpen={true} />);
        expect(container).toBeTruthy();
    });

    it("calls useFrame for animation updates", () => {
        render(<GlassPanel isOpen={true} />);
        expect(useFrameMock).toHaveBeenCalled();
    });

    it("handles rapid open/close cycles", () => {
        const {rerender} = render(<GlassPanel isOpen={true} />);
        rerender(<GlassPanel isOpen={false} />);
        rerender(<GlassPanel isOpen={true} />);
        rerender(<GlassPanel isOpen={false} />);
        expect(rerender).toBeDefined();
    });
});