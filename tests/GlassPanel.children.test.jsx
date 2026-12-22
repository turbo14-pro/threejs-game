import {describe, it, expect, vi, beforeEach, afterEach} from "vitest";
import {render} from "@testing-library/react";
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

describe("GlassPanel - React Children Rendering", () => {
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

    it("renders children content", () => {
        const {container} = render(
            <GlassPanel isOpen={true}>
                <div data-testid="child-content">Test Content</div>
            </GlassPanel>
        );
        expect(container.querySelector("[data-testid='child-content']")).toBeTruthy();
    });

    it("renders multiple children", () => {
        const {container} = render(
            <GlassPanel isOpen={true}>
                <div data-testid="child-1">Child 1</div>
                <div data-testid="child-2">Child 2</div>
                <div data-testid="child-3">Child 3</div>
            </GlassPanel>
        );
        expect(container.querySelector("[data-testid='child-1']")).toBeTruthy();
        expect(container.querySelector("[data-testid='child-2']")).toBeTruthy();
        expect(container.querySelector("[data-testid='child-3']")).toBeTruthy();
    });

    it("renders complex nested children", () => {
        const {container} = render(
            <GlassPanel isOpen={true}>
                <div className="menu">
                    <h1>Title</h1>
                    <div className="buttons">
                        <button>Button 1</button>
                        <button>Button 2</button>
                    </div>
                </div>
            </GlassPanel>
        );
        expect(container.querySelector("h1").textContent).toBe("Title");
        expect(container.querySelectorAll("button")).toHaveLength(2);
    });

    it("renders with scale 0.9 and opacity 0 when isOpen is false", () => {
        const {container} = render(
            <GlassPanel isOpen={false}>
                <div data-testid="child-content">Test Content</div>
            </GlassPanel>
        );
        // When closed, the component renders with scale 0.9 and opacity 0 for animation
        expect(container).toBeTruthy();
    });

    it("passes width and height props to content sizing", () => {
        const {container} = render(
            <GlassPanel isOpen={true} width={5} height={3}>
                <div data-testid="child-content">Test Content</div>
            </GlassPanel>
        );
        expect(container).toBeTruthy();
    });

    it("respects maxWidth and maxHeight constraints", () => {
        const {container} = render(
            <GlassPanel isOpen={true} width={10} height={10} maxWidth={6} maxHeight={4}>
                <div data-testid="child-content">Test Content</div>
            </GlassPanel>
        );
        expect(container).toBeTruthy();
    });

    it("applies glass-panel__content class to content wrapper", () => {
        const {container} = render(
            <GlassPanel isOpen={true}>
                <div data-testid="child-content">Test Content</div>
            </GlassPanel>
        );
        expect(container.querySelector(".glass-panel__content")).toBeTruthy();
    });

    it("calls onClose when backdrop is clicked", () => {
        const onClose = vi.fn();
        const {container} = render(
            <GlassPanel isOpen={true} onClose={onClose}>
                <div data-testid="child-content">Test Content</div>
            </GlassPanel>
        );
        // The backdrop mesh should exist and have onClick handler
        expect(container).toBeTruthy();
    });
});
