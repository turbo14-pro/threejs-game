const {GLTFLoader} = require("three/examples/jsm/loaders/GLTFLoader.js");
const loader = new GLTFLoader();

const actionFiles = [
    "melee.doublejump.glb",
    "melee.doublejumpback.glb",
    "melee.idle.glb",
    "melee.jump.glb",
    "melee.run.bac.glb",
    "melee.run.for.glb",
    "melee.run.jump.glb",
    "melee.slide.glb",
    "melee.walk.bac.glb",
    "melee.walk.for.glb",
];

const skinFiles = ["skin_avo.glb"];

console.log("=== EXTRACTING BONE NAMES ===\n");

const allPromises = [];

// Process each action file
actionFiles.forEach((file) => {
    allPromises.push(
        new Promise((resolve) => {
            console.log("Loading: " + file);
            // Use absolute file path
            const filePath = "d:/daniel/Documents/vibecoding/threejs-game/public/skins/actions/" + file;
            loader.load(
                filePath,
                (gltf) => {
                    const bones = [];
                    if (gltf.nodes && gltf.nodes.length > 0) {
                        gltf.nodes.forEach((node) => {
                            // Check if this is a bone node
                            if (node.isBone) {
                                bones.push(node.name);
                            }
                            // Also check nodes with bone-like names
                            if (
                                node.name &&
                                (node.name.startsWith("mixamorig") ||
                                    node.name.startsWith("Bone") ||
                                    node.name.toLowerCase().includes("hip") ||
                                    node.name.toLowerCase().includes("leg") ||
                                    node.name.toLowerCase().includes("arm") ||
                                    node.name.toLowerCase().includes("hand") ||
                                    node.name.toLowerCase().includes("foot") ||
                                    node.name.toLowerCase().includes("toe"))
                            ) {
                                if (!bones.includes(node.name)) {
                                    bones.push(node.name);
                                }
                            }
                        });
                    }
                    console.log("  Bones in " + file + ": " + bones.length);
                    bones.forEach((b) => console.log("    - " + b));
                    console.log("---");
                    resolve();
                },
                undefined,
                (error) => {
                    console.log("  Error loading " + file + ":", error.message);
                    resolve();
                }
            );
        })
    );
});

// Process skin files
skinFiles.forEach((file) => {
    allPromises.push(
        new Promise((resolve) => {
            console.log("Loading: " + file);
            const filePath = "d:/daniel/Documents/vibecoding/threejs-game/public/skins/" + file;
            loader.load(
                filePath,
                (gltf) => {
                    const bones = [];
                    if (gltf.nodes && gltf.nodes.length > 0) {
                        gltf.nodes.forEach((node) => {
                            if (node.isBone) {
                                bones.push(node.name);
                            }
                            if (
                                node.name &&
                                (node.name.startsWith("mixamorig") ||
                                    node.name.startsWith("Bone") ||
                                    node.name.toLowerCase().includes("hip") ||
                                    node.name.toLowerCase().includes("leg") ||
                                    node.name.toLowerCase().includes("arm") ||
                                    node.name.toLowerCase().includes("hand") ||
                                    node.name.toLowerCase().includes("foot") ||
                                    node.name.toLowerCase().includes("toe"))
                            ) {
                                if (!bones.includes(node.name)) {
                                    bones.push(node.name);
                                }
                            }
                        });
                    }
                    console.log("  Bones in " + file + ": " + bones.length);
                    bones.forEach((b) => console.log("    - " + b));
                    console.log("---");
                    resolve();
                },
                undefined,
                (error) => {
                    console.log("  Error loading " + file + ":", error.message);
                    resolve();
                }
            );
        })
    );
});

// Wait for all to complete
Promise.all(allPromises).then(() => {
    console.log("\n=== EXTRACTION COMPLETE ===");
});
