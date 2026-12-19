import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const DEFAULT_MODEL_URL = './cs2_ct_operator.glb';
const DEFAULT_CAMERA_POS = new THREE.Vector3(0.95, 1.42, 3.15);
const DEFAULT_TARGET = new THREE.Vector3(0, 0.94, 0);

const statusEl = document.getElementById('model-status');

// === 1. 初始化渲染器（ACES 電影級色調映射與軟陰影） ===
const container = document.getElementById('canvas-container');
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

// === 2. 建立場景與環境反射貼圖（IBL） ===
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141b26);
scene.fog = new THREE.Fog(0x141b26, 6, 18);

const pmremGenerator = new THREE.PMREMGenerator(renderer);
const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
scene.environment = envRT.texture;
scene.environmentIntensity = 1.0;
pmremGenerator.dispose();

// === 3. 相機與環繞控制器 ===
const camera = new THREE.PerspectiveCamera(
  40,
  window.innerWidth / window.innerHeight,
  0.05,
  100
);
camera.position.copy(DEFAULT_CAMERA_POS);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.copy(DEFAULT_TARGET);
controls.minDistance = 0.8;
controls.maxDistance = 8.0;
controls.maxPolarAngle = Math.PI / 2 - 0.03; // 防止視角穿透地板
controls.autoRotate = true;
controls.autoRotateSpeed = 1.1;

// === 4. 戰術展示底座與接收陰影地面 ===
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(8, 64),
  new THREE.MeshStandardMaterial({
    color: 0x1a2230,
    roughness: 0.78,
    metalness: 0.16
  })
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const ring = new THREE.Mesh(
  new THREE.RingGeometry(0.92, 0.97, 64),
  new THREE.MeshBasicMaterial({
    color: 0x4b93e6,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.5
  })
);
ring.rotation.x = -Math.PI / 2;
ring.position.y = 0.004;
scene.add(ring);

// === 5. 三點打光系統 + 環境補光 ===
const hemiLight = new THREE.HemisphereLight(0xdbe8ff, 0x222936, 0.95);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
keyLight.position.set(3.2, 5.0, 3.6);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.bias = -0.0004;
keyLight.shadow.camera.near = 0.5;
keyLight.shadow.camera.far = 14;
keyLight.shadow.camera.left = -2.4;
keyLight.shadow.camera.right = 2.4;
keyLight.shadow.camera.top = 2.6;
keyLight.shadow.camera.bottom = -2.0;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x5dade2, 2.1);
rimLight.position.set(-3.4, 3.2, -3.0);
scene.add(rimLight);

const fillLight = new THREE.DirectionalLight(0xc2d4f0, 0.85);
fillLight.position.set(-2.5, 1.8, 3.2);
scene.add(fillLight);

// 光源預設切換
const lightPresets = {
  studio: {
    bg: 0x141b26,
    hemiIntensity: 0.95,
    keyColor: 0xffffff,
    keyIntensity: 2.8,
    rimColor: 0x5dade2,
    rimIntensity: 2.1,
    fillIntensity: 0.85,
    envIntensity: 1.0,
    ringColor: 0x4b93e6
  },
  dust: {
    bg: 0x2a2118,
    hemiIntensity: 0.85,
    keyColor: 0xffd29d,
    keyIntensity: 3.3,
    rimColor: 0x8cc6f2,
    rimIntensity: 1.4,
    fillIntensity: 0.65,
    envIntensity: 1.05,
    ringColor: 0xe6a85c
  },
  night: {
    bg: 0x070b12,
    hemiIntensity: 0.45,
    keyColor: 0x7cb3ff,
    keyIntensity: 1.9,
    rimColor: 0xff8c42,
    rimIntensity: 2.6,
    fillIntensity: 0.45,
    envIntensity: 0.55,
    ringColor: 0xff8c42
  }
};

function applyLightPreset(name) {
  const p = lightPresets[name];
  if (!p) return;
  scene.background.setHex(p.bg);
  scene.fog.color.setHex(p.bg);
  hemiLight.intensity = p.hemiIntensity;
  keyLight.color.setHex(p.keyColor);
  keyLight.intensity = p.keyIntensity;
  rimLight.color.setHex(p.rimColor);
  rimLight.intensity = p.rimIntensity;
  fillLight.intensity = p.fillIntensity;
  scene.environmentIntensity = p.envIntensity;
  ring.material.color.setHex(p.ringColor);
}

