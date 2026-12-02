'use strict';

const byId = id => document.getElementById(id);
const SMALL_WORDS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y']);
const titleCase = text => String(text ?? '').toLowerCase().replace(/\S+/g, (w, i) => (i > 0 && SMALL_WORDS.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1));
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// ---------- Mapa y mapas base (sin API key) ----------
const map = L.map('map', {zoomControl: false}).setView([-37.08, -72.57], 11);
map.attributionControl.setPrefix('Municipalidad de Yumbel · <a href="https://leafletjs.com">Leaflet</a>');
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const basemaps = {
  osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: OSM_ATTR}),
  satelite: L.layerGroup([
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, attribution: 'Imágenes &copy; Esri, Maxar, Earthstar Geographics'
    }),
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {maxZoom: 19})
  ]),
  topografico: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Tiles &copy; Esri'
  })
};
let currentBasemap = basemaps.osm.addTo(map);
document.querySelectorAll('input[name="mapa-base"]').forEach(input => input.addEventListener('change', () => {
  if (!input.checked || !basemaps[input.value]) return;
  map.removeLayer(currentBasemap);
  currentBasemap = basemaps[input.value].addTo(map);
}));

L.control.zoom({position: 'topleft', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar'}).addTo(map);
const HomeControl = L.Control.extend({
  options: {position: 'topleft'},
  onAdd() {
    const box = L.DomUtil.create('div', 'leaflet-bar home-control');
    box.innerHTML = '<button type="button" title="Ver toda la comuna" aria-label="Ver toda la comuna"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 10v9h11v-9"/></svg></button>';
    L.DomEvent.disableClickPropagation(box);
    box.querySelector('button').addEventListener('click', fitAll);
    return box;
  }
});
new HomeControl().addTo(map);
L.control.scale({imperial: false, position: 'bottomleft'}).addTo(map);

map.createPane('unidades').style.zIndex = 350;
map.createPane('limite').style.zIndex = 410;
map.createPane('juntas').style.zIndex = 450;
map.getPane('limite').style.pointerEvents = 'none';

const layers = {limite: L.featureGroup().addTo(map), unidades: L.featureGroup().addTo(map), juntas: L.featureGroup().addTo(map)};
const ready = {limite: false, unidades: false, juntas: false};
const labels = [];
const searchIndex = [];
let transparency = 50;
let userNavigated = false;
let labelFrame;
map.on('dragstart zoomstart', () => {userNavigated = true;});

function fitAll() {
  const bounds = L.latLngBounds([]);
  for (const key of ['limite', 'juntas']) {
    const extent = layers[key].getBounds();
    if (extent.isValid()) bounds.extend(extent);
  }
  if (bounds.isValid()) map.fitBounds(bounds, {padding: [30, 30]});
}

// ---------- Panel de capas ----------
function setCard(open) {
  byId('capas').hidden = !open;
  byId('abrir-capas').hidden = open;
  byId('abrir-capas').setAttribute('aria-expanded', String(open));
  if (open) byId('cerrar-capas').focus();
}
byId('abrir-capas').addEventListener('click', () => setCard(true));
byId('cerrar-capas').addEventListener('click', () => {setCard(false); byId('abrir-capas').focus();});

function syncLayers() {
  for (const key of Object.keys(layers)) {
    const visible = byId(key).checked;
    if (visible && !map.hasLayer(layers[key])) layers[key].addTo(map);
    if (!visible && map.hasLayer(layers[key])) map.removeLayer(layers[key]);
  }
  byId('nombres-unidades').disabled = !ready.unidades || !byId('unidades').checked;
  byId('transparencia').disabled = !ready.unidades || !byId('unidades').checked;
  byId('nombres-juntas').disabled = !ready.juntas || !byId('juntas').checked;
  scheduleLabels();
}
for (const id of ['limite', 'unidades', 'juntas', 'nombres-unidades', 'nombres-juntas']) {
  byId(id).addEventListener('change', syncLayers);
}
byId('transparencia').addEventListener('input', event => {
  transparency = Number(event.target.value);
  byId('valor-transparencia').value = `${transparency}%`;
  layers.unidades.eachLayer(group => {
    if (group instanceof L.GeoJSON) group.setStyle({fillOpacity: 1 - transparency / 100});
  });
});

// ---------- Etiquetas permanentes sin superposición ----------
function addLabel(layer, name, kind, priority) {
  layer.bindTooltip(escapeHtml(name), {permanent: true, direction: kind === 'unidades' ? 'center' : 'right',
    className: kind === 'unidades' ? 'label-unidad' : 'label-punto', opacity: 1,
    offset: kind === 'unidades' ? [0, 0] : [9, 0], interactive: false});
  labels.push({layer, kind, priority});
}
function overlaps(a, b, pad = 4) {
  return a.left < b.right + pad && a.right + pad > b.left && a.top < b.bottom + pad && a.bottom + pad > b.top;
}
function layoutLabels() {
  const occupied = [];
  const view = map.getContainer().getBoundingClientRect();
  for (const item of [...labels].sort((a, b) => b.priority - a.priority)) {
    const element = item.layer.getTooltip()?.getElement();
    if (!element) continue;
    const enabled = byId(item.kind).checked && byId(`nombres-${item.kind}`).checked;
    element.classList.remove('label-hidden');
    const rect = element.getBoundingClientRect();
    const onScreen = rect.right > view.left && rect.left < view.right && rect.bottom > view.top && rect.top < view.bottom;
    const visible = enabled && onScreen && !occupied.some(other => overlaps(rect, other));
    element.classList.toggle('label-hidden', !visible);
    if (visible) occupied.push(rect);
  }
}
function scheduleLabels() {cancelAnimationFrame(labelFrame); labelFrame = requestAnimationFrame(layoutLabels);}
map.on('zoomend moveend resize', scheduleLabels);

// ---------- Buscador ----------
// Todas las juntas empiezan con "JJ.VV", "JJVV" o "Junta de vecinos": se ignora ese prefijo
// y el número, para que baste con escribir el nombre propio (por ejemplo, "tomeco").
const PREFIX = /^\s*(\d+)?\s*[.)\-]?\s*(?:j\.?\s*j\.?\s*v\.?\s*v\.?|juntas?\s+de\s+vecinos)?\.?\s*/i;
const normalize = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['jj', 'vv', 'jjvv', 'junta', 'juntas', 'de', 'vecinos', 'la', 'el', 'los', 'las', 'del', 'y']);
function splitJuntaName(raw) {
  const match = String(raw).match(PREFIX);
  const number = match?.[1] ? String(Number(match[1])) : '';
  const name = String(raw).slice(match ? match[0].length : 0).replace(/\s+/g, ' ').trim() || String(raw).trim();
  return {number, name};
}
function queryTokens(query) {
  const tokens = normalize(query).split(' ').filter(Boolean);
  const useful = tokens.filter(t => !STOP.has(t));
  return useful.length ? useful : tokens.filter(t => !['jj', 'vv', 'jjvv'].includes(t));
}
function scoreEntry(entry, tokens) {
  if (!tokens.length) return 0;
  if (tokens.length === 1 && /^\d+$/.test(tokens[0])) return entry.number === tokens[0] ? 100 : 0;
  let score = 0;
  for (const token of tokens) {
    if (entry.words.some(w => w === token)) score += 30;
    else if (entry.words.some(w => w.startsWith(token))) score += 20;
    else if (entry.key.includes(token)) score += 10;
    else if (entry.extraWords.some(w => w.startsWith(token))) score += 4;
    else return 0;
  }
  if (entry.key.startsWith(tokens.join(' '))) score += 15;
  return score + (entry.kind === 'junta' ? 2 : 0);
}
function highlight(name, tokens) {
  let html = escapeHtml(name);
  const plain = normalize(name);
  const token = tokens.find(t => !/^\d+$/.test(t) && plain.includes(t));
  if (!token) return html;
  // Marca la primera coincidencia respetando tildes del texto original.
  const chars = [...name];
  const folded = chars.map(c => normalize(c) || ' ');
  for (let i = 0; i < chars.length; i++) {
    let j = i, k = 0;
    while (j < chars.length && k < token.length) {
      const f = folded[j];
      if (f === ' ' && token[k] !== ' ') break;
      if (f !== token.slice(k, k + f.length)) break;
      k += f.length; j++;
    }
    if (k === token.length && (i === 0 || folded[i - 1] === ' ')) {
      return escapeHtml(chars.slice(0, i).join('')) + '<mark>' + escapeHtml(chars.slice(i, j).join('')) + '</mark>' + escapeHtml(chars.slice(j).join(''));
    }
  }
  return html;
}

