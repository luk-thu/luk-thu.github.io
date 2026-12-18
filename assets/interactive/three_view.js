/* Depth-resolved 3D column chart (Three.js r128, CSS2D axis labels).
 * Interaction: left-drag pan, wheel zoom, middle+left rotate, click column for side panel.
 */
(function () {
  "use strict";

  var H = 120;                 // maximum column height in map units
  var GRID = 4;                // 4 degree x 4 degree cells
  var COLORS = [0xEFC94C, 0xE8823A, 0xB93A32];
  var COLORS_CSS = ["#EFC94C", "#E8823A", "#B93A32"];
  var MAX_DEPTH = 7300;
  var WINDOW_HALF = 50;

  var container, renderer, labelRenderer, scene, camera;
  var mapMesh, axisGroup, columnGroup;
  var boxGeo, materials;
  var currentForm = null, currentCells = [];
  var ready = false;
  var statusEl, legendEl, sidePanel, sideBody, sideClose;
  var raycaster, mouse;
  var resizeObserver;
  var lastZmax = -1, lastUnit = "";

  // orbit view state (Z-up)
  var target, radius, theta, phi;
  var DEFAULT_TARGET, DEFAULT_POS;

  // selection state
  var selectionHelper = null, selectionLine = null, selectionMarker = null;
  var selectedBox = null;

  // mouse drag state
  var dragMode = null;       // "pan" | "rotate" | null
  var leftDown = false, middleDown = false;
  var lastX = 0, lastY = 0, downX = 0, downY = 0, moved = 0;

  // touch state
  var touchPointers = {};
  var touchMode = null;      // "rotate" | "pinch"
  var pinchDist = 0, pinchMid = null;
  var lastPickTime = 0;

  var SIDE_PLACEHOLDER =
    '<div class="side-kicker">选中网格</div>' +
    '<div class="side-empty">点击任意方柱，查看该 4° 网格的航次、站点、经纬度、深度和浓度；' +
    '虚线会连到 Z 轴对应的平均值。</div>';

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function init() {
    container = $("three-canvas");
    statusEl = $("three-status");
    legendEl = $("three-legend");
    sidePanel = $("three-side");
    sideBody = $("three-side-body");
    sideClose = $("three-side-close");
    if (!container || !window.THREE || !THREE.CSS2DRenderer) {
      setStatus("Three.js 未加载，无法显示三维图");
      return false;
    }
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch (e) {
      setStatus("当前浏览器无法初始化 WebGL");
      return false;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0xf7f8fa, 1);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.domElement.style.position = "absolute";
    renderer.domElement.style.top = "0";
    renderer.domElement.style.left = "0";
    container.appendChild(renderer.domElement);

    labelRenderer = new THREE.CSS2DRenderer();
    labelRenderer.domElement.style.position = "absolute";
    labelRenderer.domElement.style.top = "0";
    labelRenderer.domElement.style.left = "0";
    labelRenderer.domElement.style.pointerEvents = "none";
    labelRenderer.domElement.style.zIndex = "2";
    container.appendChild(labelRenderer.domElement);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(40, 1, 1, 5000);
    camera.up.set(0, 0, 1);
    DEFAULT_TARGET = new THREE.Vector3(0, 0, 35);
    DEFAULT_POS = new THREE.Vector3(215, -265, 295);
    target = DEFAULT_TARGET.clone();
    camera.position.copy(DEFAULT_POS);
    readView();
    applyView();

    scene.add(new THREE.HemisphereLight(0xffffff, 0x8796a2, 0.95));
    var dir = new THREE.DirectionalLight(0xffffff, 0.55);
    dir.position.set(260, -360, 520);
    scene.add(dir);

    var tex = new THREE.TextureLoader().load("/assets/interactive/bathymetry.jpg");
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.encoding = THREE.sRGBEncoding;
    var mapMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
    mapMesh = new THREE.Mesh(new THREE.PlaneGeometry(360, 180), mapMat);
    mapMesh.position.z = -0.2;
    scene.add(mapMesh);

    boxGeo = new THREE.BoxGeometry(GRID * 0.85, GRID * 0.85, 1);
    materials = COLORS.map(function (c) {
      return new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.12 });
    });

    axisGroup = new THREE.Group();
    columnGroup = new THREE.Group();
    scene.add(axisGroup);
    scene.add(columnGroup);

    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2(-999, -999);

    bindControls();

    var reset = $("reset-view");
    if (reset) reset.addEventListener("click", resetView);
    if (sideClose) sideClose.addEventListener("click", function () { clearSelection(true); });
    if (sideBody) sideBody.innerHTML = SIDE_PLACEHOLDER;

    if (window.ResizeObserver) {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
    } else {
      window.addEventListener("resize", resize);
    }
    resize();
    ready = true;
    animate();
    setStatus("按住左键平移 · 滚轮缩放 · 按住 Ctrl 同时左键旋转");
    return true;
  }

  // ------------------------------------------------------------------ view
  function readView() {
    var off = camera.position.clone().sub(target);
    radius = Math.max(off.length(), 1);
    theta = Math.atan2(off.y, off.x);
    phi = Math.acos(clamp(off.z / radius, -1, 1));
  }

  function applyView() {
    if (!(radius > 0)) return;
    var sinPhi = Math.sin(phi);
    camera.position.set(
      target.x + radius * sinPhi * Math.cos(theta),
      target.y + radius * sinPhi * Math.sin(theta),
      target.z + radius * Math.cos(phi)
    );
    camera.up.set(0, 0, 1);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }

  function resetView() {
    target.copy(DEFAULT_TARGET);
    camera.position.copy(DEFAULT_POS);
    readView();
    applyView();
    updateCursor();
  }

  function rotateBy(dx, dy) {
    theta -= dx * 0.006;
    phi -= dy * 0.006;
    phi = clamp(phi, 0.18, 1.45);
    applyView();
  }

  function panBy(dx, dy) {
    if (!dx && !dy) return;
    var h = container.clientHeight || 1;
    var scale = 2 * radius * Math.tan(camera.fov * Math.PI / 360) / h;
    var right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    var up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    var delta = right.multiplyScalar(-dx * scale).add(up.multiplyScalar(dy * scale));
    target.add(delta);
    target.x = clamp(target.x, -260, 260);
    target.y = clamp(target.y, -180, 180);
    target.z = clamp(target.z, -20, 200);
    applyView();
  }

  function zoomBy(deltaY) {
    radius = clamp(radius * Math.exp(deltaY * 0.0012), 120, 1100);
    applyView();
  }

  function resetCamera() {
    target.copy(DEFAULT_TARGET);
    camera.position.copy(DEFAULT_POS);
    readView();
    applyView();
  }

  // ------------------------------------------------------------------ controls
  function bindControls() {
    var el = renderer.domElement;
    el.style.touchAction = "none";
    el.style.cursor = "grab";
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerCancel);
    el.addEventListener("pointerleave", onPointerLeave);
    el.addEventListener("click", onCanvasClick);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    el.addEventListener("mousedown", function (e) { if (e.button === 1) e.preventDefault(); });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
  }

  function onPointerDown(e) {
    if (!ready) return;
    if (e.pointerType === "touch") {
      e.preventDefault();
      touchPointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) {}
      var ids = Object.keys(touchPointers);
      if (ids.length === 1) {
        touchMode = "rotate";
        lastX = e.clientX;
        lastY = e.clientY;
      } else {
        touchMode = "pinch";
        pinchDist = 0;
        updatePinch();
      }
      return;
    }
    if (e.button === 0) {
      leftDown = true;
      downX = e.clientX;
      downY = e.clientY;
      moved = 0;
      dragMode = e.ctrlKey ? "rotate" : "pan";
      lastX = e.clientX;
      lastY = e.clientY;
      try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) {}
      if (e.ctrlKey) e.preventDefault();
      updateCursor();
    } else if (e.button === 1) {
      // Middle button is reserved for browser scrolling and no longer rotates.
      e.preventDefault();
    }
  }

  function onPointerMove(e) {
    if (!ready) return;
    if (e.pointerType === "touch") {
      if (!touchPointers[e.pointerId]) return;
      touchPointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(touchPointers);
      if (ids.length === 1) {
        var dx = e.clientX - lastX;
        var dy = e.clientY - lastY;
        rotateBy(dx, dy);
        lastX = e.clientX;
        lastY = e.clientY;
      } else {
        updatePinch();
      }
      e.preventDefault();
      return;
    }
    if (dragMode) {
      if (leftDown) {
        var want = e.ctrlKey ? "rotate" : "pan";
        if (want !== dragMode) {
          dragMode = want;
          lastX = e.clientX;
          lastY = e.clientY;
        }
      }
      var mdx = e.clientX - lastX;
      var mdy = e.clientY - lastY;
      if (dragMode === "pan") panBy(mdx, mdy);
      else rotateBy(mdx, mdy);
      moved += Math.abs(mdx) + Math.abs(mdy);
      lastX = e.clientX;
      lastY = e.clientY;
      return;
    }
    updateHover(e);
  }

  function onPointerUp(e) {
    if (e.pointerType === "touch") {
      delete touchPointers[e.pointerId];
      var ids = Object.keys(touchPointers);
      if (!ids.length) {
        touchMode = null;
      } else if (ids.length === 1) {
        touchMode = "rotate";
        lastX = touchPointers[ids[0]].x;
        lastY = touchPointers[ids[0]].y;
      } else {
        touchMode = "pinch";
        pinchDist = 0;
        updatePinch();
      }
      return;
    }
    if (e.pointerType !== "mouse") return;
    if (!leftDown) return;
    if (e.button === 0) {
      var wasLeft = leftDown;
      leftDown = false;
      if (wasLeft && dragMode === "pan" && moved < 8) {
        lastPickTime = Date.now();
        handleClick(e);
      }
      dragMode = null;
    }
    if (!dragMode) updateHover(e);
  }

  function onPointerCancel(e) {
    if (e.pointerType === "touch") {
      delete touchPointers[e.pointerId];
      touchMode = Object.keys(touchPointers).length ? "rotate" : null;
      return;
    }
    leftDown = false;
    middleDown = false;
    dragMode = null;
    updateCursor();
  }

  function onPointerLeave() {
    if (!dragMode) updateCursor();
  }

  function onWheel(e) {
    e.preventDefault();
    zoomBy(e.deltaY);
  }

  function updatePinch() {
    var ids = Object.keys(touchPointers);
    if (ids.length < 2) return;
    var a = touchPointers[ids[0]];
    var b = touchPointers[ids[1]];
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (pinchDist > 0 && dist > 0) {
      radius = clamp(radius * (pinchDist / dist), 120, 1100);
      panBy(mid.x - pinchMid.x, mid.y - pinchMid.y);
    }
    pinchDist = dist;
    pinchMid = mid;
  }

  function updateCursor() {
    if (!renderer) return;
    var c = dragMode === "pan" ? "grabbing" : (dragMode === "rotate" ? "move" : "grab");
    if (!dragMode && raycaster) {
      // Hover cursor is handled on pointermove; keep a neutral fallback here.
    }
    renderer.domElement.style.cursor = c;
  }

  function updateHover(e) {
    if (!renderer) return;
    var hit = pickAt(e.clientX, e.clientY);
    renderer.domElement.style.cursor = dragMode === "pan" ? "grabbing" :
      (dragMode === "rotate" ? "move" : (hit ? "pointer" : "grab"));
  }

  function pickAt(clientX, clientY) {
    var rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    var hits = raycaster.intersectObjects(columnGroup.children, false);
    return hits.length ? hits[0].object : null;
  }

  function handleClick(e) {
    var box = pickAt(e.clientX, e.clientY);
    if (box) selectColumn(box);
    else clearSelection(true);
  }

  function onCanvasClick(e) {
    // Native click fallback: guarantees selection even if pointerup is consumed
    // by browser gestures; pointerup selection remains the primary path.
    if (e.ctrlKey) return;
    if (Date.now() - lastPickTime < 400) return;
    if (moved > 8) return;
    handleClick(e);
  }

  // ------------------------------------------------------------------ scene
  function resize() {
    if (!renderer) return;
    var w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    labelRenderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function animate() {
    requestAnimationFrame(animate);
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  }

  function setStatus(t) {
    if (statusEl) statusEl.textContent = t;
  }

  function setLegend(form) {
    if (!legendEl || !form) return;
    var title = (form.dissolved ? "溶解态 " : "") + form.label + " 浓度";
    var html = '<div class="lg-title">' + title + "</div>" +
      '<div class="lg-unit">' + form.unit + "</div>";
    for (var i = 0; i < 3; i++) {
      html += '<div class="lg-row"><span style="background:' + COLORS_CSS[i] +
        '"></span>' + form.labels[i] + " – " + form.labels[i + 1] + "</div>";
    }
    legendEl.innerHTML = html;
  }

  function niceTicks(max, count) {
    if (!(max > 0)) return [0];
    var raw = max / count;
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / mag;
    var step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
    var out = [];
    for (var v = 0; v <= max + step * 0.001; v += step) out.push(v);
    return out;
  }

  function fmtValue(v) {
    if (v === 0) return "0";
    var a = Math.abs(v);
    if (a >= 10000 || a < 0.01) {
      var parts = v.toExponential(1).split("e");
      var mant = parts[0].replace(/\.0$/, "");
      return mant + "×10<sup>" + parseInt(parts[1], 10) + "</sup>";
    }
    if (a >= 100) return String(Math.round(v));
    if (a >= 10) return v.toFixed(1).replace(/\.0$/, "");
    if (a >= 1) return v.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
    return v.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  }

  function fmtDepth(v) {
    return Number(v).toFixed(1).replace(/\.0$/, "");
  }

  function addLine(points, opacity) {
    var geo = new THREE.BufferGeometry().setFromPoints(points.map(function (p) {
      return new THREE.Vector3(p[0], p[1], p[2]);
    }));
    var mat = new THREE.LineBasicMaterial({ color: 0x5b6b76, transparent: true, opacity: opacity || 0.5 });
    axisGroup.add(new THREE.Line(geo, mat));
  }

  function addAxisLabel(text, x, y, z, cls, offX, offY) {
    var div = document.createElement("div");
    div.className = cls || "axis-label";
    var span = document.createElement("span");
    span.className = "axis-text";
    span.innerHTML = text;
    if (offX || offY) {
      span.style.transform = "translate(" + (offX || 0) + "px," + (offY || 0) + "px)";
    }
    div.appendChild(span);
    var obj = new THREE.CSS2DObject(div);
    obj.position.set(x, y, z);
    axisGroup.add(obj);
    return obj;
  }

  function clearChildren(g) {
    while (g.children.length) g.remove(g.children[0]);
  }

  function clearGroup(g) {
    for (var i = g.children.length - 1; i >= 0; i--) {
      var c = g.children[i];
      if (c.element && c.element.parentNode) c.element.parentNode.removeChild(c.element);
      if (c.geometry) c.geometry.dispose();
      if (c.material) c.material.dispose();
      g.remove(c);
    }
  }

  function buildAxes(zmax, unit) {
    clearGroup(axisGroup);
    addLine([[-180, -90, 0], [180, -90, 0], [180, 90, 0], [-180, 90, 0], [-180, -90, 0]], 0.45);

    // All X/Y/Z numeric scales, tick marks and 经度/纬度 titles are removed.
    // Only the axis frame + vertical Z reference line remain for orientation.
    addLine([[-180, 90, 0], [-180, 90, H]], 0.55);
  }

  function gridCells(points) {
    var cells = {};
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      var ix = Math.floor((p[0] + 180) / GRID);
      var iy = Math.floor((p[1] + 90) / GRID);
      if (ix < 0) ix = 0;
      if (ix > 360 / GRID - 1) ix = 360 / GRID - 1;
      if (iy < 0) iy = 0;
      if (iy > 180 / GRID - 1) iy = 180 / GRID - 1;
      var key = ix + "_" + iy;
      if (!cells[key]) {
        cells[key] = {
          lon: -180 + ix * GRID + GRID / 2,
          lat: -90 + iy * GRID + GRID / 2,
          sum: 0, n: 0, obs: []
        };
      }
      cells[key].sum += p[2];
      cells[key].n += 1;
      cells[key].obs.push({
        cruise: p[4] || "",
        station: p[5] || "",
        lng: p[0],
        lat: p[1],
        depth: p[3],
        conc: p[2]
      });
    }
    var out = [];
    for (var k in cells) {
      var c = cells[k];
      c.v = c.sum / c.n;
      out.push(c);
    }
    return out;
  }

  function clearSelectionVisuals() {
    if (selectionHelper) {
      scene.remove(selectionHelper);
      if (selectionHelper.geometry) selectionHelper.geometry.dispose();
      if (selectionHelper.material) selectionHelper.material.dispose();
      selectionHelper = null;
    }
    if (selectionLine) {
      scene.remove(selectionLine);
      if (selectionLine.geometry) selectionLine.geometry.dispose();
      if (selectionLine.material) selectionLine.material.dispose();
      selectionLine = null;
    }
    if (selectionMarker) {
      scene.remove(selectionMarker);
      if (selectionMarker.geometry) selectionMarker.geometry.dispose();
      if (selectionMarker.material) selectionMarker.material.dispose();
      selectionMarker = null;
    }
    selectedBox = null;
  }

  function clearSelection(closePanel) {
    clearSelectionVisuals();
    if (closePanel !== false) {
      if (sidePanel) {
        sidePanel.classList.remove("open");
        sidePanel.setAttribute("aria-hidden", "true");
      }
      if (sideBody) sideBody.innerHTML = SIDE_PLACEHOLDER;
    }
  }

  function selectColumn(box) {
    clearSelectionVisuals();
    selectedBox = box;

    var helper = new THREE.BoxHelper(box, 0x1f2d36);
    helper.update();
    if (helper.material) {
      helper.material.depthTest = false;
      helper.material.transparent = true;
      helper.material.opacity = 0.95;
    }
    helper.renderOrder = 8;
    scene.add(helper);
    selectionHelper = helper;

    var h = box.scale.z;
    var start = new THREE.Vector3(box.position.x, box.position.y, h + 0.25);
    var end = new THREE.Vector3(-180, 90, h);
    var geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    var mat = new THREE.LineDashedMaterial({
      color: 0x22313a, dashSize: 5, gapSize: 3,
      transparent: true, opacity: 0.9, depthTest: false
    });
    var line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    line.renderOrder = 9;
    scene.add(line);
    selectionLine = line;

    var marker = new THREE.Mesh(
      new THREE.SphereGeometry(1.6, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x22313a, depthTest: false })
    );
    marker.position.set(-180, 90, h);
    marker.renderOrder = 10;
    scene.add(marker);
    selectionMarker = marker;

    openSide(box.userData);
  }

  function openSide(data) {
    if (!sideBody || !data) return;
    var unit = data.unit || "";
    var lo = Math.max(0, data.depth - WINDOW_HALF);
    var hi = Math.min(MAX_DEPTH, data.depth + WINDOW_HALF);
    var obs = (data.obs || []).slice().sort(function (a, b) {
      return (a.depth - b.depth) || (b.conc - a.conc);
    });
    var cards = obs.map(function (o) {
      return '<div class="obs-card">' +
        '<div class="obs-head"><b>' + esc(o.cruise || "—") + '</b><span>站点 ' + esc(o.station || "—") + '</span></div>' +
        '<div class="obs-line">经度 ' + Number(o.lng).toFixed(3) + '° · 纬度 ' + Number(o.lat).toFixed(3) + '°</div>' +
        '<div class="obs-line">深度 ' + fmtDepth(o.depth) + ' m · 浓度 ' + fmtValue(o.conc) + ' ' + esc(unit) + '</div>' +
        '</div>';
    }).join("");

    sideBody.innerHTML =
      '<div class="side-kicker">选中方柱 · 4°×4° 网格 · ' + esc(data.label) + '</div>' +
      '<h3 class="side-title">' + Number(data.lon).toFixed(1) + '°, ' + Number(data.lat).toFixed(1) + '°</h3>' +
      '<div class="side-stats">' +
        '<div class="side-stat"><span>网格平均</span><b>' + fmtValue(data.v) + '</b><i>' + esc(unit) + '</i></div>' +
        '<div class="side-stat"><span>观测数</span><b>' + data.n + '</b><i>条</i></div>' +
        '<div class="side-stat"><span>深度窗口</span><b>' + lo + '–' + hi + '</b><i>m</i></div>' +
      '</div>' +
      '<div class="side-section">格内观测（按深度从浅到深）</div>' +
      (cards || '<div class="side-empty">该网格没有观测</div>') +
      '<div class="side-foot">虚线指向 Z 轴上的网格平均值；柱高按 √浓度缩放。' +
      '同一网格可能包含多个航次/站位的观测，逐条列出。</div>';

    if (sidePanel) {
      sidePanel.classList.add("open");
      sidePanel.setAttribute("aria-hidden", "false");
    }
    sideBody.scrollTop = 0;
  }

  function update(data, form, depth) {
    if (!ready || !data || !form) return;
    currentForm = form;
    setLegend(form);
    clearSelection(true);

    var lo = Math.max(0, depth - WINDOW_HALF);
    var hi = Math.min(MAX_DEPTH, depth + WINDOW_HALF);
    var pts = data.filter(function (p) { return p[3] >= lo && p[3] <= hi; });
    var cells = gridCells(pts);
    currentCells = cells;

    var zmax = Math.max(form.breaks[3] || 0, 1e-9);
    var unit = form.unit;

    clearChildren(columnGroup);

    cells.forEach(function (c) {
      var h = Math.sqrt(Math.max(c.v, 0) / zmax) * H;
      if (!(h > 0.3)) h = 0.3;
      var cls = c.v <= form.breaks[1] ? 0 : (c.v <= form.breaks[2] ? 1 : 2);
      var box = new THREE.Mesh(boxGeo, materials[cls]);
      box.scale.z = h;
      box.position.set(c.lon, c.lat, h / 2);
      box.userData = {
        label: form.label, unit: unit, lon: c.lon, lat: c.lat,
        v: c.v, n: c.n, depth: depth, cls: cls, obs: c.obs
      };
      columnGroup.add(box);
    });

    if (zmax !== lastZmax || unit !== lastUnit) {
      buildAxes(zmax, unit);
      lastZmax = zmax;
      lastUnit = unit;
    }
    setStatus("4° 网格 · " + cells.length + " 个柱 · 深度 " + depth +
      " m · 柱高按 √浓度 · 点击方柱查看航次/站点");
  }

  window.Column3D = {
    init: init,
    update: update,
    setLegend: setLegend,
    setStatus: setStatus,
    resetView: resetView,
    clearSelection: clearSelection
  };})();
