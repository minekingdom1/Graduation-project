const OPENROUTESERVICE_API_KEY = "eyJvcmciOiI1YjNjZTM1OTc4NTExMTAwMDFjZjYyNDgiLCJpZCI6IjFhYmI5ZTAwZDMwMjQwNzM4NTQ2NjIxNTgyMWVjYTM2IiwiaCI6Im11cm11cjY0In0=";

// --- API call for long distances ---
async function getRouteFromAPI(start, end) {
    const url = `https://api.openrouteservice.org/v2/directions/driving-car?api_key=${OPENROUTESERVICE_API_KEY}&start=${start.lon},${start.lat}&end=${end.lon},${end.lat}`;
    const res = await fetch(url);
    const data = await res.json();
    return data.features[0].geometry.coordinates.map(([lon, lat]) => [lat, lon]);
}

/* --- Utility: Haversine distance ---
Calculate the shortest straight path between the two coordinates.
*/
function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371e3;
    const toRad = (x) => (x * Math.PI) / 180;
    const φ1 = toRad(lat1), φ2 = toRad(lat2);
    const Δφ = toRad(lat2 - lat1);
    const Δλ = toRad(lon2 - lon1);
    const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* --- Dijkstra’s Algorithm --- */
function dijkstra(graph, startId, endId) {
  const distances = {};
  const prev = {};
  const queue = new Set(Object.keys(graph));

  for (const node of queue) {
    distances[node] = node === startId ? 0 : Infinity;
    prev[node] = null;
  }

  while (queue.size) {
    let current = [...queue].reduce((a, b) =>
      distances[a] < distances[b] ? a : b
    );
    queue.delete(current);

    if (current === endId) break;

    for (const neighbor in graph[current]) {
      const alt = distances[current] + graph[current][neighbor].dist;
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

/* --- Overpass API fetch (local) --- */
async function getRoadNetwork(lat, lon, radius = 2000, timeout = 20000) {
  const query = `[out:json];way[highway][name](around:${radius},${lat},${lon});(._;>;);out;`;
  const response = await fetchWithTimeout(
    "https://overpass-api.de/api/interpreter?data=" +
      encodeURIComponent(query),
    {},
    timeout
  );
  const data = await response.json();

  const nodes = {}, graph = {};
  for (const el of data.elements) {
    if (el.type === "node") nodes[el.id] = { lat: el.lat, lon: el.lon };
  }
  for (const el of data.elements) {
    if (el.type === "way" && el.nodes.length > 1) {
      const name = el.tags?.name || "unnamed road";
      for (let i = 0; i < el.nodes.length - 1; i++) {
        const n1 = el.nodes[i], n2 = el.nodes[i + 1];
        if (nodes[n1] && nodes[n2]) {
          const dist = haversine(
            nodes[n1].lat, nodes[n1].lon,
            nodes[n2].lat, nodes[n2].lon
          );
          graph[n1] = graph[n1] || {};
          graph[n2] = graph[n2] || {};
          graph[n1][n2] = { dist, name };
          graph[n2][n1] = { dist, name };
        }
      }
    }
  }
  return { nodes, graph };
}

/* --- Fetch road network corridor (hybrid mode) --- */
async function getRoadNetworkCorridor(points, radius = 2000, timeout = 20000) {
  const queryParts = points.map((p, i) => {
    const filter =
      i === 0 || i === points.length - 1
        ? "residential|tertiary|secondary|primary|trunk|motorway"
        : "primary|trunk|motorway|secondary";
    return `way[highway~"${filter}"][name](around:${radius},${p.lat},${p.lon});`;
  });
  const query = `[out:json];(${queryParts.join("")})(._;>;);out;`;

  const response = await fetchWithTimeout(
    "https://overpass-api.de/api/interpreter?data=" + encodeURIComponent(query),
    {},
    timeout
  );
  const data = await response.json();

  const nodes = {}, graph = {};
  for (const el of data.elements) {
    if (el.type === "node") nodes[el.id] = { lat: el.lat, lon: el.lon };
  }
  for (const el of data.elements) {
    if (el.type === "way" && el.nodes.length > 1) {
      const name = el.tags?.name || "unnamed road";
      for (let i = 0; i < el.nodes.length - 1; i++) {
        const n1 = el.nodes[i], n2 = el.nodes[i + 1];
        if (nodes[n1] && nodes[n2]) {
          const dist = haversine(
            nodes[n1].lat, nodes[n1].lon,
            nodes[n2].lat, nodes[n2].lon
          );
          graph[n1] = graph[n1] || {};
          graph[n2] = graph[n2] || {};
          graph[n1][n2] = { dist, name };
          graph[n2][n1] = { dist, name };
        }
      }
    }
  }
  return { nodes, graph };
}

/* --- Helpers --- */
function findNearestNode(lat, lon, nodes) {
  let nearest = null, minDist = Infinity;
  for (const id in nodes) {
    const d = haversine(lat, lon, nodes[id].lat, nodes[id].lon);
    if (d < minDist) {
      minDist = d;
      nearest = id;
    }
  }
  return nearest;
}

async function fetchWithTimeout(url, options = {}, timeout = 20000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return response;
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
}

function interpolatePoints(start, end, numPoints) {
  const points = [];
  for (let i = 0; i <= numPoints; i++) {
    const t = i / numPoints;
    points.push({
      lat: start.lat + t * (end.lat - start.lat),
      lon: start.lon + t * (end.lon - start.lon),
    });
  }
  return points;
}

/* --- Improved: Get directions with distances --- */
function getDirections(path, graph, nodes) {
  const directions = [];
  let currentStreet = null;
  let currentDistance = 0;

  for (let i = 0; i < path.length - 1; i++) {
    const from = path[i];
    const to = path[i + 1];
    const edge = graph[from][to];
    if (!edge) continue;

    const name = edge.name || "unnamed road";
    const dist = edge.dist;

    if (name === currentStreet) {
      currentDistance += dist;
    } else {
      if (currentStreet) {
        directions.push(
          `→ Follow ${currentStreet} for ${formatDistance(currentDistance)}`
        );
      }
      currentStreet = name;
      currentDistance = dist;
    }
  }

  // Push final segment
  if (currentStreet) {
    directions.push(`→ Follow ${currentStreet} for ${formatDistance(currentDistance)}`);
  }

  directions.push("🏁 Destination reached.");
  return directions;
}

function formatDistance(meters) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

function getRouteKey(user, restaurant) {
  return `route_${user.lat}_${user.lon}_${restaurant.lat}_${restaurant.lon}`;
}

/* --- Main map event --- */
window.addEventListener("DOMContentLoaded", async () => {
  const restaurantData = localStorage.getItem("selectedRestaurant");
  const userData = localStorage.getItem("userCoords");
  if (!restaurantData || !userData) return alert("Missing location data.");

  const restaurant = JSON.parse(restaurantData);
  const userCoords = JSON.parse(userData);

  const map = L.map("map").setView(
    [(restaurant.lat + userCoords.lat) / 2, (restaurant.lon + userCoords.lon) / 2],
    14
  );

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "© OpenStreetMap contributors",
  }).addTo(map);

  const userMarker = L.marker([userCoords.lat, userCoords.lon])
    .addTo(map)
    .bindPopup("📍 You are here");
  const restaurantMarker = L.marker([restaurant.lat, restaurant.lon])
    .addTo(map)
    .bindPopup(`🍴 ${restaurant.name}<br>${restaurant.address}`);

  let routeLine;
  const loadingOverlay = document.getElementById("loading-overlay");
  if (loadingOverlay) {
    loadingOverlay.textContent = "Calculating route...";
    loadingOverlay.classList.remove("hidden");
  }

  try {
    const directDistance = haversine(
      userCoords.lat,
      userCoords.lon,
      restaurant.lat,
      restaurant.lon
    );

    // Determine routing mode
    let routingMode =
      directDistance <= 2000
        ? "local"
        : directDistance <= 5000
        ? "hybrid"
        : "api";

    // --- New caching part ---
    const routeKey = `route_${userCoords.lat}_${userCoords.lon}_${restaurant.lat}_${restaurant.lon}`;
    const savedRoute = localStorage.getItem(routeKey);
    let routeCoords = [];
    let directions = [];

    if (savedRoute) {
      // Load route from localStorage
      const parsed = JSON.parse(savedRoute);
      routeCoords = parsed.coords;
      directions = parsed.directions;
      console.log("Loaded route from localStorage.");
    } else {
      // --- Existing routing logic ---
      if (routingMode === "local" || routingMode === "hybrid") {
        const points =
          routingMode === "hybrid"
            ? interpolatePoints(userCoords, restaurant, 5)
            : null;

        let roadData =
          routingMode === "local"
            ? await getRoadNetwork(userCoords.lat, userCoords.lon, directDistance + 500)
            : await getRoadNetworkCorridor(points, 2000);

        let start = findNearestNode(userCoords.lat, userCoords.lon, roadData.nodes);
        let end = findNearestNode(restaurant.lat, restaurant.lon, roadData.nodes);

        if (!start || !end) {
          const biggerRadius = routingMode === "local" ? directDistance + 1500 : 3000;
          roadData = await getRoadNetwork(userCoords.lat, userCoords.lon, biggerRadius);
          start = findNearestNode(userCoords.lat, userCoords.lon, roadData.nodes);
          end = findNearestNode(restaurant.lat, restaurant.lon, roadData.nodes);
        }

        const path = dijkstra(roadData.graph, start, end);

        if (!path || path.length < 2) {
          routeCoords = await getRouteFromAPI(userCoords, restaurant);
          directions = ["Follow the route on the map."];
        } else {
          routeCoords = path.map((id) => [
            roadData.nodes[id].lat,
            roadData.nodes[id].lon,
          ]);
          directions = getDirections(path, roadData.graph, roadData.nodes);

          const startNode = roadData.nodes[start];
          L.polyline(
            [
              [userCoords.lat, userCoords.lon],
              [startNode.lat, startNode.lon],
            ],
            { color: "gray", dashArray: "4 4", weight: 2 }
          ).addTo(map);
        }
      } else {
        // API route
        routeCoords = await getRouteFromAPI(userCoords, restaurant);
        directions.push("Follow the route on the map.");
      }

      // --- Save the computed route to localStorage ---
      localStorage.setItem(
        routeKey,
        JSON.stringify({ coords: routeCoords, directions })
      );
    }

    // Draw route on map
    routeLine = L.polyline(routeCoords, { color: "blue", weight: 4 }).addTo(map);
    map.fitBounds(routeCoords, { padding: [50, 50] });

    // Show directions
    document.getElementById("directions").innerHTML = directions.join("<br>");
    console.log(`Route drawn successfully using ${routingMode} mode.`);
  } catch (err) {
    console.error("Routing error:", err);
    if (loadingOverlay)
      loadingOverlay.textContent = "❌ Could not calculate route.";
  } finally {
    if (loadingOverlay) setTimeout(() => loadingOverlay.classList.add("hidden"), 3000);
  }

  // Map controls
  document.getElementById("btn-zoom-in").addEventListener("click", () => map.zoomIn());
  document.getElementById("btn-zoom-out").addEventListener("click", () => map.zoomOut());
  document
    .getElementById("btn-zoom-marker")
    .addEventListener("click", () => map.setView(userMarker.getLatLng(), 15));
  document.getElementById("btn-show-route").addEventListener("click", () => {
    if (routeLine) {
      if (map.hasLayer(routeLine)) map.removeLayer(routeLine);
      else routeLine.addTo(map);
    }
  });
});
