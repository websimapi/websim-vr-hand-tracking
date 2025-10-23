import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

let scene, camera, renderer, stereoCamera;
let handModel;
const ui = document.getElementById('ui');
const startButton = document.getElementById('startButton');
const videoElement = document.getElementById('video');
const errorElement = document.getElementById('error');
const container = document.getElementById('container');

const LANDMARK_COUNT = 21;
// This should be available from mediapipe, but we'll define it here as a fallback
const HAND_CONNECTIONS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];


function showError(message) {
    console.error(message);
    errorElement.textContent = `Error: ${message}`;
    errorElement.classList.remove('hidden');
}

function init() {
    // Scene
    scene = new THREE.Scene();
    const loader = new THREE.CubeTextureLoader();
    const texture = loader.load([
        'vr_background.png',
        'vr_background.png',
        'vr_background.png',
        'vr_background.png',
        'vr_background.png',
        'vr_background.png',
    ], undefined, undefined, (error) => {
        showError('Could not load skybox texture. ' + error.message);
    });
    scene.background = texture;

    // Camera
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.z = 0.1;

    // Stereo Camera for VR effect
    stereoCamera = new THREE.StereoCamera();

    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    container.appendChild(renderer.domElement);
    
    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(1, 1, 1);
    camera.add(directionalLight); // Attach light to camera
    scene.add(camera);

    // Initial floating cubes
    const geometry = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    for (let i = 0; i < 20; i++) {
        const material = new THREE.MeshStandardMaterial({ color: Math.random() * 0xffffff });
        const cube = new THREE.Mesh(geometry, material);
        cube.position.set(
            (Math.random() - 0.5) * 10,
            (Math.random() - 0.5) * 10,
            (Math.random() - 0.5) * 10 - 5
        );
        scene.add(cube);
    }
    
    // Hand Model
    initHandModel();

    // Event Listeners
    window.addEventListener('resize', onWindowResize);
    startButton.addEventListener('click', onStartButtonClick);
}

function initHandModel() {
    handModel = new THREE.Group();
    const palmMaterial = new THREE.MeshStandardMaterial({ color: 0x228B22, roughness: 0.5 });
    const jointMaterial = new THREE.MeshStandardMaterial({ color: 0x90EE90, roughness: 0.3 });
    const sphereGeometry = new THREE.SphereGeometry(0.01, 8, 8);

    // Create spheres for each landmark
    for (let i = 0; i < LANDMARK_COUNT; i++) {
        const isPalm = [0, 1, 2, 5, 9, 13, 17].includes(i);
        const mesh = new THREE.Mesh(sphereGeometry, isPalm ? palmMaterial : jointMaterial);
        handModel.add(mesh);
    }
    
    // Lines for bones
    const lineMaterial = new THREE.LineBasicMaterial({ color: 0x90EE90, linewidth: 2 });
    const connections = HAND_CONNECTIONS;
    for (const connection of connections) {
        const points = [new THREE.Vector3(), new THREE.Vector3()];
        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const line = new THREE.Line(geometry, lineMaterial);
        handModel.add(line);
    }

    handModel.visible = false;
    camera.add(handModel);
    handModel.position.set(0, -0.3, -0.5);
}

function updateHandModel(landmarks) {
    if (!landmarks || landmarks.length === 0) {
        handModel.visible = false;
        return;
    }
    handModel.visible = true;

    // Update joint positions
    landmarks.forEach((landmark, i) => {
        const joint = handModel.children[i];
        // Flip X-axis, invert Y for THREE.js coords, scale down
        joint.position.set(
            (landmark.x - 0.5) * 1.0,
            (0.5 - landmark.y) * 1.0,
             landmark.z * 1.0
        );
    });

    // Update bone positions
    const connections = HAND_CONNECTIONS;
    let lineIndex = LANDMARK_COUNT;
    for (const connection of connections) {
        const startPoint = handModel.children[connection[0]].position;
        const endPoint = handModel.children[connection[1]].position;
        const line = handModel.children[lineIndex];
        const positions = line.geometry.attributes.position;
        positions.setXYZ(0, startPoint.x, startPoint.y, startPoint.z);
        positions.setXYZ(1, endPoint.x, endPoint.y, endPoint.z);
        positions.needsUpdate = true;
        lineIndex++;
    }
}


async function onStartButtonClick() {
    try {
        // Request Device Motion (for iOS 13+)
        if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
            const permission = await DeviceMotionEvent.requestPermission();
            if (permission !== 'granted') {
                showError('Device motion permission is required.');
                return;
            }
        }
        window.addEventListener('deviceorientation', onDeviceOrientation);
        
        // Request Camera
        const stream = await navigator.mediaDevices.getUserMedia({ 
            video: { facingMode: 'user' } 
        });
        videoElement.srcObject = stream;
        
        videoElement.addEventListener('loadeddata', () => {
             // Initialize Hand Tracking once video is ready
            initHandTracking();
        });

        videoElement.play();

        // Go fullscreen
        if (container.requestFullscreen) {
            await container.requestFullscreen();
        } else if (container.webkitRequestFullscreen) {
            await container.webkitRequestFullscreen();
        }

        ui.classList.add('hidden');
        animate();

    } catch (err) {
        showError(err.message);
    }
}

function initHandTracking() {
    const hands = new window.Hands({locateFile: (file) => {
      return `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`;
    }});
    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
      selfieMode: true,
    });
    hands.onResults((results) => {
        if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
            updateHandModel(results.multiHandLandmarks[0]);
        } else {
            handModel.visible = false;
        }
    });

    // The camera class is a global from the script tag
    const cameraTracker = new window.Camera(videoElement, {
      onFrame: async () => {
        await hands.send({image: videoElement});
      },
      width: 640,
      height: 480
    });
    cameraTracker.start();
}


function onDeviceOrientation(event) {
    if (!event.alpha) return;

    const alpha = THREE.MathUtils.degToRad(event.alpha); // Z axis
    const beta = THREE.MathUtils.degToRad(event.beta);   // X axis
    const gamma = THREE.MathUtils.degToRad(event.gamma); // Y axis

    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(beta, alpha, -gamma, 'YXZ'));
    camera.setRotationFromQuaternion(q);
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

function animate() {
    requestAnimationFrame(animate);
    render();
}

function render() {
    renderer.setScissorTest(true);
    
    // Left eye
    stereoCamera.update(camera);
    renderer.setScissor(0, 0, window.innerWidth / 2, window.innerHeight);
    renderer.setViewport(0, 0, window.innerWidth / 2, window.innerHeight);
    renderer.render(scene, stereoCamera.cameraL);
    
    // Right eye
    renderer.setScissor(window.innerWidth / 2, 0, window.innerWidth / 2, window.innerHeight);
    renderer.setViewport(window.innerWidth / 2, 0, window.innerWidth / 2, window.innerHeight);
    renderer.render(scene, stereoCamera.cameraR);
    
    renderer.setScissorTest(false);
}

init();