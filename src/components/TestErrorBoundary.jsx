import React from "react";
import ErrorBoundary from "./ErrorBoundary.jsx";

export default function TestErrorBoundary() {
    // This will trigger the error boundary
    throw new Error("Test error");
    // eslint-disable-next-line no-unreachable -- intentional for error boundary test
    return <div>This won\'t render</div>;
}
