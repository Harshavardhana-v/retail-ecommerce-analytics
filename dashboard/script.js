const API_URL = "http://localhost:5000/api/top-products";
let salesChart = null;
let previousEventCount = null;
let eventHistory = [];
let recentEvents = [];\nlet liveUpdatesPaused = false;

function updateClock() {
  const now = new Date();
  const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  document.getElementById("systemTime").textContent = time;
  document.getElementById("footerTime").textContent = now.toLocaleDateString([], { month: "short", day: "numeric" }) + " " + time;
}
updateClock();
setInterval(updateClock, 1000);

function updateApiLatency(duration, failed) {
  const wrapper = document.getElementById("apiLatency");
  const value = document.getElementById("latencyValue");
  if (!wrapper || !value) return;
  const milliseconds = Math.round(duration);
  value.textContent = failed ? "API error" : milliseconds + " ms";
  wrapper.classList.toggle("is-error", failed);
  wrapper.classList.toggle("is-slow", !failed && milliseconds >= 800);
  wrapper.title = failed ? "The latest analytics API request failed." : "Last API response took " + milliseconds + " ms.";
}

async function fetchDashboardData() {
  const requestStartedAt = performance.now();
  try {
    const response = await fetch(API_URL, { cache: "no-store" });
    if (!response.ok) throw new Error("Analytics API returned " + response.status);
    const data = await response.json();
    updateApiLatency(performance.now() - requestStartedAt, false);

    document.getElementById("status").textContent = "LIVE";
    document.getElementById("window").textContent = `${data.window_minutes ?? 60} min`;
    document.getElementById("events").textContent = formatNumber(data.total_events_in_window);
    document.getElementById("totalEvents").textContent = formatNumber(data.total_events_received);
    document.getElementById("updated").textContent = formatTime(data.generated_at);

    const notification = document.getElementById("eventNotification");
    const currentCount = Number(data.total_events_received) || 0;
    if (previousEventCount === null) {
      notification.innerHTML = '<span class="notice-symbol">✓</span><span>Analytics API connected — ' + formatNumber(currentCount) + ' events received.</span>';
    } else {
      const difference = currentCount - previousEventCount;
      notification.innerHTML = difference > 0
        ? '<span class="notice-symbol">↗</span><span>' + formatNumber(difference) + ' new event(s) received — stream is active.</span>'
        : '<span class="notice-symbol">✓</span><span>Stream connected — listening for new purchase events.</span>';
    }

    const products = data.top_products || [];
    updateChart(products);
    updateTable(products);
    updateMixChart(products);

    if (data.latest_event) {
      updateLatestEvent(data.latest_event);
      addEventToStream(data.latest_event);
    }

    updateActivity(currentCount, previousEventCount);
    previousEventCount = currentCount;
  } catch (error) {
    updateApiLatency(performance.now() - requestStartedAt, true);
    console.error("Dashboard error:", error);
    document.getElementById("status").textContent = "OFFLINE";
    document.getElementById("eventNotification").innerHTML =
      '<span class="notice-symbol">!</span><span>Could not reach analytics API. Check that Flask is running at localhost:5000.</span>';
  }
}

function formatNumber(value) {
  if (value === null || value === undefined || value === "") return "—";
  return Number(value).toLocaleString();
}
function formatTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function updateChart(products) {
  const labels = products.map(product => product.product_name || "Unknown product");
  const values = products.map(product => Number(product.units_sold) || 0);
  const ctx = document.getElementById("salesChart").getContext("2d");
  if (!salesChart) {
    salesChart = new Chart(ctx, {
      type: "bar",
      data: { labels, datasets: [{
        label: "Units sold", data: values, borderWidth: 0, borderRadius: 5,
        barThickness: "flex", maxBarThickness: 18,
        backgroundColor: "rgba(124, 140, 255, 0.72)",
        hoverBackgroundColor: "rgba(151, 163, 255, 0.96)"
      }] },
      options: {
        indexAxis: "y", responsive: true, maintainAspectRatio: false,
        animation: { duration: 350 },
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: "#0b1020", titleColor: "#eef2ff", bodyColor: "#c6d0e4", borderColor: "#34415e", borderWidth: 1, padding: 11, displayColors: false }
        },
        scales: {
          x: { beginAtZero: true, grid: { color: "rgba(135, 151, 183, 0.10)" }, border: { display: false }, ticks: { color: "#71809b", font: { family: "DM Sans", size: 10 } } },
          y: { grid: { display: false }, border: { display: false }, ticks: { color: "#b5c0d5", font: { family: "DM Sans", size: 10 } } }
        }
      }
    });
  } else {
    salesChart.data.labels = labels;
    salesChart.data.datasets[0].data = values;
    salesChart.update("none");
  }
}

