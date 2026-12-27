import * as THREE from '/vendor/three.module.js';
import { BALL_FILL, BALL_R, BAULK, CORNER, D_RADIUS, MIDDLE, POCKETS, SPOTS, TABLE_H, TABLE_W } from './shared/constants.js';

// ฉาก 3D ใช้หน่วยเมตร: x ของโต๊ะ -> X, y ของโต๊ะ -> Z, ความสูง -> Y
const MM = 0.001;
const R = BALL_R * MM;
const CUSHION_DEPTH = 50;
const CUSHION_TOP = 0.037;
const RAIL_WIDTH = 135;
const RAIL_TOP = 0.044;
const POCKET_DEPTH = 0.17;
const CUE_LENGTH = 1.46;
const RAIL_CUT = { corner: 58, middle: 50 };

const tx = (x) => (x - TABLE_W / 2) * MM;
const tz = (y) => (y - TABLE_H / 2) * MM;

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d0b0a');
  scene.fog = new THREE.Fog('#0d0b0a', 5.5, 11);
  scene.environment = buildEnvironment(renderer);
  scene.environmentIntensity = 0.55;

  addLights(scene);
  addTable(scene);
  addRoom(scene);

  const balls = new Map();
  const cue = buildCue();
  scene.add(cue.group);
  const highlightD = buildDHighlight();
  scene.add(highlightD);
  const selection = buildSelection();
  scene.add(selection);
  const trailGroup = new THREE.Group();
  scene.add(trailGroup);

  const camera = new THREE.PerspectiveCamera(24, 1200 / 680, 0.05, 30);
  const raycaster = new THREE.Raycaster();
  const ballPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -R);
  const goal = { pos: new THREE.Vector3(0, 5.35, 0.001), look: new THREE.Vector3() };
  const now = { pos: goal.pos.clone(), look: goal.look.clone() };

  function setSize(width, height) {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function topCamera() {
    camera.fov = 24;
    const halfHeight = Math.max(1.98 / camera.aspect, 1.09);
    goal.pos.set(0, halfHeight / Math.tan(THREE.MathUtils.degToRad(12)), 0.001);
    goal.look.set(0, 0, 0);
    camera.updateProjectionMatrix();
    snapCamera();
  }

  // lift: 0 = ก้มตามแนวคิว, 1 = ยกสูงก้มลงมอง
  // pull: ระยะที่คิวถูกดึงถอย กล้องถอยตามให้เห็นหัวคิวตลอด
  function behindCamera(x, y, angle, lift, pull = 0) {
    if (camera.fov !== 46) {
      camera.fov = 46;
      camera.updateProjectionMatrix();
    }
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    // ยกกล้องลงต่ำได้ถึงระดับสายตาเหนือลูก เห็นหลุมอยู่ระนาบเดียวกับลูก
    const back = 0.8 + lift * 0.35 + pull;
    const height = 0.07 + lift * 1.78 + pull * 0.5;
    const ahead = 0.55 - lift * 0.25;
    goal.pos.set(tx(x) - dx * back, height, tz(y) - dz * back);
    goal.look.set(tx(x) + dx * ahead, R * (1 - lift), tz(y) + dz * ahead);
  }

  function snapCamera() {
    now.pos.copy(goal.pos);
    now.look.copy(goal.look);
  }

  // คืน true ถ้ากล้องยังเลื่อนอยู่
  function moveCamera(dt) {
    const k = 1 - Math.exp(-dt * 11);
    now.pos.lerp(goal.pos, k);
    now.look.lerp(goal.look, k);
    const left = now.pos.distanceTo(goal.pos) + now.look.distanceTo(goal.look);
    if (left < 0.0004) snapCamera();
    camera.position.copy(now.pos);
    camera.lookAt(now.look);
    camera.updateMatrixWorld();
    return left >= 0.0004;
  }

  function setBalls(list) {
    for (const ball of list) {
      let item = balls.get(ball.id);
      if (!item) {
        item = buildBall(ball.kind);
        balls.set(ball.id, item);
        scene.add(item.mesh, item.contact);
      }
      const fall = ball.fall || 0;
      const visible = !ball.potted || (ball.fall !== undefined && fall < POCKET_DEPTH - R);
      item.mesh.visible = visible;
      item.contact.visible = visible && !ball.potted;
      if (!visible) continue;
      item.mesh.position.set(tx(ball.x), R - fall, tz(ball.y));
      item.contact.position.set(tx(ball.x), 0.0012, tz(ball.y));
    }
  }

  function setCue(shot) {
    cue.group.visible = Boolean(shot);
    if (!shot) return;
    const { x, y, angle, gap, spinX, spinY } = shot;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    // ยกท้ายคิวให้พ้นขอบโต๊ะเมื่อลูกขาวชิดหมอน
    const reach = Math.max(0.05, distanceBehind(x, y, angle) * MM);
    const tilt = Math.min(0.6, Math.max(0.055, Math.atan((RAIL_TOP + 0.016 - R) / reach)));
    const sideX = -dz * spinX * R * 0.5;
    const sideZ = dx * spinX * R * 0.5;
    const offset = Math.min(0.95, Math.hypot(spinX, spinY) * 0.5);
    const surface = R * Math.sqrt(1 - offset * offset) + gap;
    cue.group.position.set(
      tx(x) - dx * surface * Math.cos(tilt) + sideX,
      R + spinY * R * 0.5 + surface * Math.sin(tilt),
      tz(y) - dz * surface * Math.cos(tilt) + sideZ,
    );
    cue.group.rotation.set(0, -angle, -tilt, 'YXZ');
  }

  function setSelection(ball) {
    selection.visible = Boolean(ball);
    if (ball) selection.position.set(tx(ball.x), 0.003, tz(ball.y));
  }

  function setTrails(trails) {
    for (const line of [...trailGroup.children]) {
      line.geometry.dispose();
      line.material.dispose();
      trailGroup.remove(line);
    }
    for (const trail of trails) {
      const points = trail.points.map((p) => new THREE.Vector3(tx(p.x), 0.004, tz(p.y)));
      if (points.length < 2) continue;
      const colour = trail.kind === 'black' ? '#555555' : BALL_FILL[trail.kind];
      const material = new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.85 });
      trailGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material));
    }
  }

  function toTable(ndcX, ndcY) {
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const hit = raycaster.ray.intersectPlane(ballPlane, new THREE.Vector3());
    return hit ? { x: hit.x / MM + TABLE_W / 2, y: hit.z / MM + TABLE_H / 2 } : null;
  }

  function toScreen(x, y) {
    const p = new THREE.Vector3(tx(x), R, tz(y)).project(camera);
    return p.z > 1 ? null : { x: (p.x + 1) / 2, y: (1 - p.y) / 2 };
  }

  return {
    setSize,
    topCamera,
    behindCamera,
    snapCamera,
    moveCamera,
    setBalls,
    setCue,
    setSelection,
    setTrails,
    setDHighlight: (on) => {
      highlightD.visible = on;
    },
    toTable,
    toScreen,
    render: () => renderer.render(scene, camera),
  };
}

