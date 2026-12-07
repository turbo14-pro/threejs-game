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

console.log("=== EXTRACTING BONE NAMES FROM ACTION FILES ===\n");

const promises = [];

// Process action files
actionFiles.forEach((file) => {
    promises.push(
        new Promise((resolve) => {
            console.log("Loading: " + file);
            loader.load(
                "file:///d:/daniel/Documents/vibecoding/threejs-game/public/skins/actions/" + file,
                (gltf) => {
                    const bones = [];
                    if (gltf.nodes && gltf.nodes.length > 0) {
                        gltf.nodes.forEach((node, i) => {
                            if (
                                node.isBone ||
                                (node.name &&
                                    (node.name.startsWith("mixamorig") ||
                                        node.name.startsWith("Bone") ||
                                        node.name.startsWith("hip") ||
                                        node.name.startsWith("leg") ||
                                        node.name.startsWith("arm") ||
                                        node.name.startsWith("hand") ||
                                        node.name.startsWith("foot") ||
                                        node.name.startsWith("toe")))
                            ) {
                                bones.push(node.name);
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
    promises.push(
        new Promise((resolve) => {
            console.log("Loading: " + file);
            loader.load(
                "file:///d:/daniel/Documents/vibecoding/threejs-game/public/skins/" + file,
                (gltf) => {
                    const bones = [];
                    if (gltf.nodes && gltf.nodes.length > 0) {
                        gltf.nodes.forEach((node, i) => {
                            if (
                                node.isBone ||
                                (node.name &&
                                    (node.name.startsWith("mixamorig") ||
                                        node.name.startsWith("Bone") ||
                                        node.name.startsWith("hip") ||
                                        node.name.startsWith("leg") ||
                                        node.name.startsWith("arm") ||
                                        node.name.startsWith("hand") ||
                                        node.name.startsWith("foot") ||
                                        node.name.startsWith("toe")))
                            ) {
                                bones.push(node.name);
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
Promise.all(promises).then(() => {
    console.log("\n=== EXTRACTION COMPLETE ===");
});
