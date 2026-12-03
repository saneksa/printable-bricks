// Трёхмерный предпросмотр на three.js: орбитальная камера (вращение мышью, зум колесом),
// автоматическое кадрирование под размер модели, сетка «пола» с шагом ячейки и мягкая тень.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const PITCH = 31.5; // шаг сетки на «полу» равен шагу ячеек блока
const VIEW_DIRECTION = new THREE.Vector3(0.7, 0.55, 1).normalize(); // камера: сверху, справа, спереди

export class Viewer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    // Полный вертикальный диапазон: нужен вид снизу (осмотр нижних поверхностей и посадок).
    // Чуть не доходя до полюса — иначе в самой нижней точке ориентация камеры вырождается.
    this.controls.maxPolarAngle = Math.PI - 0.001;
    // Пользователь повернул/приблизил камеру сам — модель больше нельзя пере-кадрировать при каждом построении.
    this.controls.addEventListener('start', () => { this.userMoved = true; });

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a93a5, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    this.sun = sun;
    this.scene.add(sun, sun.target);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(-1, 0.5, -0.8);
    this.scene.add(fill);

    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.28 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this.grid = null;
    this.gridPitch = PITCH; // шаг сетки «пола»; переключается вместе с моделью

    this.material = new THREE.MeshStandardMaterial({ color: 0x2f7de1, metalness: 0.05, roughness: 0.55 });
    this.mesh = null;
    // Пошаговая сборка набора: отдельные детали в одной группе, у каждой свой цвет (роль)
    // и свои рёбра — иначе соседние кирпичики сливаются в сплошную массу.
    this.assemblyGroup = null;
    this.assemblyMeshes = [];
    this.assemblyGeometries = []; // [{ geometry, edges }] — по одному набору на уникальную деталь
    this.assemblyMaterials = new Map(); // цвет → материал
    this.assemblyLineMaterials = new Map(); // цвет → материал рёбер
    // Режим «скелет»: полупрозрачный корпус и подчёркнутые рёбра детали.
    this.skeletonVisible = false;
    this.edges = null;
    this.edgeMaterial = new THREE.LineBasicMaterial({ color: 0x1d4f91 });
    this.userMoved = false;
    this.needsRender = true;
    this.gridVisible = true;

    this.resizeObserver = new ResizeObserver(() => { this.resize(); this.needsRender = true; });
    this.resizeObserver.observe(container);
    this.resize();
    // Рендер по требованию: кадр рисуется только когда что-то изменилось.
    const tick = () => {
      const moved = this.controls.update();
      // Камера ниже «пола»: снизу сетка и тень оказались бы между камерой и деталью,
      // поэтому на время вида снизу убираем их, а над полом возвращаем обратно.
      const belowFloor = this.camera.position.y < -0.5;
      if (this.ground.visible === belowFloor) {
        this.ground.visible = !belowFloor;
        this.needsRender = true;
      }
      const gridWanted = this.gridVisible && !belowFloor;
      if (this.grid && this.grid.visible !== gridWanted) {
        this.grid.visible = gridWanted;
        this.needsRender = true;
      }
      // Появление деталей при пошаговой сборке: кубик «прилетает» на место.
      if (this.assemblyMeshes.length) {
        const now = performance.now();
        let animating = false;
        for (const mesh of this.assemblyMeshes) {
          const fly = mesh.userData.fly;
          if (!fly) continue;
          const t = Math.min(1, (now - fly.start) / fly.duration);
          const e = 1 - (1 - t) * (1 - t) * (1 - t); // плавное торможение
          mesh.position.lerpVectors(fly.from, fly.to, e);
          // В конце деталь занимает своё место в своей ориентации (rest), в полёте — довернута.
          mesh.rotation.x = fly.rest.x + fly.spinX * (1 - e);
          mesh.rotation.y = fly.rest.y + fly.spinY * (1 - e);
          mesh.scale.setScalar(0.9 + 0.1 * e);
          if (t >= 1) {
            mesh.position.copy(fly.to);
            mesh.rotation.copy(fly.rest);
            mesh.scale.setScalar(1);
            mesh.userData.fly = null;
          } else {
            animating = true;
          }
        }
        if (animating) this.needsRender = true;
      }
      if (moved || this.needsRender) {
        this.renderer.render(this.scene, this.camera);
        this.needsRender = false;
      }
      this.animationId = requestAnimationFrame(tick);
    };
    tick();
  }

  resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  // Объект, который сейчас показывается: пошаговая сборка или обычная модель.
  contentObject() {
    return this.assemblyGroup && this.assemblyGroup.children.length ? this.assemblyGroup : this.mesh;
  }

  // Материал детали сборки: один на цвет. Поверхность чуть отодвинута по глубине,
  // чтобы рёбра детали не спорили с ней и были видны.
  assemblyMaterial(color) {
    let material = this.assemblyMaterials.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, metalness: 0.05, roughness: 0.55,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      this.assemblyMaterials.set(color, material);
    }
    return material;
  }

  assemblyLineMaterial(color) {
    let material = this.assemblyLineMaterials.get(color);
    if (!material) {
      material = new THREE.LineBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.42), transparent: true, opacity: 0.9 });
      this.assemblyLineMaterials.set(color, material);
    }
    return material;
  }

  // Скелет сборки: детали становятся полупрозрачными, а их рёбра рисуются одним
  // синим каркасом. Цветные рёбра обычного вида на это время прячем, чтобы
  // вместо отдельных деталей читался скелет всей модели.
  applyAssemblySkeleton(visible) {
    for (const material of this.assemblyMaterials.values()) {
      material.transparent = visible;
      material.opacity = visible ? 0.18 : 1;
      material.depthWrite = !visible;
      material.side = visible ? THREE.DoubleSide : THREE.FrontSide;
      material.needsUpdate = true;
    }
    for (const mesh of this.assemblyMeshes) {
      mesh.castShadow = !visible;
      mesh.receiveShadow = !visible;
      if (mesh.userData.lines) mesh.userData.lines.visible = !visible;
      if (visible) {
        if (!mesh.userData.skeletonLines && mesh.userData.edges) {
          mesh.userData.skeletonLines = new THREE.LineSegments(mesh.userData.edges, this.edgeMaterial);
          mesh.add(mesh.userData.skeletonLines);
        }
        if (mesh.userData.skeletonLines) mesh.userData.skeletonLines.visible = true;
      } else if (mesh.userData.skeletonLines) {
        mesh.userData.skeletonLines.visible = false;
      }
    }
    this.needsRender = true;
  }

  // Показать сборку: instances — [{ stl, x, y, z, rot, tilt, color, step }] в координатах модели
  // (z вверх): x, y, z — куда встаёт начало координат STL, мм; rot — поворот вокруг вертикали,
  // tilt — наклон вокруг оси X (градусы); color — hex-строка; step — номер шага, на котором
  // деталь появляется.
  setAssembly(instances) {
    this.clearAssembly();
    const group = new THREE.Group();
    const parts = new Map(); // stl → { geometry, edges }
    for (const inst of instances) {
      let part = parts.get(inst.stl);
      if (!part) {
        const geometry = toCreasedNormals(new STLLoader().parse(inst.stl), THREE.MathUtils.degToRad(30));
        geometry.rotateX(-Math.PI / 2);
        part = { geometry, edges: new THREE.EdgesGeometry(geometry, 20) };
        parts.set(inst.stl, part);
      }
      const color = inst.color || '#2f7de1';
      const mesh = new THREE.Mesh(part.geometry, this.assemblyMaterial(color));
      // STL: модель Z вверх; после поворота X→X, Y→−Z, Z→Y.
      mesh.position.set(inst.x, inst.z, -inst.y);
      // Сначала наклон вокруг X (деталь на ребро), затем поворот вокруг вертикали.
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = THREE.MathUtils.degToRad(inst.rot || 0);
      mesh.rotation.x = THREE.MathUtils.degToRad(inst.tilt || 0);
      const lines = new THREE.LineSegments(part.edges, this.assemblyLineMaterial(color)); // летит вместе с деталью
      mesh.add(lines);
      mesh.userData.lines = lines;
      mesh.userData.edges = part.edges;
      mesh.userData.target = mesh.position.clone();
      mesh.userData.rest = mesh.rotation.clone();
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;
      mesh.userData.step = inst.step;
      group.add(mesh);
      this.assemblyMeshes.push(mesh);
    }
    this.assemblyGroup = group;
    this.assemblyGeometries = [...parts.values()];
    this.scene.add(group);
    if (this.mesh) this.mesh.visible = false;
    this.clearEdges();
    const box = new THREE.Box3().setFromObject(group);
    const size = box.getSize(new THREE.Vector3());
    this.fitEnvironment(Math.max(size.x, size.y, size.z) / 2);
    this.userMoved = false;
    this.frame();
    this.applyAssemblySkeleton(this.skeletonVisible);
    this.needsRender = true;
    return this.assemblyMeshes.length;
  }

  clearAssembly() {
    if (this.assemblyGroup) {
      this.scene.remove(this.assemblyGroup);
      this.assemblyGroup = null;
    }
    for (const part of this.assemblyGeometries) {
      part.geometry.dispose();
      part.edges.dispose();
    }
    this.assemblyGeometries = [];
    this.assemblyMeshes = [];
    if (this.mesh) this.mesh.visible = true;
    this.needsRender = true;
  }

  // Убрать из вида текущую модель или сборку. Нужно при переключении вкладок:
  // старая модель не должна оставаться в 3D, пока строится новая.
  clearModel() {
    this.clearAssembly();
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    this.clearEdges();
    this.needsRender = true;
  }

  // Показать все детали с шагом <= step; новые «прилетают» из-за пределов модели.
  revealAssemblyStep(step) {
    const reduced = typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let changed = false;
    this.assemblyMeshes.forEach((mesh, index) => {
      if (mesh.userData.step > step || mesh.visible) return;
      const to = (mesh.userData.target || mesh.position).clone();
      const rest = mesh.userData.rest;
      mesh.visible = true;
      if (reduced) {
        mesh.position.copy(to);
        mesh.rotation.copy(rest);
        mesh.scale.setScalar(1);
        changed = true;
        return;
      }
      // Детерминированный разлёт: каждая деталь летит со своей стороны и высоты.
      const seed = (mesh.userData.step * 53 + index * 29) % 97;
      const angle = (seed / 97) * Math.PI * 2;
      const radius = 45 + (seed % 45);
      const from = new THREE.Vector3(
        to.x + Math.cos(angle) * radius,
        to.y + 90 + (seed % 70),
        to.z + Math.sin(angle) * radius,
      );
      const spinX = (seed % 2 ? 1 : -1) * 0.22;
      const spinY = ((seed % 5) - 2) * 0.28;
      mesh.position.copy(from);
      mesh.rotation.x = rest.x + spinX;
      mesh.rotation.y = rest.y + spinY;
      mesh.scale.setScalar(0.9);
      mesh.userData.fly = { from, to, rest, start: performance.now(), duration: 380 + (seed % 140), spinX, spinY };
      changed = true;
    });
    if (changed) this.needsRender = true;
  }

  // stl — ArrayBuffer бинарного STL. Возвращает { triangles }.
  setModel(stl) {
    this.clearAssembly();
    const geometry = toCreasedNormals(new STLLoader().parse(stl), THREE.MathUtils.degToRad(30));
    // В модели ось Z направлена вверх, а в three.js вверх — ось Y. Поворот на -90° вокруг X сохраняет
    // направление X (слева направо) и ставит передний край модели (y = 0) ближе к зрителю.
    geometry.rotateX(-Math.PI / 2);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    const center = box.getCenter(new THREE.Vector3());
    geometry.translate(-center.x, -box.min.y, -center.z); // низ модели лежит на «полу», центр — над началом координат
    geometry.computeBoundingBox();
    const triangles = geometry.attributes.position.count / 3;

    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.clearEdges();
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.castShadow = !this.skeletonVisible;
    this.mesh.receiveShadow = true;
    this.scene.add(this.mesh);
    if (this.skeletonVisible) this.buildEdges();

    const size = geometry.boundingBox.getSize(new THREE.Vector3());
    this.fitEnvironment(Math.max(size.x, size.y, size.z) / 2);
    if (!this.userMoved) this.frame();
    this.needsRender = true;
    return { triangles };
  }

  // «Вписать»: поставить камеру так, чтобы все 8 углов габаритного параллелепипеда модели были в кадре с полями ~8 %.
  frame() {
    const object = this.contentObject();
    if (!object) return;
    // Сбросить инерцию вращения: иначе камера «уплывёт» сразу после перестановки.
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = true;

    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    this.controls.target.copy(center);
    // Подбор расстояния: размер проекции почти обратно пропорционален расстоянию до цели,
    // поэтому двух-трёх итераций хватает, чтобы самые выступающие углы заняли 1/1.08 кадра.
    let distance = Math.max(size.x, size.y, size.z);
    const point = new THREE.Vector3();
    for (let iteration = 0; iteration < 4; iteration++) {
      this.applyCamera(distance, center);
      let extent = 0;
      for (const x of [box.min.x, box.max.x]) {
        for (const y of [box.min.y, box.max.y]) {
          for (const z of [box.min.z, box.max.z]) {
            point.set(x, y, z).project(this.camera);
            extent = Math.max(extent, Math.abs(point.x), Math.abs(point.y));
          }
        }
      }
      if (!Number.isFinite(extent) || extent < 1e-6) break;
      distance *= extent * 1.08;
    }
    this.applyCamera(distance, center);
    this.controls.update();
    this.userMoved = false;
    this.needsRender = true;
  }

  // Ставит камеру на расстояние distance от точки center и синхронно обновляет её матрицы
  // (без этого project() считал бы проекцию по устаревшей ориентации камеры — так первая модель получалась крошечной).
  applyCamera(distance, center) {
    // «Вписать» всегда возвращает нормальную ориентацию: после вида сверху/снизу
    // камера могла остаться с повёрнутым up, и модель выглядела бы заваленной.
    this.camera.up.set(0, 1, 0);
    this.camera.position.copy(center).addScaledVector(VIEW_DIRECTION, distance);
    this.camera.lookAt(center);
    this.camera.near = Math.max(distance / 500, 0.5);
    this.camera.far = distance * 40;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
  }

  // Масштаб «пола», сетки и камеры тени под размер модели (radius — половина наибольшей стороны, мм).
  fitEnvironment(radius) {
    const extent = this.gridPitch * Math.max(3, Math.ceil(radius / this.gridPitch) * 3); // размер «пола» от края до края
    this.ground.scale.set(extent, extent, 1);
    this.ground.position.y = -0.03;
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      this.grid.material.dispose();
    }
    this.grid = new THREE.GridHelper(extent, Math.round(extent / this.gridPitch), 0xaab4c2, 0xd0d6de);
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.8;
    this.grid.position.y = -0.01;
    this.grid.visible = this.gridVisible;
    this.scene.add(this.grid);

    const object = this.contentObject();
    const center = object ? new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()) : new THREE.Vector3();
    this.sun.position.copy(center).addScaledVector(new THREE.Vector3(0.6, 1.4, 0.9), radius * 4);
    this.sun.target.position.copy(center);
    const shadowCamera = this.sun.shadow.camera;
    shadowCamera.left = -radius * 2.2;
    shadowCamera.right = radius * 2.2;
    shadowCamera.top = radius * 2.2;
    shadowCamera.bottom = -radius * 2.2;
    shadowCamera.near = radius * 0.5;
    shadowCamera.far = radius * 10;
    shadowCamera.updateProjectionMatrix();
  }

  // «Скелет»: полупрозрачный корпус плюс рёбра — грани между поверхностями,
  // угол между которыми больше 20°. Так видны внутренние рёбра, полости и посадки,
  // а треугольники STL не засоряют картинку.
  clearEdges() {
    if (!this.edges) return;
    this.scene.remove(this.edges);
    this.edges.geometry.dispose();
    this.edges = null;
  }

  buildEdges() {
    if (!this.mesh) return;
    this.clearEdges();
    const geometry = new THREE.EdgesGeometry(this.mesh.geometry, 20);
    this.edges = new THREE.LineSegments(geometry, this.edgeMaterial);
    this.edges.visible = this.skeletonVisible;
    this.scene.add(this.edges);
  }

  setSkeleton(visible) {
    this.skeletonVisible = !!visible;
    // У сборки свои материалы и рёбра. Скрытую одиночную модель (раскладку набора
    // на столе) в этом режиме не трогаем — иначе её линии проступают вокруг сборки.
    if (this.assemblyMeshes.length) {
      this.applyAssemblySkeleton(this.skeletonVisible);
      this.needsRender = true;
      return this.skeletonVisible;
    }
    if (this.skeletonVisible) {
      // Полупрозрачный корпус: форма читается, а внутренние рёбра и полости просвечивают.
      this.material.transparent = true;
      this.material.opacity = 0.18;
      this.material.depthWrite = false;
      this.material.side = THREE.DoubleSide;
      this.material.needsUpdate = true;
      if (this.mesh) this.mesh.castShadow = false;
      if (!this.edges) this.buildEdges();
      if (this.edges) this.edges.visible = true;
    } else {
      this.material.transparent = false;
      this.material.opacity = 1;
      this.material.depthWrite = true;
      this.material.side = THREE.FrontSide;
      this.material.needsUpdate = true;
      if (this.mesh) this.mesh.castShadow = true;
      if (this.edges) this.edges.visible = false;
    }
    this.needsRender = true;
    return this.skeletonVisible;
  }

  toggleSkeleton() {
    return this.setSkeleton(!this.skeletonVisible);
  }

  // Цвет модели: hex-строка вида '#f7d6a9' или '#rrggbb'; без аргумента — цвет блоков по умолчанию.
  setBodyColor(color) {
    this.material.color.set(color || '#2f7de1');
    this.needsRender = true;
  }

  // Показать/скрыть сетку «пола» (у ж/д она не привязана к шагу детали).
  setGridVisible(visible) {
    this.gridVisible = !!visible;
    if (this.grid) this.grid.visible = this.gridVisible;
    this.needsRender = true;
  }

  // Шаг сетки «пола» под модель (у блоков 31,5 мм, у Lego 8 мм); перестраивает сетку.
  setGridPitch(pitch) {
    if (!pitch || pitch <= 0 || pitch === this.gridPitch) return;
    this.gridPitch = pitch;
    const object = this.contentObject();
    if (object) {
      const size = new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3());
      this.fitEnvironment(Math.max(size.x, size.y, size.z) / 2);
    }
    this.needsRender = true;
  }

  // Пресеты камеры: изометрия, вид сверху, вид сбоку, вид снизу. Расстояние до цели сохраняется.
  setView(name) {
    const preset = {
      iso:    { dir: VIEW_DIRECTION, up: new THREE.Vector3(0, 1, 0) },
      top:    { dir: new THREE.Vector3(0, 1, 0.0001).normalize(), up: new THREE.Vector3(0, 0, -1) },
      front:  { dir: new THREE.Vector3(0, 0.18, 1).normalize(), up: new THREE.Vector3(0, 1, 0) },
      // Снизу: +X остаётся справа, передний край детали — сверху (как на проекции снизу).
      bottom: { dir: new THREE.Vector3(0, -1, 0.0001).normalize(), up: new THREE.Vector3(0, 0, 1) },
    }[name];
    if (!preset || !this.contentObject()) return;
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = true;
    const target = this.controls.target.clone();
    const distance = Math.max(this.camera.position.distanceTo(target), 10);
    this.camera.up.copy(preset.up);
    this.camera.position.copy(target).addScaledVector(preset.dir, distance);
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    this.controls.update();
    this.userMoved = true; // пользователь выбрал ракурс — не пере-кадрировать при следующем построении
    this.needsRender = true;
  }

  dispose() {
    cancelAnimationFrame(this.animationId);
    this.resizeObserver.disconnect();
    this.clearAssembly();
    this.clearEdges();
    for (const material of this.assemblyMaterials.values()) material.dispose();
    for (const material of this.assemblyLineMaterials.values()) material.dispose();
    this.assemblyMaterials.clear();
    this.assemblyLineMaterials.clear();
    this.edgeMaterial.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