function distanceBehind(x, y, angle) {
  const dx = -Math.cos(angle);
  const dy = -Math.sin(angle);
  const alongX = dx > 0 ? (TABLE_W - x) / dx : dx < 0 ? -x / dx : Infinity;
  const alongY = dy > 0 ? (TABLE_H - y) / dy : dy < 0 ? -y / dy : Infinity;
  return Math.min(alongX, alongY);
}

function buildEnvironment(renderer) {
  const room = new THREE.Scene();
  const box = (w, h, d, x, y, z, colour, intensity = 1) => {
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(intensity), side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    room.add(mesh);
  };
  box(14, 7, 10, 0, 2.5, 0, '#2a231d');
  box(4.2, 0.02, 2.4, 0, -0.6, 0, '#0f5a2c', 0.9);
  // โคมเหนือโต๊ะสามดวง เห็นเป็นแสงสะท้อนบนลูก
  for (const x of [-1.5, 0, 1.5]) box(0.95, 0.03, 0.75, x, 2.6, 0, '#fff3dc', 26);
  const generator = new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(room, 0.012).texture;
  generator.dispose();
  return texture;
}

function addLights(scene) {
  scene.add(new THREE.HemisphereLight('#fff4e2', '#20351f', 0.55));
  const lamp = new THREE.DirectionalLight('#fff1da', 2.3);
  lamp.position.set(0.5, 4, 0.7);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(4096, 4096);
  Object.assign(lamp.shadow.camera, { left: -2.15, right: 2.15, top: 1.35, bottom: -1.35, near: 1, far: 6 });
  lamp.shadow.radius = 5;
  lamp.shadow.normalBias = 0.002;
  scene.add(lamp);
}