// === 6. 備用內建 PBR 示意模型（僅在外部檔案無法讀取時啟用） ===
let currentModel = null;
let isWireframe = false;

function forEachMaterial(mesh, fn) {
  if (!mesh.material) return;
  if (Array.isArray(mesh.material)) {
    mesh.material.forEach(fn);
  } else {
    fn(mesh.material);
  }
}

function disposeObject3D(root) {
  root.traverse((obj) => {
    if (obj.isMesh) {
      if (obj.geometry) obj.geometry.dispose();
      forEachMaterial(obj, (mat) => {
        if (mat.dispose) mat.dispose();
      });
    }
  });
}

function getMeshStats(root) {
  let vertices = 0;
  let triangles = 0;
  root.traverse((obj) => {
    if (obj.isMesh && obj.geometry && obj.geometry.attributes.position) {
      vertices += obj.geometry.attributes.position.count;
      if (obj.geometry.index) {
        triangles += obj.geometry.index.count / 3;
      } else {
        triangles += obj.geometry.attributes.position.count / 3;
      }
    }
  });
  return {
    vertices: Math.round(vertices),
    triangles: Math.round(triangles)
  };
}

function createFallbackCTModel() {
  const group = new THREE.Group();

  const fabricMat = new THREE.MeshStandardMaterial({ color: 0x263547, roughness: 0.88, metalness: 0.05 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x1a2026, roughness: 0.72, metalness: 0.15 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0x202933, roughness: 0.45, metalness: 0.25 });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d1b2a,
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05
  });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x5c6773, roughness: 0.35, metalness: 0.85 });

  [-0.14, 0.14].forEach((x) => {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.62, 8, 16), fabricMat);
    leg.position.set(x, 0.46, 0);
    group.add(leg);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.24), vestMat);
    boot.position.set(x, 0.06, 0.04);
    group.add(boot);

    const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.14, 0.06), vestMat);
    kneePad.position.set(x, 0.47, 0.09);
    group.add(kneePad);
  });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.24), fabricMat);
  torso.position.set(0, 1.12, 0);
  group.add(torso);

  const plateCarrier = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.28), vestMat);
  plateCarrier.position.set(0, 1.14, 0.01);
  group.add(plateCarrier);

  for (let i = -1; i <= 1; i++) {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.15, 0.07), helmetMat);
    pouch.position.set(i * 0.11, 1.05, 0.17);
    group.add(pouch);
  }

  [-0.31, 0.31].forEach((x) => {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.48, 8, 16), fabricMat);
    arm.position.set(x, 1.08, 0);
    arm.rotation.z = x > 0 ? -0.1 : 0.1;
    group.add(arm);

    const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.18), vestMat);
    shoulder.position.set(x * 0.94, 1.32, 0);
    group.add(shoulder);
  });

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 24, 24), vestMat);
  head.position.set(0, 1.56, 0);
  group.add(head);

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.155, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58),
    helmetMat
  );
  helmet.position.set(0, 1.58, -0.01);
  group.add(helmet);

  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.075, 0.08), visorMat);
  goggles.position.set(0, 1.56, 0.11);
  group.add(goggles);

  const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.07, 16), metalMat);
  filter.rotation.x = Math.PI / 2;
  filter.position.set(-0.06, 1.48, 0.14);
  group.add(filter);

  return group;
}

// === 7. 模型替換、自動置中縮放與 GLB 載入器 ===
const gltfLoader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
gltfLoader.setDRACOLoader(dracoLoader);

function setModel(object3D, label) {
  if (currentModel) {
    scene.remove(currentModel);
    disposeObject3D(currentModel);
  }

  // 先更新世界矩陣，再計算準確邊界盒並標準化至約 1.8 公尺（真人比例）
  object3D.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object3D);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const scale = 1.8 / maxDim;
  object3D.scale.setScalar(scale);

  // 讓角色雙腳貼齊地面 (y = 0) 且水平置中
  object3D.position.set(
    -center.x * scale,
    -box.min.y * scale,
    -center.z * scale
  );

  object3D.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      forEachMaterial(child, (mat) => {
        mat.wireframe = isWireframe;
        if ('envMapIntensity' in mat) {
          mat.envMapIntensity = 1.1;
        }
        mat.needsUpdate = true;
      });
    }
  });

  currentModel = object3D;
  scene.add(currentModel);

  const stats = getMeshStats(currentModel);
  statusEl.textContent = `目前模型：${label}（${stats.vertices.toLocaleString()} 頂點 / ${stats.triangles.toLocaleString()} 三角面）`;
  resetCamera();
}

