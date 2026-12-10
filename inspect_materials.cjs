const {GLTFLoader} = require("three/examples/jsm/loaders/GLTFLoader.js");
const loader = new GLTFLoader();
const fs = require("fs");
const path = require("path");

const skinFiles = ["skin_avo.glb", "skin_egg.glb", "skin_hdog.glb"];
const baseDir = "d:/daniel/Documents/vibecoding/threejs-game/public/skins";

skinFiles.forEach((file) => {
    const filePath = path.join(baseDir, file);
    console.log("=== Loading: " + file + " ===");
    if (!fs.existsSync(filePath)) {
        console.log("File not found:", filePath);
        console.log("---");
        return;
    }
    loader.load(
        "file://" + filePath,
        (gltf) => {
            console.log("Loaded " + file);
            gltf.scene.traverse((node) => {
                if (node.isMesh) {
                    console.log("Mesh:", node.name);
                    if (node.material) {
                        console.log("  Material type:", node.material.type);
                        if (Array.isArray(node.material)) {
                            node.material.forEach((m, i) => {
                                console.log("  Material[" + i + "]:", m.type, m.name || "");
                            });
                        } else {
                            console.log("  Material name:", node.material.name || "");
                        }
                    }
                }
            });
            console.log("---");
        },
        undefined,
        (error) => {
            console.log("Error loading " + file + ":", error.message);
        }
    );
});
