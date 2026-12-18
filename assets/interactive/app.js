/* Interactive depth point map + PDF selector for element_distribution.md */
(function () {
  "use strict";

  var PDF_DATA = {
    "Al (铝)": "Al_dot_graph2.pdf",
    "Ba (钡)": "Ba_dot_graph2.pdf",
    "Cd (镉)": "Cd_dot_graph2.pdf",
    "Ce (铈)": "Ce_dot_graph2.pdf",
    "Co (钴)": "Co_dot_graph2.pdf",
    "Cr (铬)": "Cr_dot_graph2.pdf",
    "Cs (铯)": "Cs_dot_graph2.pdf",
    "Cu (铜)": "Cu_dot_graph2.pdf",
    "Dy (镝)": "Dy_dot_graph2.pdf",
    "Er (铒)": "Er_dot_graph2.pdf",
    "Eu (铕)": "Eu_dot_graph2.pdf",
    "Fe (铁)": "Fe_dot_graph2.pdf",
    "Ga (镓)": "Ga_dot_graph2.pdf",
    "Gd (钆)": "Gd_dot_graph2.pdf",
    "Hf (铪)": "Hf_dot_graph2.pdf",
    "Hg (汞)": "Hg_dot_graph2.pdf",
    "Ho (钬)": "Ho_dot_graph2.pdf",
    "La (镧)": "La_dot_graph2.pdf",
    "Lu (镥)": "Lu_dot_graph2.pdf",
    "Mn (锰)": "Mn_dot_graph2.pdf",
    "Mo (钼)": "Mo_dot_graph2.pdf",
    "Nb (铌)": "Nb_dot_graph2.pdf",
    "Nd (钕)": "Nd_dot_graph2.pdf",
    "Ni (镍)": "Ni_dot_graph2.pdf",
    "Np (镎)": "Np_dot_graph2.pdf",
    "Pb (铅)": "Pb_dot_graph2.pdf",
    "Pr (镨)": "Pr_dot_graph2.pdf",
    "Pu (钚)": "Pu_dot_graph2.pdf",
    "Sm (钐)": "Sm_dot_graph2.pdf",
    "Sr (锶)": "Sr_dot_graph2.pdf",
    "Tb (铽)": "Tb_dot_graph2.pdf",
    "Ti (钛)": "Ti_dot_graph2.pdf",
    "Tm (铥)": "Tm_dot_graph2.pdf",
    "U (铀)": "U_dot_graph2.pdf",
    "V (钒)": "V_dot_graph2.pdf",
    "Y (钇)": "Y_dot_graph2.pdf",
    "Yb (镱)": "Yb_dot_graph2.pdf",
    "Zn (锌)": "Zn_dot_graph2.pdf"
  };

  var GRADE_INFO = {
    A: { title: "A 级 · 可定量估算", desc: "多航次互校、标准物质控制，误差 <10%。" },
    B: { title: "B 级 · 建议按区间使用", desc: "单航次或来源基本一致，误差 10%–30%。" },
    C: { title: "C 级 · 仅作量级参考", desc: "数据稀少、方法差异大，误差 >50%。" }
  };

  var COLORS = ["#EFC94C", "#E8823A", "#B93A32"];
  var WINDOW_HALF = 50;
  var MAX_DEPTH = 7300;
  var DEPTH_CHOICES = [0, 50, 100, 150, 200, 300, 400, 500, 600, 800, 1000,
    1200, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 5500, 6000, 6500, 7000, 7300];

  var META = null, MAP = null, POINTS = null, LEGEND = null, RENDERER = null;
  var currentElement = null, currentFormId = null, currentData = null;
  var cache = {}, playTimer = null, renderTimer = null, loadToken = 0;

  function $(id) { return document.getElementById(id); }

  function boot() {
    fetch("/assets/interactive/meta.json", { cache: "no-cache" })
      .then(function (r) { return r.json(); })
      .then(function (meta) {
        META = meta;
        buildElementSelect();
        buildDepthSelects();
        initMap();
        if (window.Column3D) {
          window.Column3D.init();
        } else {
          var threeStatus = $("three-status");
          if (threeStatus) threeStatus.textContent = "三维库未加载，无法显示三维图";
        }
        bindEvents();
        var params = new URLSearchParams(window.location.search);
        var key = elementKeyFromParam(params.get("element")) || META.elements[0].key;
        var depth = clamp(parseInt(params.get("depth") || "1000", 10), 0, MAX_DEPTH);
        selectElement(key, params.get("form"), depth, false);
      })
      .catch(function (err) {
        console.error(err);
        $("map-status").textContent = "交互数据加载失败，请检查 /assets/interactive/meta.json。";
      });
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function elementKeyFromParam(p) {
    if (!p) return null;
    if (META.elements.some(function (e) { return e.key === p; })) return p;
    var e = META.elements.find(function (x) { return x.symbol === p; });
    return e ? e.key : null;
  }

  function buildElementSelect() {
    var sel = $("metal-select");
    sel.innerHTML = "";
    META.elements.forEach(function (el) {
      var o = document.createElement("option");
      o.value = el.key;
      o.textContent = el.key;
      sel.appendChild(o);
    });
  }

  function initMap() {
    MAP = L.map("depth-map", {
      crs: L.CRS.EPSG4326,
      center: [0, 0],
      zoom: 2,
      minZoom: 1,
      maxZoom: 4,
      zoomSnap: 0,
      zoomDelta: 0.25,
      maxBounds: [[-90, -180], [90, 180]],
      maxBoundsViscosity: 1,
      worldCopyJump: false,
      attributionControl: true
    });

    [["bathyPane", 200], ["ridgePane", 210], ["landPane", 220], ["pointPane", 300]]
      .forEach(function (p) {
        var pane = MAP.createPane(p[0]);
        pane.style.zIndex = p[1];
        if (p[0] !== "pointPane") pane.style.pointerEvents = "none";
      });

    L.imageOverlay("/assets/interactive/bathymetry.jpg", [[-90, -180], [90, 180]], {
      pane: "bathyPane", opacity: 1, interactive: false
    }).addTo(MAP);

    fetch("/assets/interactive/plates.geojson")
      .then(function (r) { return r.json(); })
      .then(function (g) {
        L.geoJSON(g, {
          pane: "ridgePane", interactive: false,
          style: { color: "#55697A", weight: 0.8, opacity: 0.5, dashArray: "3,4", fill: false }
        }).addTo(MAP);
      });

    fetch("/assets/interactive/land.geojson")
      .then(function (r) { return r.json(); })
      .then(function (g) {
        L.geoJSON(g, {
          pane: "landPane", interactive: false,
          style: { color: "#7F929D", weight: 0.5, opacity: 1, fillColor: "#F7F8F9", fillOpacity: 1 }
        }).addTo(MAP);
      });

    RENDERER = L.canvas({ pane: "pointPane", padding: 0.4 });
    POINTS = L.layerGroup().addTo(MAP);

    LEGEND = L.control({ position: "topright" });
    LEGEND.onAdd = function () {
      var div = L.DomUtil.create("div", "map-legend");
      this._div = div;
      return div;
    };
    LEGEND.addTo(MAP);

    MAP.attributionControl.addAttribution("GEBCO Compilation Group | Natural Earth | PB2002");
    L.control.scale({ imperial: false, position: "bottomleft" }).addTo(MAP);
    MAP.fitBounds([[-90, -180], [90, 180]]);
    setTimeout(function () { MAP.invalidateSize(); }, 200);
  }

  function bindEvents() {
    $("metal-select").addEventListener("change", function () {
      selectElement(this.value, null, parseInt($("depth-slider").value, 10), true);
    });

    $("form-select").addEventListener("change", function () {
      currentFormId = this.value;
      loadAndRender();
      updateUrlState();
    });

    $("depth-slider").addEventListener("input", function () {
      updateDepthReadout();
      clearTimeout(renderTimer);
      renderTimer = setTimeout(function () {
        render();
        updateUrlState();
      }, 60);
    });

    ["depth-select", "three-depth-select"].forEach(function (id) {
      var sel = $(id);
      if (!sel) return;
      sel.addEventListener("change", function () {
        var d = clamp(parseInt(this.value, 10), 0, MAX_DEPTH);
        if (isNaN(d)) return;
        $("depth-slider").value = d;
        updateDepthReadout();
        render();
        updateUrlState();
      });
    });

    $("play-btn").addEventListener("click", togglePlay);

    window.addEventListener("resize", function () {
      if (MAP) MAP.invalidateSize();
    });
  }

  function updatePdf(key) {
    var file = PDF_DATA[key];
    if (!file) return;
    var url = "/assets/pdfs/" + file + "?v=20261218";
    $("pdf-frame").src = url;
    var btn = $("download-btn");
    btn.href = url;
    btn.setAttribute("download", file);
    var open = $("pdf-open");
    if (open) open.href = url;
  }

  function selectElement(key, formId, depth, updateUrl) {
    var el = META.elements.find(function (e) { return e.key === key; });
    if (!el) return;
    currentElement = el;
    $("current-element").textContent = el.key;
    $("metal-select").value = el.key;
    updatePdf(el.key);

    var sel = $("form-select");
    sel.innerHTML = "";
    el.forms.forEach(function (id) {
      var f = META.forms[id];
      var o = document.createElement("option");
      o.value = id;
      o.textContent = f.label + "（" + f.grade + "）";
      sel.appendChild(o);
    });
    if (el.forms.length > 1) {
      $("form-row").style.display = "";
    } else {
      $("form-row").style.display = "none";
    }
    currentFormId = (formId && el.forms.indexOf(formId) >= 0) ? formId : el.primary;
    sel.value = currentFormId;

    $("depth-slider").value = depth;
    updateDepthReadout();
    loadAndRender();
    if (updateUrl) updateUrlState();
  }

  function updateDepthReadout() {
    var d = parseInt($("depth-slider").value, 10);
    var lo = Math.max(0, d - WINDOW_HALF);
    var hi = Math.min(MAX_DEPTH, d + WINDOW_HALF);
    $("depth-readout").textContent = d + " m（窗口 " + lo + "–" + hi + " m）";
    syncDepthSelects(d);
  }

  function depthWindowText(d) {
    return Math.max(0, d - WINDOW_HALF) + "–" + Math.min(MAX_DEPTH, d + WINDOW_HALF);
  }

  function buildDepthSelects() {
    ["depth-select", "three-depth-select"].forEach(function (id) {
      var sel = $(id);
      if (!sel) return;
      sel.innerHTML = "";
      DEPTH_CHOICES.forEach(function (d) {
        var o = document.createElement("option");
        o.value = String(d);
        o.textContent = d + " m（±50 m）";
        o.title = "显示窗口 " + depthWindowText(d) + " m";
        sel.appendChild(o);
      });
    });
  }

  function syncDepthSelects(d) {
    ["depth-select", "three-depth-select"].forEach(function (id) {
      var sel = $(id);
      if (!sel) return;
      var exists = Array.prototype.some.call(sel.options, function (o) {
        return parseInt(o.value, 10) === d;
      });
      if (!exists) {
        var custom = sel.querySelector('option[data-custom="1"]');
        if (!custom) {
          custom = document.createElement("option");
          custom.setAttribute("data-custom", "1");
          sel.appendChild(custom);
        }
        custom.value = String(d);
        custom.textContent = d + " m（±50 m）";
        custom.title = "自定义深度；显示窗口 " + depthWindowText(d) + " m";
      }
      sel.value = String(d);
    });
  }

  function loadAndRender() {
    var form = META.forms[currentFormId];
    if (!form) return;
    updateGrade(form);
    updateLegend(form);
    $("map-status").textContent = "正在加载 " + form.label + " 的观测数据 …";

    var token = ++loadToken;
    loadForm(currentFormId).then(function (data) {
      if (token !== loadToken) return;
      currentData = data;
      render();
    }).catch(function (err) {
      console.error(err);
      $("map-status").textContent = "数据文件加载失败：" + form.file;
    });
  }

  function loadForm(id) {
    if (cache[id]) return Promise.resolve(cache[id]);
    var url = "/assets/interactive/" + META.forms[id].file;
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status + " " + url);
      return r.json();
    }).then(function (data) {
      cache[id] = data;
      return data;
    });
  }

  function updateGrade(form) {
    var g = GRADE_INFO[form.grade];
    var el = $("grade-badge");
    el.className = "grade-badge grade-" + form.grade;
    el.innerHTML = '<span class="grade-letter">' + form.grade + "</span>" +
      '<span class="grade-text"><b>' + g.title + "</b><br>" + g.desc + "</span>";
  }

  function updateLegend(form) {
    if (!LEGEND || !LEGEND._div) return;
    var title = (form.dissolved ? "溶解态 " : "") + form.label + " 浓度";
    var html = '<div class="lg-title">' + title + "</div>" +
      '<div class="lg-unit">' + form.unit + "</div>";
    for (var i = 0; i < 3; i++) {
      html += '<div class="lg-row"><span style="background:' + COLORS[i] + '"></span>' +
        form.labels[i] + " – " + form.labels[i + 1] + "</div>";
    }
    LEGEND._div.innerHTML = html;
    if (window.Column3D) window.Column3D.setLegend(form);
  }

  function render() {
    if (!currentData) return;
    var form = META.forms[currentFormId];
    var depth = parseInt($("depth-slider").value, 10);
    var lo = Math.max(0, depth - WINDOW_HALF);
    var hi = Math.min(MAX_DEPTH, depth + WINDOW_HALF);
    var pts = currentData.filter(function (p) { return p[3] >= lo && p[3] <= hi; });

    POINTS.clearLayers();
    var groups = [[], [], []];
    for (var i = 0; i < pts.length; i++) {
      var c = pts[i][2];
      var k = c <= form.breaks[1] ? 0 : (c <= form.breaks[2] ? 1 : 2);
      groups[k].push(pts[i]);
    }

    var withTip = pts.length <= 1200;
    for (var g = 0; g < 3; g++) {
      for (var j = 0; j < groups[g].length; j++) {
        var p = groups[g][j];
        var m = L.circleMarker([p[1], p[0]], {
          renderer: RENDERER, pane: "pointPane",
          radius: 3.3, color: COLORS[g], weight: 0,
          fillColor: COLORS[g], fillOpacity: 0.92
        });
        if (withTip) {
          m.bindTooltip(
            "<b>" + form.label + "</b><br>经度 " + p[0].toFixed(2) + "°" +
            "<br>纬度 " + p[1].toFixed(2) + "°" +
            "<br>深度 " + p[3] + " m" +
            (p[4] ? "<br>航次 " + p[4] + " · 站点 " + p[5] : "") +
            "<br>浓度 " + p[2] + " " + form.unit,
            { direction: "top", sticky: true }
          );
        }
        m.addTo(POINTS);
      }
    }

    $("map-status").textContent =
      "深度窗口 " + lo + "–" + hi + " m · " + pts.length + " 个观测 · " +
      "分级基于该形态 " + form.n.toLocaleString() + " 个有效观测值的三分位数";

    if (window.Column3D) window.Column3D.update(currentData, form, depth);
  }

  function togglePlay() {
    var btn = $("play-btn");
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
      btn.textContent = "播放";
      return;
    }
    btn.textContent = "暂停";
    playTimer = setInterval(function () {
      var d = parseInt($("depth-slider").value, 10) + 25;
      if (d > MAX_DEPTH) d = 0;
      $("depth-slider").value = d;
      updateDepthReadout();
      render();
      updateUrlState();
    }, 140);
  }

  function updateUrlState() {
    if (!currentElement) return;
    var params = new URLSearchParams();
    params.set("element", currentElement.symbol);
    params.set("form", currentFormId);
    params.set("depth", $("depth-slider").value);
    history.replaceState(null, "", window.location.pathname + "?" + params.toString());
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