const input = byId('buscar');
const list = byId('resultados');
let matches = [];
let active = -1;
function renderResults() {
  const tokens = queryTokens(input.value);
  if (!input.value.trim()) {closeResults(); return;}
  matches = searchIndex.map(entry => ({entry, score: scoreEntry(entry, tokens)}))
    .filter(m => m.score > 0).sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name, 'es')).slice(0, 8)
    .map(m => m.entry);
  active = matches.length ? 0 : -1;
  list.innerHTML = matches.length
    ? matches.map((m, i) => `<li role="option" id="op-${i}" data-i="${i}" aria-selected="${i === active}"><span class="r-name">${highlight(m.name, tokens)}</span><span class="r-meta">${escapeHtml(m.meta)}</span></li>`).join('')
    : '<li class="empty" role="option" aria-disabled="true">No encontramos esa junta. Prueba con otra parte del nombre.</li>';
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-activedescendant', active >= 0 ? `op-${active}` : '');
}
function closeResults() {
  list.hidden = true; list.innerHTML = ''; matches = []; active = -1;
  input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
}
function moveActive(step) {
  if (!matches.length) return;
  active = (active + step + matches.length) % matches.length;
  list.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
  list.querySelector(`#op-${active}`)?.scrollIntoView({block: 'nearest'});
  input.setAttribute('aria-activedescendant', `op-${active}`);
}
function choose(entry) {
  if (!entry) return;
  input.value = entry.name;
  closeResults();
  input.blur();
  setCard(false);
  if (!byId(entry.layerKey).checked) {byId(entry.layerKey).checked = true; syncLayers();}
  entry.go();
}
input.addEventListener('input', renderResults);
input.addEventListener('focus', () => {if (input.value.trim()) renderResults();});
input.addEventListener('keydown', event => {
  if (event.key === 'ArrowDown') {event.preventDefault(); moveActive(1);}
  else if (event.key === 'ArrowUp') {event.preventDefault(); moveActive(-1);}
  else if (event.key === 'Enter') {event.preventDefault(); choose(matches[active]);}
  else if (event.key === 'Escape') {closeResults();}
});
list.addEventListener('mousedown', event => event.preventDefault());
list.addEventListener('click', event => {
  const item = event.target.closest('li[data-i]');
  if (item) choose(matches[Number(item.dataset.i)]);
});
input.addEventListener('blur', () => setTimeout(closeResults, 120));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !byId('capas').hidden) {setCard(false); byId('abrir-capas').focus();}
});
function addToIndex(entry) {
  entry.key = normalize(entry.name);
  entry.words = entry.key.split(' ').filter(Boolean);
  entry.extraWords = normalize((entry.extra || []).join(' ')).split(' ').filter(w => w && !STOP.has(w));
  searchIndex.push(entry);
}