function addTable(scene) {
  const cloth = clothMaterial('#12803f');
  const cushionCloth = clothMaterial('#0f7238');
  const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.32, metalness: 0 });
  const leather = new THREE.MeshStandardMaterial({ color: '#15100d', roughness: 0.7 });
  const darkness = new THREE.MeshBasicMaterial({ color: '#020202' });

  const bed = new THREE.Shape(rectangle(-110));
  for (const pocket of POCKETS) bed.holes.push(new THREE.Path(circle(pocket.x, pocket.y, pocket.r)));
  scene.add(slab(bed, 0, 0.025, 0, cloth));

  for (const outline of cushionOutlines()) scene.add(slab(new THREE.Shape(outline), CUSHION_TOP, CUSHION_TOP, 0.005, cushionCloth));

  const rail = new THREE.Shape(roundedRectangle(-(CUSHION_DEPTH + RAIL_WIDTH), 95));
  rail.holes.push(new THREE.Path(railOpening()));
  scene.add(slab(rail, RAIL_TOP, 0.13, 0.008, wood));

  for (const pocket of POCKETS) addPocket(scene, pocket, leather, darkness);
  addMarkings(scene);

  const body = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.2, 1.8), wood);
  body.position.y = -0.27;
  scene.add(body);
  for (const x of [-1.6, -0.55, 0.55, 1.6]) {
    for (const z of [-0.72, 0.72]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.5, 20), wood);
      leg.position.set(x, -0.6, z);
      scene.add(leg);
    }
  }
}

function addPocket(scene, pocket, leather, darkness) {
  const cut = RAIL_CUT[pocket.kind];
  const { start, end } = pocketArc(pocket);
  const x = tx(pocket.x);
  const z = tz(pocket.y);

  const well = new THREE.Mesh(
    new THREE.CylinderGeometry(pocket.r * MM, pocket.r * MM * 0.9, POCKET_DEPTH, 40, 1, true),
    new THREE.MeshStandardMaterial({ color: '#0b0908', roughness: 0.9, side: THREE.BackSide }),
  );
  well.position.set(x, -POCKET_DEPTH / 2 - 0.006, z);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(pocket.r * MM, 40), darkness);
  bottom.rotation.x = -Math.PI / 2;
  bottom.position.set(x, -POCKET_DEPTH, z);

  // หนังบุด้านในขอบไม้
  const lining = new THREE.Mesh(
    new THREE.CylinderGeometry((cut - 0.8) * MM, (cut - 0.8) * MM, RAIL_TOP + 0.02, 40, 1, true, Math.PI / 2 - end, end - start),
    new THREE.MeshStandardMaterial({ color: '#17110e', roughness: 0.75, side: THREE.DoubleSide }),
  );
  lining.position.set(x, (RAIL_TOP - 0.02) / 2, z);

  const collarShape = new THREE.TorusGeometry((cut + 5) * MM, 0.0085, 12, 48, end - start);
  collarShape.rotateZ(start);
  collarShape.rotateX(Math.PI / 2);
  collarShape.scale(1, 0.55, 1);
  const collar = new THREE.Mesh(collarShape, leather);
  collar.position.set(x, RAIL_TOP, z);
  collar.castShadow = true;
  scene.add(well, bottom, lining, collar);
}

function addMarkings(scene) {
  const chalk = new THREE.MeshBasicMaterial({ color: '#d9dfca', transparent: true, opacity: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(0.0035, TABLE_H * MM), chalk);
  const arc = new THREE.Mesh(new THREE.RingGeometry((D_RADIUS - 1.75) * MM, (D_RADIUS + 1.75) * MM, 96, 1, Math.PI / 2, Math.PI), chalk);
  for (const mesh of [line, arc]) {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(tx(BAULK), 0.0006, 0);
    scene.add(mesh);
  }
  for (const spot of Object.values(SPOTS)) {
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0045, 16), chalk);
    dot.rotation.x = -Math.PI / 2;
    dot.position.set(tx(spot.x), 0.0007, tz(spot.y));
    scene.add(dot);
  }
}

