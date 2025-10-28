/* --- Utility: Haversine distance ---
Calculate the shortest straight path between the two coordinates.
*/
function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const toRad = (x) => (x * Math.PI) / 180;
  const φ1 = toRad(lat1), φ2 = toRad(lat2);
  const Δφ = toRad(lat2 - lat1);
  const Δλ = toRad(lon2 - lon1);
  const a =
    Math.sin(Δφ / 2) ** 2 +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* --- Dijkstra’s Algorithm ---
Finds the shortest path from the start node to the end node using distance as edge weights
*/
function dijkstra(graph, startId, endId) {
  const distances = {};
  const prev = {};
  const queue = new Set(Object.keys(graph));

  for (const node of queue) {
    distances[node] = node == startId ? 0 : Infinity;
    prev[node] = null;
  }

  while (queue.size) {
    let current = [...queue].reduce((a, b) =>
      distances[a] < distances[b] ? a : b
    );
    queue.delete(current);

    if (current == endId) break;

    for (const neighbor in graph[current]) {
      const alt = distances[current] + graph[current][neighbor];
      if (alt < distances[neighbor]) {
        distances[neighbor] = alt;
        prev[neighbor] = current;
      }
    }
  }

  const path = [];
  let curr = endId;
  while (curr) {
    path.unshift(curr);
    curr = prev[curr];
  }
  return path;
}

/* --- Get road network near given location from Overpass ---
Queries OpenStreetMap via the Overpass API for all roads within the radius
*/
async function getRoadNetworkCorridor(points, radius = 2000, timeout = 20000) {
  // Build Overpass filters for each point
  let queryParts = points.map((p, idx) => {
    if (idx === 0 || idx === points.length - 1) {
      // start/end: allow smaller roads
      return `way[highway~"residential|tertiary|secondary|primary|trunk|motorway"](around:${radius},${p.lat},${p.lon});`;
    } else {
      // middle: only major roads
      return `way[highway~"primary|trunk|motorway|secondary"](around:${radius},${p.lat},${p.lon});`;
    }
  });

  const query = `[out:json];(${queryParts.join("")})(._;>;);out;`;

  try {
    const response = await fetchWithTimeout("https://overpass-api.de/api/interpreter?data=" + encodeURIComponent(query), {}, timeout);
    const data = await response.json();

    const nodes = {};
    const graph = {};

    for (const el of data.elements) {
      if (el.type === "node") nodes[el.id] = { lat: el.lat, lon: el.lon };
    }

    for (const el of data.elements) {
      if (el.type === "way" && el.nodes.length > 1) {
        for (let i = 0; i < el.nodes.length - 1; i++) {
          const n1 = el.nodes[i];
          const n2 = el.nodes[i + 1];
          if (nodes[n1] && nodes[n2]) {
            const dist = haversine(nodes[n1].lat, nodes[n1].lon, nodes[n2].lat, nodes[n2].lon);
            graph[n1] = graph[n1] || {};
            graph[n2] = graph[n2] || {};
            graph[n1][n2] = dist;
            graph[n2][n1] = dist;
          }
        }
      }
    }

    return { nodes, graph };
  } catch (err) {
    console.error("Error fetching road network:", err);
    const overlay = document.getElementById("loading-overlay");
    overlay.textContent = "❌ Failed to load road network. Please try a closer location.";
    overlay.classList.remove("hidden");
    throw err;
  }
}


/* --- Helper: find the nearest graph node to a coordinate ---
Finds the closest node in the road networkt to the user's coordinate
*/
function findNearestNode(lat, lon, nodes) {
  let nearest = null;
  let minDist = Infinity;
  for (const id in nodes) {
    const d = haversine(lat, lon, nodes[id].lat, nodes[id].lon);
    if (d < minDist) {
      minDist = d;
      nearest = id;
    }
  }
  return nearest;
}

// --- Main Event ---
window.addEventListener("DOMContentLoaded", async () => {
  const restaurant = JSON.parse(localStorage.getItem("selectedRestaurant"));
  const userCoords = JSON.parse(localStorage.getItem("userCoords"));

  if (!restaurant || !userCoords) {
    alert("Missing location data. Please go back and select a restaurant.");
    return;
  }

  // 1️⃣ Setup map
  const map = L.map("map").setView(
    [
      (restaurant.lat + userCoords.lat) / 2,
      (restaurant.lon + userCoords.lon) / 2,
    ],
    14
  );

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "© OpenStreetMap contributors",
  }).addTo(map);

  // 2️⃣ Add markers
  const userMarker = L.marker([userCoords.lat, userCoords.lon])
    .addTo(map)
    .bindPopup("📍 You are here");
  const restaurantMarker = L.marker([restaurant.lat, restaurant.lon])
    .addTo(map)
    .bindPopup(`🍴 ${restaurant.name}<br>${restaurant.address}`);

  let routeLine; // will hold the route polyline

  // 3️⃣ Optional: Live tracking of user position
  navigator.geolocation.watchPosition(
    pos => {
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      userMarker.setLatLng([lat, lon]);
    },
    err => console.error("GPS error:", err),
    { enableHighAccuracy: true }
  );

  // 4️⃣ Show loading overlay (if you have one)
  const loadingOverlay = document.getElementById("loading-overlay");
  if (loadingOverlay) {
    loadingOverlay.textContent = "Calculating route...";
    loadingOverlay.classList.remove("hidden");
  }

  // 5️⃣ Calculate route
  try {
    const directDistance = haversine(
      userCoords.lat,
      userCoords.lon,
      restaurant.lat,
      restaurant.lon
    );

    let roadData;
    if (directDistance > 4000) {
      const points = interpolatePoints(userCoords, restaurant, 6);
      roadData = await getRoadNetworkCorridor(points, 2000, 25000);
    } else {
      const radius = directDistance + 500; // small buffer
      roadData = await getRoadNetwork(userCoords.lat, userCoords.lon, radius, 15000);
    }

    const { nodes, graph } = roadData;
    const startNode = findNearestNode(userCoords.lat, userCoords.lon, nodes);
    const endNode = findNearestNode(restaurant.lat, restaurant.lon, nodes);

    if (!startNode || !endNode) throw new Error("No nearby nodes found");

    const path = dijkstra(graph, startNode, endNode);
    if (!path.length) throw new Error("No path found");

    const pathCoords = path.map(id => [nodes[id].lat, nodes[id].lon]);
    routeLine = L.polyline(pathCoords, { color: "blue", weight: 4 }).addTo(map);
    map.fitBounds(pathCoords, { padding: [50, 50] });

    console.log("Route drawn successfully.");
  } catch (err) {
    console.error("Routing error:", err);
    if (loadingOverlay)
      loadingOverlay.textContent =
        "❌ Could not calculate route. Try a closer location or reload the page.";
  } finally {
    if (loadingOverlay)
      setTimeout(() => loadingOverlay.classList.add("hidden"), 3000);
  }

  // 6️⃣ 🔘 Button Event Listeners (AFTER route + map setup)
  document.getElementById("btn-zoom-in").addEventListener("click", () => map.zoomIn());
  document.getElementById("btn-zoom-out").addEventListener("click", () => map.zoomOut());
  document.getElementById("btn-zoom-marker").addEventListener("click", () => {
    if (userMarker) map.setView(userMarker.getLatLng(), 15);
  });
  document.getElementById("btn-show-route").addEventListener("click", () => {
    if (routeLine) {
      const visible = map.hasLayer(routeLine);
      if (visible) map.removeLayer(routeLine);
      else routeLine.addTo(map);
    }
  });
});