// ---------- Carga de datos ----------
async function getJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`No se pudo leer ${path} (${response.status}).`);
  const data = await response.json();
  if (data.type !== 'FeatureCollection' || !data.features?.length) throw new Error('La capa está vacía o tiene un formato incorrecto.');
  return data;
}
function finishLayer(key) {ready[key] = true; byId(key).disabled = false; syncLayers();}
const failures = [];
function showError(label, error) {
  console.error(label, error);
  failures.push(label);
  const notice = byId('aviso');
  notice.hidden = false;
  notice.classList.add('error');
  notice.textContent = `No se pudo cargar ${failures.join(' ni ')}. Recarga la página para intentarlo de nuevo.`;
}

async function loadBoundary() {
  const data = await getJson('data/limite_yumbel.geojson');
  L.geoJSON(data, {pane: 'limite', interactive: false,
    style: {color: '#183f4b', weight: 2.8, opacity: 1, fill: false}}).addTo(layers.limite);
  finishLayer('limite');
}

async function loadUnits() {
  const data = await getJson('data/unidades_vecinales.geojson');
  const unitLayer = L.geoJSON(data, {
    pane: 'unidades',
    style: feature => ({color: feature.properties.color, weight: 1.5, opacity: 1,
      fillColor: feature.properties.color, fillOpacity: 1 - transparency / 100}),
    onEachFeature: (feature, layer) => {
      const p = feature.properties;
      const nombre = titleCase(p.nombre);
      layer.bindPopup(`<div class="popup-head"><span class="popup-title">${escapeHtml(nombre)}</span><span class="popup-meta">Unidad vecinal ${escapeHtml(p.codigo)} · Yumbel</span></div>`, {maxWidth: 300});
      layer.on('mouseover', () => layer.setStyle({weight: 3}));
      layer.on('mouseout', () => layer.setStyle({weight: 1.5}));
      layer.bindTooltip(`${escapeHtml(nombre)} · UV ${escapeHtml(p.codigo)}`, {sticky: true, className: 'hover-label'});
      const anchor = L.circleMarker([p.etiqueta_lat, p.etiqueta_lng], {radius: 0, stroke: false, fill: false, interactive: false, pane: 'unidades'}).addTo(layers.unidades);
      addLabel(anchor, p.nombre, 'unidades', 100000 + p.area_km2);
      addToIndex({kind: 'unidad', layerKey: 'unidades', name: nombre, meta: `Unidad vecinal ${p.codigo}`,
        number: '', extra: [`uv ${p.codigo}`],
        go: () => {map.fitBounds(layer.getBounds(), {padding: [40, 40], maxZoom: 16, animate: false}); layer.openPopup();}});
    }
  });
  unitLayer.addTo(layers.unidades);
  byId('cantidad-unidades').textContent = data.features.length;
  finishLayer('unidades');
}