function addRoom(scene) {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), new THREE.MeshStandardMaterial({ color: '#2b1a17', roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.85;
  scene.add(floor);
}

function buildBall(kind) {
  const material = new THREE.MeshPhysicalMaterial({
    color: BALL_FILL[kind],
    roughness: 0.16,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.3,
  });
  const mesh = new THREE.Mesh(ballGeometry(), material);
  mesh.castShadow = true;
  const contact = new THREE.Mesh(contactGeometry(), contactMaterial());
  contact.rotation.x = -Math.PI / 2;
  return { mesh, contact };
}

const once = (make) => {
  let value;
  return () => (value ??= make());
};
const ballGeometry = once(() => new THREE.SphereGeometry(R, 48, 32));
const contactGeometry = once(() => new THREE.PlaneGeometry(R * 2.7, R * 2.7));
const contactMaterial = once(() => {
  const { canvas, g } = paper(128, 128);
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, 'rgba(0,0,0,0.85)');
  fade.addColorStop(0.35, 'rgba(0,0,0,0.5)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false });
});

// หัวคิวอยู่ที่จุดกำเนิด ด้ามยาวไปทาง -X
function buildCue() {
  const group = new THREE.Group();
  const part = (from, to, r0, r1, material) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, to - from, 24), material);
    mesh.rotation.z = -Math.PI / 2;
    mesh.position.x = -(from + to) / 2;
    mesh.castShadow = true;
    group.add(mesh);
  };
  const radius = (d) => 0.0048 + (0.0145 - 0.0048) * (d / CUE_LENGTH);
  const shiny = (color, roughness = 0.3, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  part(0, 0.007, 0.0044, 0.0048, shiny('#2f6fa3', 0.9));
  part(0.007, 0.02, 0.0048, radius(0.02), shiny('#c9a24a', 0.25, 0.9));
  part(0.02, 1.03, radius(0.02), radius(1.03), shiny('#d8b57c', 0.35));
  part(1.03, 1.05, radius(1.03), radius(1.05), shiny('#c9a24a', 0.25, 0.9));
  part(1.05, CUE_LENGTH, radius(1.05), radius(CUE_LENGTH), shiny('#1d1310', 0.2));
  group.visible = false;
  return { group };
}

function buildDHighlight() {
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(D_RADIUS * MM, 64, Math.PI / 2, Math.PI),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.16, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(tx(BAULK), 0.001, 0);
  mesh.visible = false;
  return mesh;
}

function buildSelection() {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(R * 1.25, R * 1.55, 48),
    new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: 0.95 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.visible = false;
  return mesh;
}

// แผ่นรูปทรงจากพิกัดโต๊ะ (มม.) ผิวบนอยู่ที่ความสูง top
function slab(shape, top, thickness, bevel, material) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 4,
    curveSegments: 24,
  });
  geometry.rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = top - bevel;
  mesh.castShadow = top > 0;
  mesh.receiveShadow = true;
  return mesh;
}

const point = (x, y) => new THREE.Vector2(tx(x), tz(y));

function circle(cx, cy, r) {
  return Array.from({ length: 48 }, (_, i) => point(cx + r * Math.cos((i / 48) * Math.PI * 2), cy + r * Math.sin((i / 48) * Math.PI * 2)));
}

function rectangle(inset) {
  return [
    point(inset, inset),
    point(TABLE_W - inset, inset),
    point(TABLE_W - inset, TABLE_H - inset),
    point(inset, TABLE_H - inset),
  ];
}