let allProducts = [];
let currentProductPage = 1;
const productPageSize = 10;
let productSearchTerm = "";
let productSortMode = "units-desc";

function updateTable(products) {
  allProducts = Array.isArray(products) ? products.slice() : [];
  currentProductPage = 1;
  renderProductTable();
}

function getFilteredProducts() {
  const search = productSearchTerm.trim().toLowerCase();
  const filtered = allProducts.filter(product =>
    String(product.product_name || "Unknown product").toLowerCase().includes(search) ||
    String(product.product_id ?? "").toLowerCase().includes(search)
  );
  return filtered.sort((a, b) => {
    if (productSortMode === "units-asc") return (Number(a.units_sold) || 0) - (Number(b.units_sold) || 0);
    if (productSortMode === "name-asc") return String(a.product_name || "").localeCompare(String(b.product_name || ""));
    if (productSortMode === "id-asc") return String(a.product_id ?? "").localeCompare(String(b.product_id ?? ""), undefined, { numeric: true });
    return (Number(b.units_sold) || 0) - (Number(a.units_sold) || 0);
  });
}

function renderProductTable() {
  const table = document.getElementById("productTable");
  const filtered = getFilteredProducts();
  const totalUnits = filtered.reduce((sum, product) => sum + (Number(product.units_sold) || 0), 0);
  const totalPages = Math.max(1, Math.ceil(filtered.length / productPageSize));
  currentProductPage = Math.min(Math.max(1, currentProductPage), totalPages);
  const startIndex = (currentProductPage - 1) * productPageSize;
  const visible = filtered.slice(startIndex, startIndex + productPageSize);
  table.innerHTML = "";
  if (!visible.length) {
    table.innerHTML = '<tr><td colspan="5" class="table-empty">No matching products. Try another search.</td></tr>';
  } else {
    visible.forEach((product, index) => {
      const row = document.createElement("tr");
      const rank = startIndex + index + 1;
      const share = totalUnits > 0 ? ((Number(product.units_sold) || 0) / totalUnits * 100).toFixed(1) : "0.0";
      row.innerHTML = `<td class="rank ${rank <= 3 ? "top" : ""}">${String(rank).padStart(2, "0")}</td><td class="product-name">${escapeHtml(product.product_name || "Unknown product")}</td><td class="product-id">#${escapeHtml(product.product_id ?? "—")}</td><td class="units">${formatNumber(product.units_sold)}</td><td class="share">${share}%</td>`;
      table.appendChild(row);
    });
  }
  const count = document.getElementById("tableResultCount");
  if (count) count.textContent = `${filtered.length} product${filtered.length === 1 ? "" : "s"}`;
  const summary = document.getElementById("pageSummary");
  if (summary) summary.textContent = filtered.length ? `Showing ${startIndex + 1}–${Math.min(startIndex + visible.length, filtered.length)} of ${filtered.length}` : "Showing 0 products";
  const prev = document.getElementById("prevPage");
  const next = document.getElementById("nextPage");
  if (prev) prev.disabled = currentProductPage <= 1;
  if (next) next.disabled = currentProductPage >= totalPages;
}

const productSearchInput = document.getElementById("productSearch");
const productSortSelect = document.getElementById("productSort");
const previousPageButton = document.getElementById("prevPage");
const nextPageButton = document.getElementById("nextPage");
if (productSearchInput) productSearchInput.addEventListener("input", () => { productSearchTerm = productSearchInput.value; currentProductPage = 1; renderProductTable(); });
if (productSortSelect) productSortSelect.addEventListener("change", () => { productSortMode = productSortSelect.value; currentProductPage = 1; renderProductTable(); });
if (previousPageButton) previousPageButton.addEventListener("click", () => { currentProductPage--; renderProductTable(); });
if (nextPageButton) nextPageButton.addEventListener("click", () => { currentProductPage++; renderProductTable(); });

function updateLatestEvent(event) {
  document.getElementById("latestProduct").textContent = event.product_name || "Unknown product";
  document.getElementById("latestProductId").textContent = event.product_id ?? "—";
  document.getElementById("latestQuantity").textContent = event.quantity ?? 1;
  document.getElementById("latestTime").textContent = formatTime(event.event_time);
}

function addEventToStream(event) {
  if (!event) return;
  const eventKey = `${event.product_id}-${event.event_time}`;
  if (recentEvents.some(item => item.key === eventKey)) return;
  recentEvents.unshift({ key: eventKey, product_name: event.product_name || "Unknown product", event_time: event.event_time });
  recentEvents = recentEvents.slice(0, 8);
  renderEventStream();
}

