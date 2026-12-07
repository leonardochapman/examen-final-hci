/**
 * AlertaAgua (ODS 6) - Lógica interactiva
 * Cubre: antiduplicados, GPS, IA Explicable (XAI), corrección ciudadana,
 * cola offline con localStorage, alertas de cambio de ruta en cisternas y panel de cuadrillas.
 */

(() => {
  'use strict';

  const STORAGE_KEYS = {
    INCIDENTS: 'alertaAgua_incidents_v1',
    OFFLINE_QUEUE: 'alertaAgua_offline_queue_v1',
  };

  // Datos iniciales realistas alineados a las evidencias del caso de estudio
  const DEFAULT_INCIDENTS = [
    {
      code: 'AG-1042',
      type: 'Fuga fuerte en pista / tubería rota',
      location: 'Av. Los Próceres cdra. 4',
      gps: '-12.0464, -77.0428 (Precisión 6m)',
      priority: 'Crítica',
      status: 'En reparación',
      eta: 'Hoy, 18:30',
      aiConfidence: 84,
      aiReasons: [
        'Foto validada con flujo continuo en calzada (alta pérdida de presión).',
        'Coincide con caída de telemetría en sector norte.',
        'Cuadrilla #02 trabajando en sitio desde las 15:10.',
      ],
      etaChangeLog: [
        '14:00 → Estimación inicial: 17:00.',
        '16:15 → Actualizado a 18:30 (+90 min): al abrir zanja se detectó válvula secundaria oxidada.',
      ],
      supporters: 6,
      corrections: [],
      createdAt: 'Hoy, 13:55',
    },
    {
      code: 'AG-1039',
      type: 'Fuga en medidor o vereda',
      location: 'Jr. Las Camelias 240',
      gps: '-12.0512, -77.0391 (Precisión 12m)',
      priority: 'Media',
      status: 'Reportado',
      eta: 'Hoy, 20:00',
      aiConfidence: 62,
      aiReasons: [
        'Imagen con acumulación superficial moderada; sin flujo a presión visible.',
        'Requiere verificación visual rápida para descartar lavado de vereda.',
      ],
      etaChangeLog: ['15:20 → Estimación inicial asignada según cola de cuadrillas.'],
      supporters: 2,
      corrections: [],
      createdAt: 'Hoy, 15:20',
    },
    {
      code: 'AG-1035',
      type: 'Corte imprevisto de agua potable',
      location: 'Calle Los Pinos cdra. 2',
      gps: '-12.0601, -77.0485 (Precisión 8m)',
      priority: 'Alta',
      status: 'Resuelto',
      eta: 'Servicio restablecido a las 14:40',
      aiConfidence: 91,
      aiReasons: [
        'Múltiples reportes de corte en la misma manzana (5 vecinos).',
        'Válvula reguladora reiniciada por Cuadrilla #01.',
      ],
      etaChangeLog: ['12:10 → Estimación: 15:00.', '14:40 → Cerrado antes de lo previsto.'],
      supporters: 5,
      corrections: [],
      createdAt: 'Hoy, 12:05',
    },
    {
      code: 'AG-1031',
      type: 'Fuga en medidor o vereda',
      location: 'Psj. San Martín 118',
      gps: 'Sin GPS confirmado',
      priority: 'Baja',
      status: 'Falsa alarma',
      eta: 'No aplica',
      aiConfidence: 78,
      aiReasons: [
        'Foto sin ubicación exacta; técnico confirmó limpieza de vereda con manguera.',
      ],
      etaChangeLog: ['11:30 → Descartado por Cuadrilla #03 para liberar recursos.'],
      supporters: 1,
      corrections: [],
      createdAt: 'Hoy, 10:50',
    },
  ];

  const CISTERNAS = [
    {
      id: 'CIS-04',
      zone: 'Norte',
      point: 'Parque Los Próceres (Frente a posta)',
      eta: 'Llega en 15 min (17:15)',
      status: 'En camino',
      routeChanged: true,
      routeNote: 'Cambio de ruta hace 12 min: desvío por congestión en Av. Central. Se mantiene parada en el parque.',
      waterLevel: '85% disponible',
    },
    {
      id: 'CIS-09',
      zone: 'Centro',
      point: 'Plaza Las Camelias',
      eta: 'Entregando agua ahora (hasta 18:30)',
      status: 'En punto',
      routeChanged: false,
      routeNote: 'Ruta sin novedades.',
      waterLevel: '60% disponible',
    },
    {
      id: 'CIS-12',
      zone: 'Sur',
      point: 'Cruce Av. Los Pinos y Jr. Unión',
      eta: 'Reprogramada para 19:00',
      status: 'Ruta modificada',
      routeChanged: true,
      routeNote: 'Atención: unidad desviada temporalmente a colegio por corte crítico. Nuevo horario confirmado: 19:00.',
      waterLevel: '95% disponible',
    },
  ];

  // Estado de la aplicación
  let incidents = loadFromStorage(STORAGE_KEYS.INCIDENTS, DEFAULT_INCIDENTS);
  let offlineQueue = loadFromStorage(STORAGE_KEYS.OFFLINE_QUEUE, []);
  let isSimulatedOffline = !navigator.onLine;
  let currentGps = '';
  let currentPhotoAnalysis = null;
  let matchedDuplicateCode = null;

  // Referencias DOM
  const els = {
    networkDot: document.getElementById('networkDot'),
    networkText: document.getElementById('networkText'),
    toggleOfflineBtn: document.getElementById('toggleOfflineBtn'),
    toggleContrastBtn: document.getElementById('toggleContrastBtn'),
    metricActive: document.getElementById('metricActive'),
    metricQueue: document.getElementById('metricQueue'),

    reportForm: document.getElementById('reportForm'),
    incidentType: document.getElementById('incidentType'),
    locationInput: document.getElementById('locationInput'),
    gpsBtn: document.getElementById('gpsBtn'),
    gpsHint: document.getElementById('gpsHint'),
    duplicateAlert: document.getElementById('duplicateAlert'),
    duplicateText: document.getElementById('duplicateText'),
    joinDuplicateBtn: document.getElementById('joinDuplicateBtn'),
    photoInput: document.getElementById('photoInput'),
    aiPhotoPreview: document.getElementById('aiPhotoPreview'),
    descriptionInput: document.getElementById('descriptionInput'),
    reportFeedback: document.getElementById('reportFeedback'),
    offlineQueuePanel: document.getElementById('offlineQueuePanel'),
    offlineQueueList: document.getElementById('offlineQueueList'),
    syncNowBtn: document.getElementById('syncNowBtn'),

    lookupForm: document.getElementById('lookupForm'),
    trackingCodeInput: document.getElementById('trackingCodeInput'),
    trackingResult: document.getElementById('trackingResult'),

    cisternaZoneFilter: document.getElementById('cisternaZoneFilter'),
    cisternasGrid: document.getElementById('cisternasGrid'),

    opsPriorityFilter: document.getElementById('opsPriorityFilter'),
    opsStatusFilter: document.getElementById('opsStatusFilter'),
    opsSearchInput: document.getElementById('opsSearchInput'),
    opsTableBody: document.getElementById('opsTableBody'),

    toast: document.getElementById('toast'),
  };

  // Utilidades de almacenamiento y UI
  function loadFromStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : structuredClone(fallback);
    } catch {
      return structuredClone(fallback);
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEYS.INCIDENTS, JSON.stringify(incidents));
    localStorage.setItem(STORAGE_KEYS.OFFLINE_QUEUE, JSON.stringify(offlineQueue));
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => els.toast.classList.add('hidden'), 3800);
  }

  function getPriorityPillClass(priority) {
    const map = {
      Crítica: 'pill--critical',
      Alta: 'pill--high',
      Media: 'pill--medium',
      Baja: 'pill--neutral',
    };
    return map[priority] || 'pill--neutral';
  }

  function getStatusPillClass(status) {
    if (status === 'Resuelto') return 'pill--ok';
    if (status === 'Falsa alarma') return 'pill--neutral';
    if (status === 'En reparación') return 'pill--high';
    return 'pill--medium';
  }

  // 1. Modo Sol Intenso y Simulación Offline
  function updateNetworkUI() {
    const offline = isSimulatedOffline || !navigator.onLine;
    els.networkDot.className = `status-dot ${offline ? 'status-dot--offline' : 'status-dot--online'}`;
    els.networkText.textContent = offline
      ? 'Sin conexión móvil · Modo respaldo offline activo'
      : 'Conexión activa · Sincronización en tiempo real';
    els.toggleOfflineBtn.setAttribute('aria-pressed', String(offline));
    els.toggleOfflineBtn.textContent = offline ? 'Reconectar red' : 'Simular sin señal';
    renderOfflineQueue();
  }

  els.toggleOfflineBtn.addEventListener('click', () => {
    isSimulatedOffline = !isSimulatedOffline;
    updateNetworkUI();
    if (!isSimulatedOffline && offlineQueue.length > 0) {
      syncOfflineQueue();
    }
  });

  els.toggleContrastBtn.addEventListener('click', () => {
    const active = document.body.classList.toggle('high-contrast');
    els.toggleContrastBtn.setAttribute('aria-pressed', String(active));
    els.toggleContrastBtn.textContent = active ? '☀️ Sol Intenso: ACTIVO' : '☀️ Modo Sol Intenso';
  });

  window.addEventListener('online', () => {
    isSimulatedOffline = false;
    updateNetworkUI();
    if (offlineQueue.length > 0) syncOfflineQueue();
  });

  window.addEventListener('offline', updateNetworkUI);

  // 2. GPS y Detección Antiduplicados
  els.gpsBtn.addEventListener('click', () => {
    els.gpsBtn.disabled = true;
    els.gpsBtn.textContent = 'Ubicando...';

    const applyFallbackGps = () => {
      currentGps = '-12.0489, -77.0412 (Precisión 7m)';
      if (!els.locationInput.value.trim()) {
        els.locationInput.value = 'Av. Los Próceres cdra. 4';
      }
      els.gpsHint.textContent = `GPS capturado: ${currentGps}`;
      els.gpsBtn.disabled = false;
      els.gpsBtn.textContent = '📍 GPS listo';
      checkDuplicates();
    };

    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          currentGps = `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)} (Precisión ${Math.round(pos.coords.accuracy)}m)`;
          els.gpsHint.textContent = `GPS real capturado: ${currentGps}`;
          els.gpsBtn.disabled = false;
          els.gpsBtn.textContent = '📍 GPS listo';
          checkDuplicates();
        },
        applyFallbackGps,
        { timeout: 3000 }
      );
    } else {
      applyFallbackGps();
    }
  });

  function checkDuplicates() {
    const query = els.locationInput.value.trim().toLowerCase();
    if (query.length < 5) {
      els.duplicateAlert.classList.add('hidden');
      matchedDuplicateCode = null;
      return;
    }

    const match = incidents.find(
      (inc) =>
        inc.status !== 'Resuelto' &&
        inc.status !== 'Falsa alarma' &&
        (inc.location.toLowerCase().includes(query) || query.includes(inc.location.toLowerCase().slice(0, 10)))
    );

    if (match) {
      matchedDuplicateCode = match.code;
      els.duplicateText.textContent = `Ticket ${match.code} en "${match.location}" (${match.status}, ETA: ${match.eta}). Puedes sumarte para recibir alertas sin duplicar cuadrillas.`;
      els.duplicateAlert.classList.remove('hidden');
    } else {
      matchedDuplicateCode = null;
      els.duplicateAlert.classList.add('hidden');
    }
  }

  els.locationInput.addEventListener('input', checkDuplicates);

  els.joinDuplicateBtn.addEventListener('click', () => {
    if (!matchedDuplicateCode) return;
    const target = incidents.find((i) => i.code === matchedDuplicateCode);
    if (target) {
      target.supporters += 1;
      saveState();
      renderAll();
      els.trackingCodeInput.value = target.code;
      renderTracking(target.code);
      showToast(`Te uniste al seguimiento del ticket ${target.code} (${target.supporters} vecinos).`);
      document.getElementById('seguimiento').scrollIntoView({ behavior: 'smooth' });
    }
  });

  // 3. Análisis IA Explicable (XAI) sobre foto
  function runExplainableAI(mode, fileName = '') {
    if (mode === 'fuga_grave') {
      currentPhotoAnalysis = {
        priority: 'Crítica',
        confidence: 89,
        eta: 'Hoy, 19:15',
        reasons: [
          `Imagen analizada (${fileName || 'captura_fuga_tuberia.jpg'}): chorro activo y aniego en calzada.`,
          'Criterio ODS 6: pérdida alta de agua potable requiere cierre de válvula prioritario.',
          currentGps ? 'Ubicación GPS validada para despacho directo.' : 'Sugerencia: activa GPS para acelerar la llegada.',
        ],
      };
    } else {
      currentPhotoAnalysis = {
        priority: 'Media',
        confidence: 64,
        eta: 'Hoy, 21:00',
        reasons: [
          `Imagen analizada (${fileName || 'captura_vereda.jpg'}): humedad superficial sin chorro visible.`,
          'Confianza moderada: el técnico puede solicitar confirmación para evitar falsa alarma.',
        ],
      };
    }

    els.aiPhotoPreview.innerHTML = `
      <strong>Pre-análisis IA Explicable:</strong>
      <span class="pill ${getPriorityPillClass(currentPhotoAnalysis.priority)}">${currentPhotoAnalysis.priority}</span>
      (Confianza ${currentPhotoAnalysis.confidence}%)
      <ul>${currentPhotoAnalysis.reasons.map((r) => `<li>${r}</li>`).join('')}</ul>
    `;
    els.aiPhotoPreview.classList.remove('hidden');
  }

  els.photoInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const isCritical = els.incidentType.value === 'fuga_matriz';
    runExplainableAI(isCritical ? 'fuga_grave' : 'vereda', file.name);
  });

  document.querySelectorAll('[data-sim-photo]').forEach((btn) => {
    btn.addEventListener('click', () => runExplainableAI(btn.dataset.simPhoto));
  });

  // 4. Envío de reporte (Online u Offline)
  els.reportForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const location = els.locationInput.value.trim();
    if (!location) {
      showToast('Ingresa la dirección o usa el botón GPS.');
      els.locationInput.focus();
      return;
    }

    const typeLabel = els.incidentType.options[els.incidentType.selectedIndex].text;
    const generatedCode = `AG-${Math.floor(1050 + Math.random() * 8900)}`;

    const defaultPriority = els.incidentType.value === 'fuga_matriz' ? 'Crítica' : 'Alta';
    const ai = currentPhotoAnalysis || {
      priority: defaultPriority,
      confidence: 74,
      eta: 'Hoy, 19:45',
      reasons: [
        `Clasificado inicialmente por tipo de reporte: "${typeLabel}".`,
        currentGps ? 'Ubicación GPS adjunta.' : 'Sin GPS: se recomienda validar referencia exacta.',
      ],
    };

    const newIncident = {
      code: generatedCode,
      type: typeLabel,
      location,
      gps: currentGps || 'Sin GPS confirmado',
      priority: ai.priority,
      status: 'Reportado',
      eta: ai.eta,
      aiConfidence: ai.confidence,
      aiReasons: ai.reasons,
      etaChangeLog: [`Ahora → Estimación inicial (${ai.eta}) según carga actual de cuadrillas.`],
      supporters: 1,
      corrections: [],
      createdAt: 'Hace un momento',
      notes: els.descriptionInput.value.trim(),
    };

    if (isSimulatedOffline || !navigator.onLine) {
      offlineQueue.push(newIncident);
      saveState();
      renderOfflineQueue();
      updateMetrics();
      els.reportFeedback.innerHTML = `
        <div class="alert-box alert-box--warning">
          <div>
            <strong>Guardado en modo sin señal</strong>
            <p>Tu reporte <code>${newIncident.code}</code> quedó respaldado en tu teléfono. Se enviará automáticamente cuando vuelva la conexión.</p>
          </div>
        </div>
      `;
      showToast(`Sin señal: reporte ${newIncident.code} guardado en cola offline.`);
    } else {
      incidents.unshift(newIncident);
      saveState();
      renderAll();
      els.trackingCodeInput.value = newIncident.code;
      renderTracking(newIncident.code);
      els.reportFeedback.innerHTML = `
        <div class="alert-box alert-box--ok">
          <div>
            <strong>¡Reporte registrado con éxito!</strong>
            <p>Tu código oficial de seguimiento es <span class="code-tag">${newIncident.code}</span>.</p>
            <p>Prioridad IA: <strong>${newIncident.priority}</strong> · Reposición estimada: <strong>${newIncident.eta}</strong>.</p>
          </div>
        </div>
      `;
      showToast(`Reporte ${newIncident.code} creado con seguimiento activo.`);
    }

    els.reportForm.reset();
    els.aiPhotoPreview.classList.add('hidden');
    els.duplicateAlert.classList.add('hidden');
    currentPhotoAnalysis = null;
    currentGps = '';
    els.gpsBtn.textContent = '📍 Usar GPS';
  });

  function renderOfflineQueue() {
    if (offlineQueue.length === 0) {
      els.offlineQueuePanel.classList.add('hidden');
      return;
    }
    els.offlineQueuePanel.classList.remove('hidden');
    els.offlineQueueList.innerHTML = offlineQueue
      .map((item) => `<li><code>${item.code}</code> · ${item.location} (${item.priority})</li>`)
      .join('');
  }

  function syncOfflineQueue() {
    if (isSimulatedOffline || !navigator.onLine) {
      showToast('Aún sin conexión. Desactiva "Simular sin señal" para sincronizar.');
      return;
    }
    const count = offlineQueue.length;
    incidents = [...offlineQueue, ...incidents];
    offlineQueue = [];
    saveState();
    renderAll();
    showToast(`Se sincronizaron ${count} reporte(s) pendientes con el servidor.`);
  }

  els.syncNowBtn.addEventListener('click', syncOfflineQueue);

  // 5. Seguimiento Transparente y Corrección Ciudadana
  function renderTracking(codeInput) {
    const cleanCode = codeInput.trim().toUpperCase();
    const inc = incidents.find((i) => i.code.toUpperCase() === cleanCode);

    if (!inc) {
      els.trackingResult.innerHTML = `
        <div class="alert-box alert-box--danger">
          No encontramos el código <strong>${cleanCode}</strong>. Verifica el número o prueba con <code>AG-1042</code>.
        </div>
      `;
      return;
    }

    const correctionsHtml = inc.corrections.length
      ? `<div><strong>Correcciones ciudadanas registradas:</strong><ul>${inc.corrections.map((c) => `<li>${c}</li>`).join('')}</ul></div>`
      : '';

    els.trackingResult.innerHTML = `
      <div class="tracking-card-inner">
        <div class="panel-header">
          <div>
            <span class="code-tag">${inc.code}</span>
            <span class="pill ${getPriorityPillClass(inc.priority)}">Urgencia ${inc.priority}</span>
            <span class="pill ${getStatusPillClass(inc.status)}">${inc.status}</span>
          </div>
          <small>${inc.supporters} vecino(s) siguiendo este ticket</small>
        </div>

        <div>
          <h3 style="margin:0 0 0.25rem;">${inc.location}</h3>
          <p style="margin:0;color:var(--text-muted);">${inc.type} · GPS: ${inc.gps}</p>
          <p style="margin:0.5rem 0 0;"><strong>Reposición estimada:</strong> ${inc.eta} (Confianza IA: ${inc.aiConfidence}%)</p>
        </div>

        <div class="xai-box">
          <h3>Transparencia IA: ¿Por qué esta prioridad y horario?</h3>
          <ul>${inc.aiReasons.map((r) => `<li>${r}</li>`).join('')}</ul>
        </div>

        <div>
          <h3 style="margin:0 0 0.5rem;font-size:1rem;">Historial de cambios de horario</h3>
          <ul class="timeline">
            ${inc.etaChangeLog.map((log) => `<li>${log}</li>`).join('')}
          </ul>
        </div>

        ${correctionsHtml}

        <div class="correction-box">
          <strong>¿El pronóstico falló o el agua aún no vuelve?</strong>
          <p style="margin:0.3rem 0 0.75rem;font-size:0.9rem;color:var(--text-muted);">
            Tu corrección recalibra la estimación y alerta al operador de turno.
          </p>
          <div class="ops-actions">
            <button type="button" class="btn btn--sm btn--danger" data-correct-code="${inc.code}" data-correct-type="sin_agua">
              El agua aún no regresa
            </button>
            <button type="button" class="btn btn--sm btn--outline" data-correct-code="${inc.code}" data-correct-type="fuga_peor">
              La fuga empeoró
            </button>
            <button type="button" class="btn btn--sm btn--secondary" data-correct-code="${inc.code}" data-correct-type="ya_volvio">
              Confirmar que ya volvió el agua
            </button>
          </div>
        </div>
      </div>
    `;
  }

  els.lookupForm.addEventListener('submit', (e) => {
    e.preventDefault();
    renderTracking(els.trackingCodeInput.value);
  });

  document.querySelectorAll('[data-quick-code]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = btn.dataset.quickCode;
      els.trackingCodeInput.value = code;
      renderTracking(code);
    });
  });

  els.trackingResult.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-correct-code]');
    if (!btn) return;
    const code = btn.dataset.correctCode;
    const type = btn.dataset.correctType;
    const inc = incidents.find((i) => i.code === code);
    if (!inc) return;

    const now = new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
    if (type === 'sin_agua') {
      inc.status = 'En reparación';
      inc.eta = 'En revisión por operador (+45 min estimados)';
      inc.corrections.push(`${now} · Vecino reportó que el agua aún no regresa.`);
      inc.etaChangeLog.push(`${now} → Corrección ciudadana recibida: se notificó a supervisión para actualizar hora real.`);
    } else if (type === 'fuga_peor') {
      inc.priority = 'Crítica';
      inc.corrections.push(`${now} · Vecino reportó aumento en el caudal de la fuga.`);
      inc.etaChangeLog.push(`${now} → Prioridad elevada a Crítica por validación vecinal.`);
    } else if (type === 'ya_volvio') {
      inc.status = 'Resuelto';
      inc.eta = `Confirmado por vecinos a las ${now}`;
      inc.corrections.push(`${now} · Vecino confirmó restablecimiento del servicio.`);
    }

    saveState();
    renderAll();
    renderTracking(code);
    showToast(`Corrección registrada en ${code}. Gracias por mejorar el pronóstico.`);
  });

  // 6. Rastreador de Cisternas
  function renderCisternas() {
    const zone = els.cisternaZoneFilter.value;
    const list = zone === 'todos' ? CISTERNAS : CISTERNAS.filter((c) => c.zone === zone);

    els.cisternasGrid.innerHTML = list
      .map(
        (c) => `
        <article class="card">
          <div class="cisterna-card__head">
            <div>
              <span class="code-tag">🚛 ${c.id}</span>
              <h3 style="margin:0.45rem 0 0;">Sector ${c.zone}</h3>
            </div>
            <span class="pill ${c.routeChanged ? 'pill--high' : 'pill--ok'}">${c.status}</span>
          </div>
          <ul class="cisterna-meta">
            <li><strong>Punto:</strong> ${c.point}</li>
            <li><strong>Horario:</strong> ${c.eta}</li>
            <li><strong>Capacidad:</strong> ${c.waterLevel}</li>
          </ul>
          <div class="alert-box ${c.routeChanged ? 'alert-box--warning' : 'alert-box--ok'}" style="margin:0;font-size:0.88rem;">
            ${c.routeNote}
          </div>
        </article>
      `
      )
      .join('');
  }

  els.cisternaZoneFilter.addEventListener('change', renderCisternas);

  // 7. Panel de Cuadrillas y Operadores
  function renderOpsTable() {
    const pFilter = els.opsPriorityFilter.value;
    const sFilter = els.opsStatusFilter.value;
    const q = els.opsSearchInput.value.trim().toLowerCase();

    const filtered = incidents.filter((inc) => {
      const okP = pFilter === 'todas' || inc.priority === pFilter;
      const okS = sFilter === 'todos' || inc.status === sFilter;
      const okQ =
        !q ||
        inc.code.toLowerCase().includes(q) ||
        inc.location.toLowerCase().includes(q) ||
        inc.type.toLowerCase().includes(q);
      return okP && okS && okQ;
    });

    if (filtered.length === 0) {
      els.opsTableBody.innerHTML = `<tr><td colspan="5">No hay incidencias con los filtros seleccionados.</td></tr>`;
      return;
    }

    els.opsTableBody.innerHTML = filtered
      .map(
        (inc) => `
        <tr>
          <td>
            <span class="code-tag">${inc.code}</span><br />
            <strong>${inc.location}</strong><br />
            <small>${inc.type}</small>
          </td>
          <td>
            <span class="pill ${getPriorityPillClass(inc.priority)}">${inc.priority}</span>
            <small style="display:block;margin-top:4px;">IA ${inc.aiConfidence}% · ${inc.gps}</small>
          </td>
          <td>
            <span class="pill ${getStatusPillClass(inc.status)}">${inc.status}</span>
            <small style="display:block;margin-top:4px;">ETA: ${inc.eta}</small>
          </td>
          <td><strong>${inc.supporters}</strong> vecino(s)</td>
          <td>
            <div class="ops-actions">
              <button type="button" class="btn btn--sm btn--secondary" data-ops-action="En reparación" data-ops-code="${inc.code}">
                En obra
              </button>
              <button type="button" class="btn btn--sm btn--primary" data-ops-action="Resuelto" data-ops-code="${inc.code}">
                Resolver
              </button>
              <button type="button" class="btn btn--sm btn--outline" data-ops-action="Falsa alarma" data-ops-code="${inc.code}">
                Falsa alarma
              </button>
            </div>
          </td>
        </tr>
      `
      )
      .join('');
  }

  [els.opsPriorityFilter, els.opsStatusFilter, els.opsSearchInput].forEach((el) => {
    el.addEventListener('input', renderOpsTable);
  });

  els.opsTableBody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ops-action]');
    if (!btn) return;
    const code = btn.dataset.opsCode;
    const newStatus = btn.dataset.opsAction;
    const inc = incidents.find((i) => i.code === code);
    if (!inc) return;

    const now = new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
    inc.status = newStatus;
    if (newStatus === 'Falsa alarma') {
      inc.eta = 'Descartado en validación de campo';
      inc.etaChangeLog.push(`${now} → Técnico marcó como falsa alarma (sin fuga real en vía pública).`);
    } else if (newStatus === 'Resuelto') {
      inc.eta = `Restablecido a las ${now}`;
      inc.etaChangeLog.push(`${now} → Cuadrilla cerró reparación y restableció flujo.`);
    } else {
      inc.etaChangeLog.push(`${now} → Cuadrilla inició intervención en sitio.`);
    }

    saveState();
    renderAll();
    if (els.trackingCodeInput.value.trim().toUpperCase() === code) {
      renderTracking(code);
    }
    showToast(`Ticket ${code} actualizado a "${newStatus}".`);
  });

  function updateMetrics() {
    const activeCount = incidents.filter((i) => i.status !== 'Resuelto' && i.status !== 'Falsa alarma').length;
    els.metricActive.textContent = String(activeCount);
    els.metricQueue.textContent = String(offlineQueue.length);
  }

  function renderAll() {
    updateMetrics();
    renderOfflineQueue();
    renderCisternas();
    renderOpsTable();
  }

  // Inicialización
  updateNetworkUI();
  renderAll();
  renderTracking('AG-1042');
})();