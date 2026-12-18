(() => {
  const POLL_INTERVAL_MS = 1000;

  const state = {
    vehicles: [],
    overview: null,
    zones: [],
    events: [],
    webhooks: [],
    simulation: null,
    selectedVehicleId: 'TRUCK-001',
    eventFilter: 'ALL',
    isBusy: false,
    connectionError: null,
  };

  let latestRefreshSeq = 0;

  const els = {
    simStatusDot: document.getElementById('sim-status-dot'),
    simStatusText: document.getElementById('sim-status-text'),
    simStepText: document.getElementById('sim-step-text'),
    simPhaseText: document.getElementById('sim-phase-text'),
    btnStart: document.getElementById('btn-start'),
    btnStop: document.getElementById('btn-stop'),
    btnReset: document.getElementById('btn-reset'),
    btnDemo: document.getElementById('btn-demo'),
    sidebarZoneName: document.getElementById('sidebar-zone-name'),
    sidebarZoneMeta: document.getElementById('sidebar-zone-meta'),
    kpiTotalVehicles: document.getElementById('kpi-total-vehicles'),
    kpiMovingVehicles: document.getElementById('kpi-moving-vehicles'),
    kpiApproaching: document.getElementById('kpi-approaching'),
    kpiInsideSub: document.getElementById('kpi-inside-sub'),
    kpiViolations: document.getElementById('kpi-violations'),
    kpiTotalEvents: document.getElementById('kpi-total-events'),
    corridorSvg: document.getElementById('corridor-svg'),
    fleetTableBody: document.getElementById('fleet-table-body'),
    fleetLastRefresh: document.getElementById('fleet-last-refresh'),
    detailRiskBadge: document.getElementById('detail-risk-badge'),
    detailVehicleId: document.getElementById('detail-vehicle-id'),
    detailDriverName: document.getElementById('detail-driver-name'),
    detailSpeed: document.getElementById('detail-speed'),
    detailCoords: document.getElementById('detail-coords'),
    detailZoneStatus: document.getElementById('detail-zone-status'),
    detailZoneName: document.getElementById('detail-zone-name'),
    detailDistance: document.getElementById('detail-distance'),
    detailSpeedLimit: document.getElementById('detail-speed-limit'),
    detailLastUpdate: document.getElementById('detail-last-update'),
    detailRecentEvents: document.getElementById('detail-recent-events'),
    alertsList: document.getElementById('alerts-list'),
    eventFilter: document.getElementById('event-filter'),
    webhooksList: document.getElementById('webhooks-list'),
    webhookCountBadge: document.getElementById('webhook-count-badge'),
    telemetryForm: document.getElementById('telemetry-form'),
    telemetryFormFeedback: document.getElementById('telemetry-form-feedback'),
  };

  async function apiJson(url, options = {}) {
    const response = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const data = await response.json();
    if (!response.ok) {
      const msg = data.details ? data.details.join(' ') : data.message || `HTTP ${response.status}`;
      throw new Error(msg);
    }
    return data;
  }

  function formatTime(isoString) {
    if (!isoString) return '—';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function riskBadgeClass(riskStatus) {
    if (riskStatus === 'CRITICAL') return 'badge-critical';
    if (riskStatus === 'WARNING') return 'badge-warning';
    return 'badge-normal';
  }

  function zoneBadgeClass(zoneStatus) {
    if (zoneStatus === 'INSIDE') return 'badge-warning';
    if (zoneStatus === 'APPROACHING') return 'badge-warning';
    if (zoneStatus === 'EXITED') return 'badge-info';
    return 'badge-normal';
  }

  function eventBadgeClass(eventType) {
    if (eventType === 'SPEED_VIOLATION') return 'badge-critical';
    if (eventType === 'ZONE_APPROACH' || eventType === 'ZONE_ENTER') return 'badge-warning';
    return 'badge-info';
  }

  function webhookBadgeClass(status) {
    if (status === 'DELIVERED') return 'badge-normal';
    if (status === 'FAILED') return 'badge-critical';
    return 'badge-neutral';
  }

  async function refreshAll() {
    const seq = ++latestRefreshSeq;
    try {
      const [vehiclesRes, eventsRes, zonesRes, webhooksRes, simRes] = await Promise.all([
        apiJson('/api/vehicles'),
        apiJson('/api/events'),
        apiJson('/api/zones'),
        apiJson('/api/webhooks/received'),
        apiJson('/api/simulation/status'),
      ]);

      if (seq !== latestRefreshSeq) {
        return;
      }

      state.connectionError = null;
      state.vehicles = vehiclesRes.vehicles || [];
      state.overview = vehiclesRes.overview || {};
      state.events = eventsRes.events || [];
      state.zones = zonesRes.zones || [];
      state.webhooks = webhooksRes.webhooks || [];
      state.simulation = simRes;

      if (
        state.vehicles.length > 0 &&
        !state.vehicles.some((v) => v.vehicle_id === state.selectedVehicleId)
      ) {
        state.selectedVehicleId = state.vehicles[0].vehicle_id;
      }

      renderAll();
    } catch (err) {
      if (seq !== latestRefreshSeq) {
        return;
      }
      state.connectionError = err.message || 'Backend unreachable';
      els.fleetLastRefresh.textContent = 'Connection lost — retrying...';
    }
  }

  function renderAll() {
    renderSidebarZone();
    renderSimulationHeader();
    renderOverviewCards();
    renderSvgMap();
    renderFleetTable();
    renderVehicleDetails();
    renderAlerts();
    renderWebhooks();
  }

  function renderSidebarZone() {
    const zone = state.zones[0];
    if (!zone) return;
    els.sidebarZoneName.textContent = `${zone.zone_id} • ${zone.zone_name}`;
    els.sidebarZoneMeta.textContent = `Radius ${zone.radius_meters} m • Approach +${zone.approach_threshold_meters} m • Limit ${zone.max_speed_kmh} km/h`;
  }

  function renderSimulationHeader() {
    const sim = state.simulation;
    if (!sim) return;
    const status = sim.status || 'IDLE';
    els.simStatusText.textContent = status;
    els.simStatusDot.className = `status-dot status-${status.toLowerCase()}`;
    const maxStepIndex = Math.max(0, (sim.total_steps || 1) - 1);
    els.simStepText.textContent = `Step ${sim.current_step} / ${maxStepIndex}`;
    els.simPhaseText.textContent = sim.current_phase || 'Ready';

    els.btnStart.disabled = state.isBusy || status === 'RUNNING';
    els.btnStop.disabled = state.isBusy || status !== 'RUNNING';
    els.btnReset.disabled = state.isBusy;
    els.btnDemo.disabled = state.isBusy;
  }

  function renderOverviewCards() {
    const ov = state.overview || {};
    els.kpiTotalVehicles.textContent = ov.total_vehicles ?? 0;
    els.kpiMovingVehicles.textContent = ov.moving_vehicles ?? 0;
    els.kpiApproaching.textContent = ov.approaching_hazard_zones ?? 0;
    els.kpiInsideSub.textContent = `${ov.inside_hazard_zones ?? 0} currently inside zone`;
    els.kpiViolations.textContent = ov.active_speeding_violations ?? 0;
    els.kpiTotalEvents.textContent = ov.total_safety_events ?? 0;
  }

  /**
   * Projects WGS84 coordinates onto the 760x440 SVG canvas using a local
   * equirectangular scale centered on the corridor bounding box.
   */
  function createProjector() {
    const lats = [];
    const lons = [];

    for (const z of state.zones) {
      lats.push(z.center.latitude - 0.014, z.center.latitude + 0.014);
      lons.push(z.center.longitude - 0.014, z.center.longitude + 0.014);
    }
    if (state.simulation && Array.isArray(state.simulation.routes)) {
      for (const route of state.simulation.routes) {
        for (const wp of route.waypoints) {
          lats.push(wp.latitude);
          lons.push(wp.longitude);
        }
      }
    }
    for (const v of state.vehicles) {
      lats.push(v.latitude);
      lons.push(v.longitude);
    }

    const minLat = lats.length ? Math.min(...lats) : 12.968;
    const maxLat = lats.length ? Math.max(...lats) : 13.004;
    const minLon = lons.length ? Math.min(...lons) : 77.594;
    const maxLon = lons.length ? Math.max(...lons) : 77.638;

    const width = 760;
    const height = 440;
    const padX = 56;
    const padY = 44;

    const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const lonScale = Math.cos(midLatRad);

    const spanLonMeters = Math.max(1e-5, (maxLon - minLon) * 111320 * lonScale);
    const spanLatMeters = Math.max(1e-5, (maxLat - minLat) * 110570);

    const drawW = width - padX * 2;
    const drawH = height - padY * 2;
    const pixelsPerMeter = Math.min(drawW / spanLonMeters, drawH / spanLatMeters);

    const contentW = spanLonMeters * pixelsPerMeter;
    const contentH = spanLatMeters * pixelsPerMeter;
    const offsetX = (width - contentW) / 2;
    const offsetY = (height - contentH) / 2;

    function project(lat, lon) {
      const dxMeters = (lon - minLon) * 111320 * lonScale;
      const dyMeters = (maxLat - lat) * 110570;
      return {
        x: offsetX + dxMeters * pixelsPerMeter,
        y: offsetY + dyMeters * pixelsPerMeter,
      };
    }

    return { project, pixelsPerMeter, width, height };
  }

  function renderSvgMap() {
    const svg = els.corridorSvg;
    const { project, pixelsPerMeter, width, height } = createProjector();

    const parts = [];
    parts.push(`
      <defs>
        <marker id="route-arrow-hazard" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
        </marker>
        <marker id="route-arrow-safe" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0ea5e9" />
        </marker>
      </defs>
    `);

    // Subtle coordinate grid
    for (let x = 80; x < width; x += 80) {
      parts.push(`<line x1="${x}" y1="0" x2="${x}" y2="${height}" stroke="#e2e8f0" stroke-width="1" />`);
    }
    for (let y = 70; y < height; y += 70) {
      parts.push(`<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="#e2e8f0" stroke-width="1" />`);
    }

    // Hazard zones (approach perimeter + core zone)
    for (const zone of state.zones) {
      const centerPt = project(zone.center.latitude, zone.center.longitude);
      const radiusPx = zone.radius_meters * pixelsPerMeter;
      const approachPx = (zone.radius_meters + zone.approach_threshold_meters) * pixelsPerMeter;

      parts.push(`
        <circle cx="${centerPt.x.toFixed(1)}" cy="${centerPt.y.toFixed(1)}" r="${approachPx.toFixed(1)}"
          fill="rgba(245, 158, 11, 0.08)" stroke="#d97706" stroke-width="1.5" stroke-dasharray="6 5" />
        <circle cx="${centerPt.x.toFixed(1)}" cy="${centerPt.y.toFixed(1)}" r="${radiusPx.toFixed(1)}"
          fill="rgba(220, 38, 38, 0.14)" stroke="#dc2626" stroke-width="2" />
        <circle cx="${centerPt.x.toFixed(1)}" cy="${centerPt.y.toFixed(1)}" r="3.5" fill="#dc2626" />
        <text x="${centerPt.x.toFixed(1)}" y="${(centerPt.y - radiusPx - 8).toFixed(1)}" text-anchor="middle"
          font-size="11" font-weight="700" fill="#b91c1c">
          ${escapeHtml(zone.zone_id)} (${zone.radius_meters} m • Max ${zone.max_speed_kmh} km/h)
        </text>
        <text x="${centerPt.x.toFixed(1)}" y="${(centerPt.y + approachPx + 14).toFixed(1)}" text-anchor="middle"
          font-size="10" font-weight="600" fill="#b45309">
          Approach Perimeter (+${zone.approach_threshold_meters} m)
        </text>
      `);
    }

    // Planned routes with direction arrows
    if (state.simulation && Array.isArray(state.simulation.routes)) {
      for (const route of state.simulation.routes) {
        const pts = route.waypoints.map((wp) => project(wp.latitude, wp.longitude));
        if (pts.length < 2) continue;

        const isSafe = route.vehicle_id === 'TRUCK-002';
        const stroke = isSafe ? '#0ea5e9' : '#64748b';
        const marker = isSafe ? 'url(#route-arrow-safe)' : 'url(#route-arrow-hazard)';
        const polyPoints = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

        parts.push(`
          <polyline points="${polyPoints}" fill="none" stroke="${stroke}" stroke-width="2"
            stroke-dasharray="5 4" opacity="0.65" />
        `);

        // Midpoint and end direction arrows
        const midIdx = Math.floor(pts.length / 2);
        const segStart = pts[midIdx - 1];
        const segEnd = pts[midIdx];
        parts.push(`
          <line x1="${segStart.x.toFixed(1)}" y1="${segStart.y.toFixed(1)}"
            x2="${segEnd.x.toFixed(1)}" y2="${segEnd.y.toFixed(1)}"
            stroke="${stroke}" stroke-width="2.2" marker-end="${marker}" opacity="0.85" />
        `);

        const last = pts[pts.length - 1];
        const prevLast = pts[pts.length - 2];
        parts.push(`
          <line x1="${prevLast.x.toFixed(1)}" y1="${prevLast.y.toFixed(1)}"
            x2="${last.x.toFixed(1)}" y2="${last.y.toFixed(1)}"
            stroke="${stroke}" stroke-width="2.2" marker-end="${marker}" opacity="0.85" />
          <text x="${pts[0].x.toFixed(1)}" y="${(pts[0].y + 16).toFixed(1)}" text-anchor="middle"
            font-size="10" font-weight="600" fill="#475569">START</text>
        `);
      }
    }

    // Vehicle trails & live vehicle markers
    for (const vehicle of state.vehicles) {
      const color =
        vehicle.risk_status === 'CRITICAL'
          ? '#dc2626'
          : vehicle.risk_status === 'WARNING'
            ? '#d97706'
            : '#16a34a';

      if (Array.isArray(vehicle.trail) && vehicle.trail.length > 1) {
        const trailPts = vehicle.trail
          .map((t) => project(t.latitude, t.longitude))
          .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(' ');
        parts.push(`
          <polyline points="${trailPts}" fill="none" stroke="${color}" stroke-width="3" opacity="0.45" />
        `);
      }

      const pos = project(vehicle.latitude, vehicle.longitude);
      const isSelected = vehicle.vehicle_id === state.selectedVehicleId;
      const topLabel = `${vehicle.vehicle_id} • ${vehicle.speed_kmh} km/h`;
      const labelWidth = Math.max(118, topLabel.length * 6.4 + 14);
      const flipLeft = pos.x + 12 + labelWidth > width - 8;
      const boxX = flipLeft ? pos.x - 12 - labelWidth : pos.x + 12;

      parts.push(`
        <g class="svg-vehicle" data-vehicle-id="${escapeHtml(vehicle.vehicle_id)}" style="cursor: pointer;">
          ${
            isSelected
              ? `<circle cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="15" fill="none" stroke="#2563eb" stroke-width="2" />`
              : ''
          }
          <circle cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="9" fill="${color}" stroke="#ffffff" stroke-width="2.5" />
          <rect x="${boxX.toFixed(1)}" y="${(pos.y - 14).toFixed(1)}" width="${labelWidth.toFixed(1)}" height="26" rx="5"
            fill="#0f172a" opacity="0.92" />
          <text x="${(boxX + 6).toFixed(1)}" y="${(pos.y - 2).toFixed(1)}" font-size="10.5" font-weight="700" fill="#ffffff">
            ${escapeHtml(topLabel)}
          </text>
          <text x="${(boxX + 6).toFixed(1)}" y="${(pos.y + 8).toFixed(1)}" font-size="9" fill="#cbd5e1">
            ${escapeHtml(vehicle.zone_status)}
          </text>
        </g>
      `);
    }

    // Scale bar (500 m) & Compass
    const scalePx = 500 * pixelsPerMeter;
    parts.push(`
      <g transform="translate(20, 412)">
        <line x1="0" y1="0" x2="${scalePx.toFixed(1)}" y2="0" stroke="#334155" stroke-width="2.5" />
        <line x1="0" y1="-4" x2="0" y2="4" stroke="#334155" stroke-width="2" />
        <line x1="${scalePx.toFixed(1)}" y1="-4" x2="${scalePx.toFixed(1)}" y2="4" stroke="#334155" stroke-width="2" />
        <text x="${(scalePx / 2).toFixed(1)}" y="-6" text-anchor="middle" font-size="10" font-weight="600" fill="#334155">500 m</text>
      </g>
      <g transform="translate(726, 32)">
        <circle cx="0" cy="0" r="14" fill="#ffffff" stroke="#cbd5e1" />
        <text x="0" y="4" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">N</text>
      </g>
    `);

    svg.innerHTML = parts.join('');

    svg.querySelectorAll('.svg-vehicle').forEach((node) => {
      node.addEventListener('click', () => {
        state.selectedVehicleId = node.getAttribute('data-vehicle-id');
        renderFleetTable();
        renderVehicleDetails();
        renderSvgMap();
      });
    });
  }

  function renderFleetTable() {
    els.fleetLastRefresh.textContent = `Updated ${formatTime(new Date().toISOString())}`;

    if (state.vehicles.length === 0) {
      els.fleetTableBody.innerHTML = '<tr><td colspan="7" class="empty-cell">No vehicles reporting yet.</td></tr>';
      return;
    }

    els.fleetTableBody.innerHTML = state.vehicles
      .map((v) => {
        const isSelected = v.vehicle_id === state.selectedVehicleId;
        const speedAlert = v.is_speeding ? ' style="color:#dc2626;font-weight:700;"' : '';
        return `
          <tr data-vehicle-id="${escapeHtml(v.vehicle_id)}" class="${isSelected ? 'row-selected' : ''}">
            <td><strong>${escapeHtml(v.vehicle_id)}</strong></td>
            <td>${escapeHtml(v.driver_name)}</td>
            <td class="mono"${speedAlert}>${v.speed_kmh} km/h</td>
            <td><span class="badge ${zoneBadgeClass(v.zone_status)}">${escapeHtml(v.zone_status)}</span></td>
            <td class="mono">${v.distance_to_zone_meters ?? '—'} m</td>
            <td class="mono">${escapeHtml(formatTime(v.last_update))}</td>
            <td><span class="badge ${riskBadgeClass(v.risk_status)}">${escapeHtml(v.risk_status)}</span></td>
          </tr>
        `;
      })
      .join('');

    els.fleetTableBody.querySelectorAll('tr[data-vehicle-id]').forEach((row) => {
      row.addEventListener('click', () => {
        state.selectedVehicleId = row.getAttribute('data-vehicle-id');
        renderFleetTable();
        renderVehicleDetails();
        renderSvgMap();
      });
    });
  }

  function renderVehicleDetails() {
    const v = state.vehicles.find((item) => item.vehicle_id === state.selectedVehicleId);
    if (!v) {
      els.detailVehicleId.textContent = '—';
      els.detailDriverName.textContent = 'No vehicle selected';
      return;
    }

    els.detailRiskBadge.textContent = v.risk_status;
    els.detailRiskBadge.className = `badge ${riskBadgeClass(v.risk_status)}`;
    els.detailVehicleId.textContent = v.vehicle_id;
    els.detailDriverName.textContent = `Driver: ${v.driver_name}`;
    els.detailSpeed.textContent = v.speed_kmh;
    els.detailCoords.textContent = `${v.latitude.toFixed(5)}, ${v.longitude.toFixed(5)}`;
    els.detailZoneStatus.innerHTML = `<span class="badge ${zoneBadgeClass(v.zone_status)}">${escapeHtml(v.zone_status)}</span>`;
    if (v.zone_status === 'INSIDE' && v.current_zone_name) {
      els.detailZoneName.textContent = `${v.current_zone_name} (Inside)`;
    } else if (v.zone_status === 'APPROACHING' && v.nearest_zone_name) {
      els.detailZoneName.textContent = `${v.nearest_zone_name} (Approaching)`;
    } else {
      els.detailZoneName.textContent = `${v.nearest_zone_name || 'None'} (Nearest)`;
    }
    els.detailDistance.textContent = `${v.distance_to_zone_meters ?? '—'} m`;
    els.detailSpeedLimit.textContent = v.zone_speed_limit_kmh
      ? `${v.zone_speed_limit_kmh} km/h (Active)`
      : 'No zone limit active (Outside zone)';
    els.detailLastUpdate.textContent = formatTime(v.last_update);

    const recent = v.recent_events || [];
    if (recent.length === 0) {
      els.detailRecentEvents.innerHTML = '<li class="empty-state">No events recorded for this vehicle yet.</li>';
    } else {
      els.detailRecentEvents.innerHTML = recent
        .map(
          (evt) => `
            <li class="mini-event-item">
              <span class="badge ${eventBadgeClass(evt.event_type)}">${escapeHtml(evt.event_type)}</span>
              <span>${evt.speed_kmh} km/h</span>
              <span class="mono">${escapeHtml(formatTime(evt.timestamp))}</span>
            </li>
          `
        )
        .join('');
    }
  }

  function renderAlerts() {
    const filtered =
      state.eventFilter === 'ALL'
        ? state.events
        : state.events.filter((e) => e.event_type === state.eventFilter);

    if (filtered.length === 0) {
      els.alertsList.innerHTML =
        '<div class="empty-state">No safety events match the current filter.</div>';
      return;
    }

    els.alertsList.innerHTML = filtered
      .map(
        (evt) => `
        <article class="feed-card sev-${escapeHtml(evt.severity)}">
          <div class="feed-card-top">
            <div class="feed-badges">
              <span class="badge ${eventBadgeClass(evt.event_type)}">${escapeHtml(evt.event_type)}</span>
              <strong>${escapeHtml(evt.vehicle_id)}</strong>
              <span class="badge ${webhookBadgeClass(evt.webhook_status)}">
                ERP Webhook: ${escapeHtml(evt.webhook_status)}${evt.webhook_http_status ? ` (${evt.webhook_http_status})` : ''}
              </span>
            </div>
            <span class="feed-time">${escapeHtml(evt.event_id)} • ${escapeHtml(formatTime(evt.timestamp))}</span>
          </div>
          <p class="feed-msg">${escapeHtml(evt.message)}</p>
          <div class="feed-meta">
            <span>Driver: ${escapeHtml(evt.driver_name)}</span>
            <span>Speed: ${evt.speed_kmh} km/h (Limit: ${evt.speed_limit_kmh ?? 'N/A'} km/h)</span>
            <span>Distance: ${evt.distance_meters} m</span>
          </div>
        </article>
      `
      )
      .join('');
  }

  function renderWebhooks() {
    els.webhookCountBadge.textContent = `${state.webhooks.length} Received`;
    if (state.webhooks.length === 0) {
      els.webhooksList.innerHTML = '<div class="empty-state">No simulated ERP webhook deliveries yet.</div>';
      return;
    }

    els.webhooksList.innerHTML = state.webhooks
      .map(
        (wh) => `
        <article class="feed-card sev-WEBHOOK">
          <div class="feed-card-top">
            <div class="feed-badges">
              <span class="badge badge-normal">202 ACCEPTED</span>
              <strong>${escapeHtml(wh.webhook_id)}</strong>
              <span class="badge ${eventBadgeClass(wh.event_type)}">${escapeHtml(wh.event_type)}</span>
            </div>
            <span class="feed-time">${escapeHtml(formatTime(wh.received_at))}</span>
          </div>
          <div class="feed-meta">
            <span>Vehicle: <strong>${escapeHtml(wh.vehicle_id || '—')}</strong></span>
            <span>Event: ${escapeHtml(wh.event_id || '—')}</span>
            <span>Loop Guard: ${wh.loop_guard_verified ? 'Verified' : 'N/A'}</span>
          </div>
          <pre class="payload-preview">${escapeHtml(JSON.stringify(wh.payload, null, 2))}</pre>
        </article>
      `
      )
      .join('');
  }

  async function runAction(url) {
    state.isBusy = true;
    renderSimulationHeader();
    try {
      await apiJson(url, { method: 'POST' });
      await refreshAll();
    } catch (err) {
      els.simPhaseText.textContent = `Control error: ${err.message}`;
    } finally {
      state.isBusy = false;
      renderSimulationHeader();
    }
  }

  document.querySelectorAll('.nav-item').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach((item) => item.classList.remove('active'));
      link.classList.add('active');
    });
  });

  els.btnStart.addEventListener('click', () => runAction('/api/simulation/start'));
  els.btnStop.addEventListener('click', () => runAction('/api/simulation/stop'));
  els.btnReset.addEventListener('click', () => runAction('/api/simulation/reset'));
  els.btnDemo.addEventListener('click', () => runAction('/api/simulation/demo'));

  els.eventFilter.addEventListener('change', (e) => {
    state.eventFilter = e.target.value;
    renderAlerts();
  });

  els.telemetryForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.telemetryFormFeedback.textContent = 'Sending telemetry...';
    els.telemetryFormFeedback.className = 'form-feedback';

    const payload = {
      vehicle_id: document.getElementById('input-vehicle-id').value.trim(),
      driver_name: document.getElementById('input-driver-name').value.trim(),
      latitude: Number.parseFloat(document.getElementById('input-latitude').value),
      longitude: Number.parseFloat(document.getElementById('input-longitude').value),
      speed_kmh: Number.parseFloat(document.getElementById('input-speed').value),
      timestamp: new Date().toISOString(),
    };

    try {
      const res = await apiJson('/api/telemetry', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.selectedVehicleId = res.vehicle.vehicle_id;
      const evtCount = res.events_generated ? res.events_generated.length : 0;
      els.telemetryFormFeedback.textContent = `Processed ${res.vehicle.vehicle_id} (${res.vehicle.zone_status} / ${res.vehicle.risk_status}) — ${evtCount} event(s) generated.`;
      els.telemetryFormFeedback.className = 'form-feedback ok';
      await refreshAll();
    } catch (err) {
      els.telemetryFormFeedback.textContent = `Rejected: ${err.message}`;
      els.telemetryFormFeedback.className = 'form-feedback err';
    }
  });

  refreshAll();
  setInterval(refreshAll, POLL_INTERVAL_MS);
})();