function renderEventStream() {
  const container = document.getElementById("eventList");
  document.getElementById("streamCount").textContent = `${recentEvents.length} recent`;
  if (!recentEvents.length) {
    container.innerHTML = '<div class="empty-state">Waiting for events…</div>';
    return;
  }
  container.innerHTML = recentEvents.map(event => `
    <div class="event-item"><span class="event-dot"></span><span class="event-name">${escapeHtml(event.product_name)}</span><span class="event-time">${formatTime(event.event_time)}</span></div>`
  ).join("");
}

function updateActivity(currentCount, previousCount) {
  const newEvents = previousCount === null ? 0 : Math.max(0, currentCount - previousCount);
  eventHistory.push(newEvents);
  if (eventHistory.length > 30) eventHistory = eventHistory.slice(-30);
  const container = document.getElementById("activityBars");
  const max = Math.max(...eventHistory, 1);
  container.innerHTML = eventHistory.map(value => {
    const height = Math.max(5, (value / max) * 100);
    return `<div class="activity-bar" style="height:${height}%" title="${value} new events"></div>`;
  }).join("");
}

function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

fetchDashboardData();
setInterval(() => { if (!liveUpdatesPaused) fetchDashboardData(); }, 8000);

// Keep the workspace navigation in sync with the section currently in view.
const workspaceLinks = [...document.querySelectorAll('.nav-link[href^="#"]')];
const workspaceSections = workspaceLinks
  .map(link => document.querySelector(link.getAttribute('href')))
  .filter(Boolean);
