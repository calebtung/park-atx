(function () {
  const DATA = {
    zones: "./data/paid_zones.geojson",
    spaces: "./data/paid_spaces.json",
    areas: "./data/pay_areas.geojson",
    pricing: "./data/pricing_schemes.json",
  };

  const AREA_ALIASES = {
    downtown: "downtown",
    "south congress": "south congress",
    soco: "south congress",
    "west campus": "west campus",
    rainey: "rainey",
    "east austin": "east austin",
    mueller: "mueller",
    zilker: "zilker",
    q2: "q2",
    "q2 stadium": "q2",
  };

  const state = {
    zones: null,
    spaces: null,
    areas: null,
    pricing: null,
    zoneById: new Map(),
    hiddenTiers: new Set(),
    freeOnly: false,
    showSpaces: true,
    showAreas: false,
    query: "",
    selectedId: null,
    now: null,
  };

  const els = {
    loading: document.getElementById("loading"),
    statsSpaces: document.getElementById("stat-spaces"),
    statsZones: document.getElementById("stat-zones"),
    statsPaid: document.getElementById("stat-paid"),
    statsFree: document.getElementById("stat-free"),
    clock: document.getElementById("austin-clock"),
    search: document.getElementById("search"),
    freeToggle: document.getElementById("free-toggle"),
    spacesToggle: document.getElementById("spaces-toggle"),
    areasToggle: document.getElementById("areas-toggle"),
    legendToggle: document.getElementById("legend-toggle"),
    legendPanel: document.getElementById("legend-panel"),
    legendList: document.getElementById("legend-list"),
    legendReset: document.getElementById("legend-reset"),
    locateBtn: document.getElementById("locate-btn"),
    hover: document.getElementById("hover-card"),
    toast: document.getElementById("toast"),
    sheet: document.getElementById("detail-sheet"),
    sheetBody: document.getElementById("sheet-body"),
    sheetClose: document.getElementById("sheet-close"),
    infoBtn: document.getElementById("info-btn"),
    infoModal: document.getElementById("info-modal"),
    infoClose: document.getElementById("info-close"),
  };

  const map = new maplibregl.Map({
    container: "map",
    style: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
    center: [-97.7431, 30.2747],
    zoom: 12.4,
    minZoom: 10,
    maxZoom: 20,
    attributionControl: true,
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

  function fmt(n) {
    return Number(n || 0).toLocaleString("en-US");
  }

  function toast(message) {
    els.toast.hidden = false;
    els.toast.textContent = message;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { els.toast.hidden = true; }, 2800);
  }

  function colorExpr() {
    const expr = ["match", ["get", "pricing_tier"]];
    const schemes = state.pricing.schemes;
    Object.keys(schemes).forEach((key) => {
      expr.push(key, schemes[key].color);
    });
    expr.push("#666666");
    return expr;
  }

  function spacesToGeoJSON(payload) {
    return {
      type: "FeatureCollection",
      features: payload.spaces.map((row) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [row[0], row[1]] },
        properties: {
          type_index: row[2],
          type_name: payload.types[row[2]] || "Paid space",
          space_id: String(row[3]),
          zone_id: String(row[4]),
          pricing_tier: row[5],
        },
      })),
    };
  }

  function refreshStatuses() {
    state.now = ParkHours.austinNow();
    els.clock.textContent = state.now.label + " CT";
    let paidZones = 0;
    let freeZones = 0;
    let paidSpaces = 0;
    let freeSpaces = 0;
    state.zones.features.forEach((feature) => {
      const props = feature.properties;
      props._hours = props._hours || ParkHours.parseHours(props.hours);
      const status = ParkHours.zoneStatus(props, state.now);
      props.status_code = status.code;
      props.status_label = status.label;
      props.paid_now = status.paid;
      props.status_detail = status.detail;
      const spaces = Number(props.spaces || 0);
      if (status.paid) {
        paidZones += 1;
        paidSpaces += spaces;
      } else if (status.code === "free") {
        freeZones += 1;
        freeSpaces += spaces;
      }
    });
    els.statsPaid.textContent = fmt(paidZones);
    els.statsFree.textContent = fmt(freeZones);
    els.statsPaid.parentElement.title = fmt(paidSpaces) + " spaces in paid-now zones";
    els.statsFree.parentElement.title = fmt(freeSpaces) + " spaces in free-now zones";
    if (map.getSource("zones")) {
      map.getSource("zones").setData(state.zones);
    }
    if (state.spaces) {
      state.spaces.features.forEach((feature) => {
        const zone = state.zoneById.get(feature.properties.zone_id);
        feature.properties.paid_now = zone ? zone.properties.paid_now : false;
        feature.properties.status_code = zone ? zone.properties.status_code : "unknown";
      });
      if (map.getSource("spaces")) map.getSource("spaces").setData(state.spaces);
    }
  }

  function zoneMatchesQuery(props, query) {
    if (!query) return true;
    const q = query.trim().toLowerCase();
    const alias = AREA_ALIASES[q];
    const hay = [
      props.block_name,
      props.location_name,
      props.mobile_pay_id,
      props.id,
      props.notes,
      props.parking_type,
      props.zone_type,
      props.pricing_label,
    ].join(" ").toLowerCase();
    if (alias) return hay.indexOf(alias) !== -1;
    return hay.indexOf(q) !== -1;
  }

  function visibleZoneIds() {
    const ids = [];
    state.zones.features.forEach((feature) => {
      const props = feature.properties;
      if (state.hiddenTiers.has(props.pricing_tier)) return;
      if (state.freeOnly && props.status_code !== "free") return;
      if (!zoneMatchesQuery(props, state.query)) return;
      ids.push(String(props.id));
    });
    return ids;
  }

  function applyFilters() {
    if (!map.getLayer("zones-line")) return;
    const ids = visibleZoneIds();
    const zoneFilter = ids.length
      ? ["in", ["to-string", ["get", "id"]], ["literal", ids]]
      : ["==", ["get", "id"], "__none__"];
    map.setFilter("zones-line", zoneFilter);
    map.setFilter("zones-hit", zoneFilter);
    map.setFilter("zones-selected", ["all", zoneFilter, ["==", ["to-string", ["get", "id"]], state.selectedId || ""]]);

    const spaceFilter = [
      "all",
      ["in", ["get", "zone_id"], ["literal", ids.length ? ids : ["__none__"]]],
    ];
    map.setFilter("spaces-circle", spaceFilter);
    map.setFilter("spaces-hit", spaceFilter);

    const showSpaceLayers = state.showSpaces;
    ["spaces-circle", "spaces-hit"].forEach((id) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", showSpaceLayers ? "visible" : "none");
    });
    ["areas-fill", "areas-line"].forEach((id) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", state.showAreas ? "visible" : "none");
    });
  }

  function fitToIds(ids) {
    if (!ids.length) return;
    const bounds = new maplibregl.LngLatBounds();
    state.zones.features.forEach((feature) => {
      if (ids.indexOf(String(feature.properties.id)) === -1) return;
      const geom = feature.geometry;
      const lines = geom.type === "LineString" ? [geom.coordinates] : geom.coordinates;
      lines.forEach((line) => line.forEach((pt) => bounds.extend(pt)));
    });
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: 70, maxZoom: 16.5, duration: 700 });
    }
  }

  function schemeFor(tier) {
    return (state.pricing.schemes && state.pricing.schemes[tier]) || {
      name: "Unknown",
      short_label: "Rate unknown",
      description: "",
      color: "#666666",
    };
  }

  function progressiveTable() {
    const rows = state.pricing.progressive_schedule || {};
    const body = Object.keys(rows).map((hour) => (
      "<tr><td>" + hour.replace("h", " hour") + "</td><td>$" + Number(rows[hour]).toFixed(2) + "</td></tr>"
    )).join("");
    return "<table class='rate-table'><thead><tr><th>Session</th><th>Base rate</th></tr></thead><tbody>" + body + "</tbody></table>";
  }

  function feeNotes() {
    const fees = state.pricing.fees || {};
    return "<p class='fees'><strong>Fees:</strong> coins pay the base rate. Pay-station cards add $" +
      Number(fees.pay_station_card_fee || 0.5).toFixed(2) +
      ". Park ATX app adds $" + Number(fees.parkatx_app_wallet_fee || 0.3).toFixed(2) +
      " wallet / $" + Number(fees.parkatx_app_nonwallet_fee || 0.4).toFixed(2) + " otherwise.</p>";
  }

  function openZone(zoneId, spaceProps) {
    const feature = state.zoneById.get(String(zoneId));
    if (!feature) return;
    const z = feature.properties;
    const scheme = schemeFor(z.pricing_tier);
    state.selectedId = String(z.id);
    applyFilters();
    const statusClass = z.status_code === "paid" ? "paid" : z.status_code === "event" ? "event" : "free";
    const flexNote = z.zone_type === "Flex" || z.zone_type === "Hybrid"
      ? "<p class='notes'><strong>" + z.zone_type + " zone:</strong> paid parking alternates with other curb uses by time of day.</p>"
      : "";
    const spaceLine = spaceProps
      ? "<p class='kicker'>Space " + spaceProps.space_id + " · " + (spaceProps.type_name || "Paid space") + "</p>"
      : "";
    els.sheetBody.innerHTML =
      spaceLine +
      "<h2>" + escapeHtml(z.block_name || "Paid zone") + "</h2>" +
      "<p class='kicker'>" + escapeHtml(z.location_name || "Austin") + "</p>" +
      "<div class='badge-row'>" +
        "<span class='badge " + statusClass + "'>" + escapeHtml(z.status_label) + "</span>" +
        "<span class='badge tier' style='background:" + scheme.color + "'>" + escapeHtml(scheme.short_label) + "</span>" +
        (z.zone_type ? "<span class='badge' style='background:#efe8db'>" + escapeHtml(z.zone_type) + "</span>" : "") +
      "</div>" +
      "<div class='detail-grid'>" +
        "<div><span>ParkATX Zone ID</span><strong>" + escapeHtml(z.mobile_pay_id || "—") + "</strong></div>" +
        "<div><span>Total spaces</span><strong>" + (z.spaces == null ? "Not published" : fmt(z.spaces)) + "</strong></div>" +
        "<div><span>Parking type</span><strong>" + escapeHtml(z.parking_type || "—") + "</strong></div>" +
        "<div><span>Time limit</span><strong>" + escapeHtml(z.time_limit || "None posted") + "</strong></div>" +
      "</div>" +
      "<p class='hours-copy'><strong>Enforcement hours:</strong> " + escapeHtml(z.hours || "—") + "</p>" +
      "<p class='muted'>" + escapeHtml(z.status_detail || "") + "</p>" +
      flexNote +
      "<p class='notes'><strong>" + escapeHtml(scheme.name) + ".</strong> " + escapeHtml(z.pricing_details || scheme.description) + "</p>" +
      (z.pricing_tier === "progressive" ? progressiveTable() : "") +
      feeNotes() +
      (z.notes ? "<p class='notes'><strong>Notes:</strong> " + escapeHtml(z.notes) + "</p>" : "");
    els.sheet.hidden = false;
  }

  function closeSheet() {
    els.sheet.hidden = true;
    state.selectedId = null;
    applyFilters();
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderLegend() {
    const counts = {};
    state.zones.features.forEach((feature) => {
      const tier = feature.properties.pricing_tier || "unknown";
      if (!counts[tier]) counts[tier] = { zones: 0, spaces: 0 };
      counts[tier].zones += 1;
      counts[tier].spaces += Number(feature.properties.spaces || 0);
    });
    const order = Object.keys(state.pricing.schemes);
    els.legendList.innerHTML = order.map((tier) => {
      const scheme = state.pricing.schemes[tier];
      const count = counts[tier] || { zones: 0, spaces: 0 };
      const off = state.hiddenTiers.has(tier) ? " off" : "";
      return "<li><button type='button' class='legend-item" + off + "' data-tier='" + tier + "' title='" + escapeHtml(scheme.name) + "'>" +
        "<i class='swatch' style='background:" + scheme.color + "'></i>" +
        "<span><strong>" + escapeHtml(scheme.short_label) + "</strong><span>" + escapeHtml(scheme.name) + "</span></span>" +
        "<span class='legend-count'>" + fmt(count.zones) + " zones<br>" + fmt(count.spaces) + " spaces</span>" +
        "</button></li>";
    }).join("");
  }

  function addLayers() {
    map.addSource("areas", { type: "geojson", data: state.areas });
    map.addSource("zones", { type: "geojson", data: state.zones, promoteId: "id" });
    map.addSource("spaces", { type: "geojson", data: state.spaces });

    map.addLayer({
      id: "areas-fill",
      type: "fill",
      source: "areas",
      paint: { "fill-color": "#1d4d57", "fill-opacity": 0.06 },
      layout: { visibility: "none" },
    });
    map.addLayer({
      id: "areas-line",
      type: "line",
      source: "areas",
      paint: { "line-color": "#1d4d57", "line-width": 1.2, "line-opacity": 0.35 },
      layout: { visibility: "none" },
    });
    map.addLayer({
      id: "zones-hit",
      type: "line",
      source: "zones",
      paint: {
        "line-color": "#000000",
        "line-opacity": 0,
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 14, 14, 18, 17, 24],
      },
    });
    map.addLayer({
      id: "zones-line",
      type: "line",
      source: "zones",
      paint: {
        "line-color": colorExpr(),
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 3.2, 14, 5.5, 17, 8],
        "line-opacity": 0.92,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: "zones-selected",
      type: "line",
      source: "zones",
      paint: {
        "line-color": "#111111",
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 6, 17, 12],
        "line-opacity": 0.9,
      },
      filter: ["==", ["get", "id"], ""],
    });
    map.addLayer({
      id: "spaces-hit",
      type: "circle",
      source: "spaces",
      minzoom: 15.2,
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 15.2, 8, 18, 12], "circle-opacity": 0 },
    });
    map.addLayer({
      id: "spaces-circle",
      type: "circle",
      source: "spaces",
      minzoom: 15.2,
      paint: {
        "circle-color": colorExpr(),
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 15.2, 3.2, 17, 5.2, 19, 7],
        "circle-stroke-width": 1,
        "circle-stroke-color": "#ffffff",
        "circle-opacity": 0.95,
      },
    });
  }

  function bindMapEvents() {
    map.on("click", "spaces-hit", (e) => {
      const f = e.features && e.features[0];
      if (!f) return;
      openZone(f.properties.zone_id, f.properties);
    });
    map.on("click", "zones-hit", (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: ["spaces-hit"] }).length) return;
      const f = e.features && e.features[0];
      if (!f) return;
      openZone(f.properties.id);
    });
    map.on("mousemove", "zones-hit", (e) => {
      map.getCanvas().style.cursor = "pointer";
      const f = e.features && e.features[0];
      if (!f) return;
      const z = f.properties;
      els.hover.hidden = false;
      els.hover.style.left = Math.min(e.point.x + 14, map.getCanvas().clientWidth - 270) + "px";
      els.hover.style.top = Math.min(e.point.y + 14, map.getCanvas().clientHeight - 90) + "px";
      els.hover.innerHTML = "<strong>" + escapeHtml(z.block_name) + "</strong>" +
        "<p>" + escapeHtml(z.location_name) + " · " + fmt(z.spaces) + " spaces · " + escapeHtml(z.status_label) + "</p>";
    });
    map.on("mouseleave", "zones-hit", () => {
      map.getCanvas().style.cursor = "";
      els.hover.hidden = true;
    });
    map.on("mousemove", "spaces-hit", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "spaces-hit", () => { map.getCanvas().style.cursor = ""; });
  }

  function bindUi() {
    els.freeToggle.addEventListener("click", () => {
      state.freeOnly = !state.freeOnly;
      els.freeToggle.setAttribute("aria-pressed", String(state.freeOnly));
      applyFilters();
    });
    els.spacesToggle.addEventListener("click", () => {
      state.showSpaces = !state.showSpaces;
      els.spacesToggle.setAttribute("aria-pressed", String(state.showSpaces));
      applyFilters();
    });
    els.areasToggle.addEventListener("click", () => {
      state.showAreas = !state.showAreas;
      els.areasToggle.setAttribute("aria-pressed", String(state.showAreas));
      applyFilters();
    });
    els.legendToggle.addEventListener("click", () => {
      const collapsed = els.legendPanel.classList.toggle("collapsed");
      els.legendToggle.setAttribute("aria-expanded", String(!collapsed));
    });
    els.legendReset.addEventListener("click", () => {
      state.hiddenTiers.clear();
      renderLegend();
      applyFilters();
    });
    els.legendList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-tier]");
      if (!btn) return;
      const tier = btn.getAttribute("data-tier");
      if (state.hiddenTiers.has(tier)) state.hiddenTiers.delete(tier);
      else state.hiddenTiers.add(tier);
      renderLegend();
      applyFilters();
    });
    let searchTimer = 0;
    els.search.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.query = els.search.value;
        applyFilters();
        const ids = visibleZoneIds();
        if (state.query.trim() && ids.length) fitToIds(ids);
        if (state.query.trim() && !ids.length) toast("No matching zones");
      }, 180);
    });
    els.locateBtn.addEventListener("click", () => {
      if (!navigator.geolocation) {
        toast("Location is not available in this browser");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lngLat = [pos.coords.longitude, pos.coords.latitude];
          if (state.userMarker) state.userMarker.remove();
          state.userMarker = new maplibregl.Marker({ color: "#c45c26" }).setLngLat(lngLat).addTo(map);
          map.flyTo({ center: lngLat, zoom: 16.2, duration: 800 });
        },
        () => toast("Could not read your location"),
        { enableHighAccuracy: true, timeout: 8000 }
      );
    });
    els.sheetClose.addEventListener("click", closeSheet);
    els.infoBtn.addEventListener("click", () => { els.infoModal.hidden = false; });
    els.infoClose.addEventListener("click", () => { els.infoModal.hidden = true; });
    els.infoModal.addEventListener("click", (e) => {
      if (e.target === els.infoModal) els.infoModal.hidden = true;
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeSheet();
        els.infoModal.hidden = true;
      }
    });
    if (window.matchMedia("(max-width: 859px)").matches) {
      els.legendPanel.classList.add("collapsed");
      els.legendToggle.setAttribute("aria-expanded", "false");
    }
  }

  async function loadJSON(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Failed to load " + url + " (" + res.status + ")");
    return res.json();
  }

  async function boot() {
    bindUi();
    try {
      const [zones, spacesPayload, areas, pricing] = await Promise.all([
        loadJSON(DATA.zones),
        loadJSON(DATA.spaces),
        loadJSON(DATA.areas),
        loadJSON(DATA.pricing),
      ]);
      state.zones = zones;
      state.areas = areas;
      state.pricing = pricing;
      zones.features.forEach((feature) => {
        feature.properties.id = String(feature.properties.id);
        state.zoneById.set(feature.properties.id, feature);
      });
      state.spaces = spacesToGeoJSON(spacesPayload);
      const totalSpaces = zones.features.reduce((sum, f) => sum + Number(f.properties.spaces || 0), 0);
      els.statsSpaces.textContent = fmt(totalSpaces);
      els.statsZones.textContent = fmt(zones.features.length);
      refreshStatuses();
      renderLegend();

      const start = () => {
        addLayers();
        bindMapEvents();
        applyFilters();
        els.loading.hidden = true;
      };
      if (map.loaded()) start();
      else map.on("load", start);
      setInterval(refreshStatuses, 60000);
    } catch (err) {
      els.loading.innerHTML = "<p>Could not load parking data.</p><p class='muted'>" + escapeHtml(err.message) + "</p>";
      console.error(err);
    }
  }

  boot();
})();
