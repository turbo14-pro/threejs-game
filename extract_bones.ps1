import * as THREE from 'three';
const { GLTFLoader } = require('three/examples/jsm/loaders/GLTFLoader.js');

const actionFiles = [
  'melee.idle.glb',
  'melee.walk.for.glb', 
  'melee.walk.bac.glb',
  'melee.run.for.glb',
  'melee.run.bac.glb',
  'melee.slide.glb',
  'melee.jump.glb',
  'melee.doublejump.glb',
  'melee.doublejumpback.glb',
  'melee.run.jump.glb'
];

actionFiles.forEach(file => {
  console.log('=== ' + file + ' ===');
  const loader = new GLTFLoader();
  loader.load('public/skins/actions/' + file, (gltf) => {
    if (gltf.animations && gltf.animations.length > 0) {
      const anim = gltf.animations[0];
      console.log('Animation: ' + anim.name);
      console.log('Tracks: ' + anim.tracks.length);
      anim.tracks.forEach((track, i) => {
        console.log('  Track ' + i + ': ' + track.name);
      });
    }
    console.log('---');
  }, undefined, (error) => {
    console.log('Error loading ' + file + ':', error.message);
  });
});