if ('IntersectionObserver' in window && workspaceSections.length) {
  const sectionObserver = new IntersectionObserver(entries => {
    const visible = entries.filter(entry => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (!visible) return;
    workspaceLinks.forEach(link => {
      const active = link.getAttribute('href') === '#' + visible.target.id;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }, { rootMargin: '-18% 0px -62% 0px', threshold: [0, 0.15, 0.4] });
  workspaceSections.forEach(section => sectionObserver.observe(section));
}


// Theme preference is saved locally so the dashboard remembers the user's choice.
const themeToggle = document.getElementById('themeToggle');
const themeIcon = document.getElementById('themeIcon');
function applyTheme(theme) {
  const light = theme === 'light';
  document.body.classList.toggle('light-theme', light);
  if (themeIcon) themeIcon.textContent = light ? '☾' : '☼';
  if (themeToggle) themeToggle.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
  if (themeToggle) themeToggle.setAttribute('title', light ? 'Switch to dark theme' : 'Switch to light theme');
}
let savedTheme = 'dark';
try { savedTheme = localStorage.getItem('retail-pulse-theme') || 'dark'; } catch (_) {}
applyTheme(savedTheme);
if (themeToggle) {
  themeToggle.addEventListener('click', () => {
    const nextTheme = document.body.classList.contains('light-theme') ? 'dark' : 'light';
    applyTheme(nextTheme);
    try { localStorage.setItem('retail-pulse-theme', nextTheme); } catch (_) {}
  });
}


// Export the currently displayed leaderboard without requiring a backend route.
const exportCsvButton = document.getElementById('exportCsv');
if (exportCsvButton) {
  exportCsvButton.addEventListener('click', () => {
    const products = getFilteredProducts();
    const totalUnits = products.reduce((sum, product) => sum + (Number(product.units_sold) || 0), 0);
    const rows = products.map((product, index) => {
      const units = Number(product.units_sold) || 0;
      const share = totalUnits ? (units / totalUnits * 100).toFixed(1) + '%' : '0.0%';
      return [String(index + 1).padStart(2, '0'), product.product_name || 'Unknown product', product.product_id ?? '—', formatNumber(units), share];
    });
    if (!rows.length) {
      const notification = document.getElementById('eventNotification');
      notification.innerHTML = '<span class="notice-symbol">!</span><span>No product rankings available to export yet. Wait for the dashboard data to load.</span>';
      return;
    }
    const headers = ['Rank', 'Product', 'Product ID', 'Units Sold', 'Sales Share'];
    const csvCell = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
    const csv = [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\\r\\n');
    const blob = new Blob(['\\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'retail-pulse-filtered-product-rankings.csv';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    exportCsvButton.textContent = '✓ CSV downloaded';
    window.setTimeout(() => { exportCsvButton.innerHTML = '↓ Export CSV'; }, 2200);
  });
}


// Show a compact product-mix doughnut chart alongside a readable legend.
let mixChart = null;
function updateMixChart(products) {
  const canvas = document.getElementById('mixChart');
  const legend = document.getElementById('mixLegend');
  if (!canvas || !legend) return;
  const top = (products || []).slice(0, 6);
  const labels = top.map(product => product.product_name || 'Unknown product');
  const values = top.map(product => Math.max(0, Number(product.units_sold) || 0));
  const colors = ['#7c8cff', '#43d6a2', '#f4b860', '#b19aff', '#4bc7e8', '#f28aa8'];
  if (!values.some(value => value > 0)) {
    legend.innerHTML = '<div class="empty-state">No product mix data available yet.</div>';
    if (mixChart) { mixChart.destroy(); mixChart = null; }
    return;
  }
  if (mixChart) {
    mixChart.data.labels = labels;
    mixChart.data.datasets[0].data = values;
    mixChart.update('none');
  } else {
    mixChart = new Chart(canvas.getContext('2d'), {
      type: 'doughnut',
      data: { labels, datasets: [{ data: values, backgroundColor: colors, borderColor: '#111a2d', borderWidth: 3, hoverOffset: 7 }] },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '66%',
        plugins: { legend: { display: false }, tooltip: { backgroundColor: '#0b1020', titleColor: '#eef2ff', bodyColor: '#c6d0e4', borderColor: '#34415e', borderWidth: 1, padding: 10 } }
      }
    });
  }
  const total = values.reduce((sum, value) => sum + value, 0);
  legend.innerHTML = top.map((product, index) => {
    const value = values[index];
    const share = total ? (value / total * 100).toFixed(1) : '0.0';
    return '<div class="mix-legend-item"><span class="mix-legend-swatch" style="background:' + colors[index] + '"></span><span class="mix-legend-name" title="' + escapeHtml(labels[index]) + '">' + escapeHtml(labels[index]) + '</span><span class="mix-legend-value">' + share + '%</span></div>';
  }).join('');
}


// Manual refresh button shares the same API fetch as the timed refresh loop.
const manualRefreshButton = document.getElementById('manualRefresh');
if (manualRefreshButton) {
  manualRefreshButton.addEventListener('click', async () => {
    if (manualRefreshButton.disabled) return;
    manualRefreshButton.disabled = true;
    manualRefreshButton.classList.add('is-loading');
    manualRefreshButton.innerHTML = '<span>↻</span> Refreshing…';
    try {
      await fetchDashboardData();
    } finally {
      manualRefreshButton.disabled = false;
      manualRefreshButton.classList.remove('is-loading');
      manualRefreshButton.innerHTML = '<span>↻</span> Refresh now';
    }
  });
}


// Pause background refresh to inspect a stable analytics snapshot.
const liveToggle = document.getElementById('liveToggle');
if (liveToggle) {
  liveToggle.addEventListener('click', () => {
    liveUpdatesPaused = !liveUpdatesPaused;
    liveToggle.classList.toggle('is-paused', liveUpdatesPaused);
    liveToggle.setAttribute('aria-pressed', String(!liveUpdatesPaused));
    liveToggle.innerHTML = liveUpdatesPaused
      ? '<span class="live-toggle-icon">▶</span> Resume live'
      : '<span class="live-toggle-icon">Ⅱ</span> Pause live';
    const notification = document.getElementById('eventNotification');
    if (notification) notification.innerHTML = liveUpdatesPaused
      ? '<span class="notice-symbol">Ⅱ</span><span>Live updates paused — showing the last loaded snapshot.</span>'
      : '<span class="notice-symbol">↻</span><span>Live updates resumed — refreshing analytics every 8 seconds.</span>';
    if (!liveUpdatesPaused) fetchDashboardData();
  });
}


// Save a point-in-time summary of dashboard metrics and product rankings.
const snapshotButton = document.getElementById('saveSnapshot');
if (snapshotButton) {
  snapshotButton.addEventListener('click', () => {
    const metrics = {
      generated_at: new Date().toISOString(),
      events_in_window: document.getElementById('events')?.textContent || '—',
      total_events_received: document.getElementById('totalEvents')?.textContent || '—',
      api_status: document.getElementById('status')?.textContent || 'UNKNOWN',
      api_latency: document.getElementById('latencyValue')?.textContent || '—',
      products: getFilteredProducts().map((product, index) => ({
        rank: index + 1,
        product_name: product.product_name || 'Unknown product',
        product_id: product.product_id ?? null,
        units_sold: Number(product.units_sold) || 0
      }))
    };
    const blob = new Blob([JSON.stringify(metrics, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'retail-pulse-snapshot-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    const feedback = document.getElementById('snapshotFeedback');
    if (feedback) feedback.textContent = 'Snapshot saved';
    window.setTimeout(() => { if (feedback) feedback.textContent = ''; }, 2500);
  });
}