function roundedRectangle(inset, r) {
  const corners = [
    [inset + r, inset + r, 180],
    [TABLE_W - inset - r, inset + r, 270],
    [TABLE_W - inset - r, TABLE_H - inset - r, 0],
    [inset + r, TABLE_H - inset - r, 90],
  ];
  return corners.flatMap(([cx, cy, from]) =>
    Array.from({ length: 13 }, (_, i) => {
      const a = ((from + i * 7.5) * Math.PI) / 180;
      return point(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }),
  );
}

// มุมเริ่ม-จบของส่วนโค้งหลุมที่เว้าเข้าไปในขอบไม้
function pocketArc(pocket) {
  const cut = RAIL_CUT[pocket.kind];
  if (pocket.kind === 'middle') {
    const a = Math.asin((CUSHION_DEPTH - MIDDLE.inset) / cut);
    return pocket.y < 0 ? { start: Math.PI + a, end: Math.PI * 2 - a } : { start: a, end: Math.PI - a };
  }
  const a = Math.asin((CUSHION_DEPTH - CORNER.inset) / cut);
  const right = pocket.x > 0;
  const bottom = pocket.y > 0;
  const turn = !right && !bottom ? 0 : right && !bottom ? 1 : right ? 2 : 3;
  return { start: Math.PI / 2 + a + (turn * Math.PI) / 2, end: Math.PI * 2 - a + (turn * Math.PI) / 2 };
}

function railOpening() {
  // เดินรอบโต๊ะ: ซ้ายบน กลางบน ขวาบน ขวาล่าง กลางล่าง ซ้ายล่าง
  return [0, 1, 2, 5, 4, 3].flatMap((i) => {
    const pocket = POCKETS[i];
    const { start, end } = pocketArc(pocket);
    const cut = RAIL_CUT[pocket.kind];
    return Array.from({ length: 33 }, (_, n) => {
      const a = start + ((end - start) * n) / 32;
      return point(pocket.x + cut * Math.cos(a), pocket.y + cut * Math.sin(a));
    });
  });
}

// หมอนทั้งหกชิ้น ปลายโค้งตรงกับจุดที่ฟิสิกส์ใช้คำนวณลูกกระดอน
function cushionOutlines() {
  const end = (jaw) => {
    const max = Math.acos(Math.max(-1, (jaw - CUSHION_DEPTH) / jaw));
    return Array.from({ length: 13 }, (_, i) => {
      const a = (max * i) / 12;
      return [jaw * Math.sin(a), jaw - jaw * Math.cos(a)];
    });
  };
  const strip = (from, jawFrom, to, jawTo) => [
    ...end(jawFrom).reverse().map(([u, v]) => [from - u, v]),
    ...end(jawTo).map(([u, v]) => [to + u, v]),
  ];
  const left = strip(CORNER.cut, CORNER.jaw, TABLE_W / 2 - MIDDLE.cut, MIDDLE.jaw);
  const right = strip(TABLE_W / 2 + MIDDLE.cut, MIDDLE.jaw, TABLE_W - CORNER.cut, CORNER.jaw);
  const side = strip(CORNER.cut, CORNER.jaw, TABLE_H - CORNER.cut, CORNER.jaw);
  return [
    ...[left, right].flatMap((s) => [s.map(([u, v]) => point(u, -v)), s.map(([u, v]) => point(u, TABLE_H + v))]),
    side.map(([u, v]) => point(-v, u)),
    side.map(([u, v]) => point(TABLE_W + v, u)),
  ];
}

function paper(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, g: canvas.getContext('2d') };
}

function clothMaterial(colour) {
  const { canvas, g } = paper(256, 256);
  const image = g.createImageData(256, 256);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = 226 + Math.random() * 29;
    image.data[i] = v;
    image.data[i + 1] = v;
    image.data[i + 2] = v;
    image.data[i + 3] = 255;
  }
  g.putImageData(image, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 5);
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ color: colour, map, bumpMap: map, bumpScale: 0.35, roughness: 1, envMapIntensity: 0.35 });
}

function woodTexture() {
  const { canvas, g } = paper(1024, 512);
  g.fillStyle = '#5b2a17';
  g.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 420; i += 1) {
    const y = Math.random() * 512;
    const light = Math.random() > 0.55;
    g.strokeStyle = light ? `rgba(150,82,44,${Math.random() * 0.16})` : `rgba(30,10,5,${Math.random() * 0.24})`;
    g.lineWidth = 0.6 + Math.random() * 2.4;
    const wave = Math.random() * 5;
    g.beginPath();
    for (let x = 0; x <= 1024; x += 32) g.lineTo(x, y + Math.sin((x / 1024) * Math.PI * 2 + i) * wave);
    g.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(0.8, 3);
  map.anisotropy = 8;
  return map;
}