// Conserva las tablas de las fichas del KMZ y elimina contenido ejecutable.
function cleanDescription(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('script,iframe,object,embed,form,input,button,link,meta,style,svg,math').forEach(el => el.remove());
  template.content.querySelectorAll('*').forEach(el => {
    for (const attr of [...el.attributes]) {
      if (attr.name.startsWith('on') || ['srcdoc', 'srcset'].includes(attr.name)) el.removeAttribute(attr.name);
      if (['href', 'src', 'action', 'xlink:href'].includes(attr.name) && !/^https?:\/\//i.test(attr.value)) el.removeAttribute(attr.name);
      if (attr.name === 'style' && /url\s*\(|expression\s*\(/i.test(attr.value)) el.removeAttribute('style');
    }
    if (el.tagName === 'A') {el.target = '_blank'; el.rel = 'noopener noreferrer';}
  });
  // El encabezado "FICHA JJ.VV" repite el título de la ventana.
  const firstRow = template.content.querySelector('tr');
  if (firstRow && /FICHA\s+JJ\.?VV/i.test(firstRow.textContent)) firstRow.remove();
  return template.innerHTML;
}
function fichaValue(html, label) {
  const match = html.match(new RegExp(`>${label}</td><td>(.*?)</td>`));
  if (!match) return '';
  const div = document.createElement('div');
  div.innerHTML = match[1];
  const text = div.textContent.trim();
  return text === 'Sin información' ? '' : text;
}

async function loadJuntas() {
  const response = await fetch('JuntasDeVecinos.kmz');
  if (!response.ok) throw new Error('No se pudo leer el registro de juntas.');
  const zip = await JSZip.loadAsync(await response.arrayBuffer());
  const kmlName = Object.keys(zip.files).find(name => name.toLowerCase().endsWith('.kml'));
  if (!kmlName) throw new Error('El KMZ no contiene un KML.');
  const parsed = omnivore.kml.parse(await zip.files[kmlName].async('string'));
  let count = 0;
  parsed.eachLayer(source => {
    if (!source.getLatLng) return;
    const p = source.feature?.properties || {};
    const {number, name} = splitJuntaName(p.name || 'Junta sin nombre');
    const latlng = source.getLatLng();
    const description = p.description || '';
    const marker = L.circleMarker(latlng, {pane: 'juntas', radius: 5.5, color: '#ffffff', weight: 1.7,
      fillColor: '#b83b4b', fillOpacity: 1, bubblingMouseEvents: false}).addTo(layers.juntas);
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${latlng.lat},${latlng.lng}`;
    const meta = number ? `Junta de vecinos N° ${number}` : 'Junta de vecinos';
    marker.bindPopup(`<div class="popup-head"><span class="popup-title">${escapeHtml(name)}</span><span class="popup-meta">${meta}</span></div><a class="btn-maps" href="${mapsUrl}" target="_blank" rel="noopener noreferrer">Ver en Google Maps</a><div class="popup-description">${cleanDescription(description)}</div>`, {maxWidth: 480, autoPanPaddingTopLeft: [20, 120]});
    addLabel(marker, name, 'juntas', 1000 - count);
    marker.on('mouseover', () => {
      marker.setStyle({radius: 8, weight: 2});
      const tooltip = marker.getTooltip();
      tooltip?.getElement()?.classList.remove('label-hidden');
      tooltip?.bringToFront();
    });
    marker.on('mouseout', () => {marker.setStyle({radius: 5.5, weight: 1.7}); scheduleLabels();});
    addToIndex({kind: 'junta', layerKey: 'juntas', name, number, meta: number ? `N° ${number}` : 'Junta',
      extra: [fichaValue(description, 'Nombre JJ.VV'), fichaValue(description, 'Dirección / sede')],
      go: () => {map.setView(latlng, Math.max(map.getZoom(), 15), {animate: false}); marker.openPopup();}});
    count++;
  });
  if (!count) throw new Error('El registro no contiene puntos.');
  byId('cantidad-juntas').textContent = count;
  finishLayer('juntas');
}

async function init() {
  const tasks = [['el límite comunal', loadBoundary], ['las unidades vecinales', loadUnits], ['las juntas de vecinos', loadJuntas]];
  await Promise.all(tasks.map(async ([name, loader]) => {try {await loader();} catch (error) {showError(name, error);}}));
  if (!userNavigated) fitAll();
  if (!failures.length) byId('aviso').hidden = true;
  syncLayers();
}
syncLayers();
init();