function loadDefaultGLB() {
  statusEl.textContent = '正在載入 cs2_ct_operator.glb...';
  gltfLoader.load(
    DEFAULT_MODEL_URL,
    (gltf) => {
      setModel(gltf.scene, 'cs2_ct_operator.glb');
    },
    undefined,
    (error) => {
      console.warn('無法自動載入 cs2_ct_operator.glb，改用備用示意模型。', error);
      setModel(
        createFallbackCTModel(),
        '備用示意模型（找不到 ./cs2_ct_operator.glb 或未啟動本地伺服器）'
      );
    }
  );
}

function loadGLBFile(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  statusEl.textContent = `正在載入 ${file.name}...`;

  gltfLoader.load(
    url,
    (gltf) => {
      setModel(gltf.scene, file.name);
      URL.revokeObjectURL(url);
    },
    undefined,
    (error) => {
      console.error(error);
      statusEl.textContent = '載入失敗：請確認檔案為有效的 .glb 或 .gltf';
      URL.revokeObjectURL(url);
    }
  );
}

function resetCamera() {
  camera.position.copy(DEFAULT_CAMERA_POS);
  controls.target.copy(DEFAULT_TARGET);
  controls.update();
}

// 預設自動載入同資料夾的 cs2_ct_operator.glb
loadDefaultGLB();

// === 8. 綁定介面按鈕與檔案拖曳事件 ===
const fileInput = document.getElementById('file-input');
document.getElementById('btn-upload').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', (e) => {
  loadGLBFile(e.target.files[0]);
  fileInput.value = '';
});

document.getElementById('btn-default-model').addEventListener('click', loadDefaultGLB);

// 拖曳上傳
const dropOverlay = document.getElementById('drop-overlay');
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropOverlay.classList.remove('hidden');
});
window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) dropOverlay.classList.add('hidden');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dropOverlay.classList.add('hidden');
  const file = e.dataTransfer.files[0];
  if (file) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
      loadGLBFile(file);
    } else {
      statusEl.textContent = '不支援的檔案格式：請拖曳 .glb 或 .gltf 模型檔';
    }
  }
});

// 光源切換按鈕
document.querySelectorAll('.light-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.light-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    applyLightPreset(btn.dataset.preset);
  });
});

// 曝光度滑桿
const exposureSlider = document.getElementById('exposure-slider');
const exposureValue = document.getElementById('exposure-value');
exposureSlider.addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  renderer.toneMappingExposure = val;
  exposureValue.textContent = val.toFixed(2);
});

// 自動旋轉
const btnRotate = document.getElementById('btn-rotate');
btnRotate.addEventListener('click', () => {
  controls.autoRotate = !controls.autoRotate;
  btnRotate.textContent = `自動旋轉：${controls.autoRotate ? '開啟' : '關閉'}`;
});

// 線框檢視
const btnWireframe = document.getElementById('btn-wireframe');
btnWireframe.addEventListener('click', () => {
  isWireframe = !isWireframe;
  btnWireframe.textContent = `線框模式：${isWireframe ? '開啟' : '關閉'}`;
  if (currentModel) {
    currentModel.traverse((child) => {
      if (child.isMesh) {
        forEachMaterial(child, (mat) => {
          mat.wireframe = isWireframe;
          mat.needsUpdate = true;
        });
      }
    });
  }
});

// 重設視角
document.getElementById('btn-reset').addEventListener('click', resetCamera);


// 隱藏／顯示介面切換（按鈕與快捷鍵 H）
const btnToggleUI = document.getElementById('btn-toggle-ui');
const toggleUILabel = btnToggleUI.querySelector('.toggle-ui-label');

function setUIHidden(hidden) {
  document.body.classList.toggle('ui-hidden', hidden);
  btnToggleUI.setAttribute('aria-pressed', String(hidden));
  btnToggleUI.setAttribute('aria-label', hidden ? '顯示介面' : '隱藏介面');
  toggleUILabel.textContent = hidden ? '顯示介面 (H)' : '隱藏介面 (H)';
}

btnToggleUI.addEventListener('click', () => {
  setUIHidden(!document.body.classList.contains('ui-hidden'));
});

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' && document.activeElement.type !== 'range') return;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
  if (e.key.toLowerCase() === 'h') {
    setUIHidden(!document.body.classList.contains('ui-hidden'));
  }
});

// 視窗縮放自適應
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// === 9. 主渲染迴圈 ===
function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
