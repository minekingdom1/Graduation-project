// ===================== Config =====================
const OPENCAGE_API_KEY = "30ff2abd60fb4e1f9769c5d208ce0b8c";
const CACHE_TTL = 1000 * 60 * 30; // 30 minutes
const LOCATION_THRESHOLD = 0.001; // ~100 meters

// === Utility: Cache ===
function getCache(key) {
  const item = localStorage.getItem(key);
  if (!item) return null;
  const parsed = JSON.parse(item);
  if (Date.now() - parsed.timestamp > CACHE_TTL) {
    localStorage.removeItem(key);
    return null;
  }
  return parsed.data;
}

function setCache(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ data, timestamp: Date.now() }));
  } catch (e) {
    if (e.name === "QuotaExceededError") {
      console.warn("Storage full — clearing old cache...");
      localStorage.clear();
      localStorage.setItem(key, JSON.stringify({ data, timestamp: Date.now() }));
    } else {
      console.error("Cache write failed:", e);
    }
  }
}

// === Geocoding (Address → Coordinates) ===
async function geocodeAddress(address) {
  const cacheKey = `geocode_${address}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const url = `https://api.opencagedata.com/geocode/v1/json?q=${encodeURIComponent(address)}&key=${OPENCAGE_API_KEY}&language=zh-TW&countrycode=tw`;
  const response = await fetch(url);
  const data = await response.json();

  if (data.results.length > 0) {
    const coords = data.results[0].geometry;
    setCache(cacheKey, coords);
    return coords;
  } else {
    return null;
  }
}

// === Reverse Geocoding (Coordinates → Address) ===
async function reverseGeocode(lat, lon) {
  const cacheKey = `reverse_${lat}_${lon}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const url = `https://api.opencagedata.com/geocode/v1/json?q=${lat}+${lon}&key=${OPENCAGE_API_KEY}&language=zh-TW&countrycode=tw`;
  const response = await fetch(url);
  const data = await response.json();

  if (data.results.length > 0) {
    const comp = data.results[0].components;
    const road = comp.road || "";
    const house = comp.house_number || "";
    const district = comp.suburb || comp.city_district || comp.town || "";
    const city = comp.city || comp.state || "";
    const address = `${city}${district ? ", " + district : ""}, ${road}${house}`;
    setCache(cacheKey, address);
    return address;
  } else {
    return "Unknown location";
  }
}

// === Fetch with Timeout for Overpass ===
async function fetchWithTimeout(url, options = {}, timeout = 10000) {
  return Promise.race([
    fetch(url, options),
    new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), timeout)),
  ]);
}

// === Pick a Random Place ===
async function pickRandomPlace(lat, lon, radius, storeType, retries = 2) {
  const cacheKey = `places_${lat}_${lon}_${radius}_${storeType}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const overpassUrl = `https://overpass-api.de/api/interpreter?data=[out:json];node["amenity"="${storeType}"](around:${radius},${lat},${lon});out;`;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetchWithTimeout(overpassUrl, {}, 10000);
      const data = await response.json();
      if (data.elements.length > 0) {
        setCache(cacheKey, data.elements);
        return data.elements;
      } else {
        return [];
      }
    } catch (err) {
      if (attempt === retries) throw err;
    }
  }
}

// === Helper: Hide lines where value missing ===
function printField(label, value) {
  if (!value) return "";
  return `${label}: ${value}<br>`;
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// === Utility: Check if coords changed ===
function coordsChanged(oldCoords, newCoords) {
  if (!oldCoords) return true;
  const latDiff = Math.abs(oldCoords.lat - newCoords.lat);
  const lonDiff = Math.abs(oldCoords.lon - newCoords.lon);
  return latDiff > LOCATION_THRESHOLD || lonDiff > LOCATION_THRESHOLD;
}

// === Show a Random Restaurant ===
async function showRandomRestaurant() {
  document.getElementById("store-result").innerHTML =`<span class="inline-spinner"></span> Loading... Please wait.`;

  const addressInput = document.getElementById("location").value.trim();
  const radius = parseInt(document.getElementById("range").value) * 1000;
  const storeType = document.getElementById("type").value;

  if (!addressInput) {
    alert("Please enter your address.");
    return;
  }

  const coords = await geocodeAddress(addressInput);
  if (!coords) {
    alert("Address not found. Try a different format.");
    return;
  }

  const places = await pickRandomPlace(coords.lat, coords.lng, radius, storeType);
  if (places.length === 0) {
    document.getElementById("store-result").textContent = "No places found nearby.";
    document.getElementById("store-address").textContent = "";
    return;
  }

  const randomPlace = places[Math.floor(Math.random() * places.length)];
  const name = randomPlace.tags.name || "Unnamed";

  // 📍 Address
  let addressText = randomPlace.tags["addr:street"] && /\d/.test(randomPlace.tags["addr:street"])
    ? randomPlace.tags["addr:street"]
    : await reverseGeocode(randomPlace.lat, randomPlace.lon);

  // 🕒 Extra details — completely hidden if missing
  const hours = randomPlace.tags["opening_hours"] || "";
  const cuisine = randomPlace.tags["cuisine"] || "";
  const rating = randomPlace.tags["rating"] || "";
  const phone = randomPlace.tags["phone"] || randomPlace.tags["contact:phone"] || "";
  const website = randomPlace.tags["website"] || randomPlace.tags["contact:website"] || "";

  // 🖨️ Display
  document.getElementById("store-result").innerHTML = `
    🎲 <strong>${name}</strong><br>
    ${printField("🍴 Cuisine", cuisine)}
    ${printField("🕒 Hours", hours)}
    ${printField("⭐ Rating", rating)}
    ${printField("☎️ Phone", phone)}
    ${printField("🌐 Website", website ? `<a href="${website}" target="_blank">${website}</a>` : "")}
  `;
  document.getElementById("store-address").textContent = addressText;

  // 💾 Save restaurant info
  localStorage.setItem("selectedRestaurant", JSON.stringify({
    name,
    address: addressText,
    lat: randomPlace.lat,
    lon: randomPlace.lon,
  }));

  // 💾 navBlink
  localStorage.setItem("navBlink", "true");

  const navLink = document.querySelector('a[href="navigation.html"]');
  if (navLink) navLink.classList.add("nav-blink");

  const userCoords = JSON.parse(localStorage.getItem("lastCoords"));
  if (userCoords) localStorage.setItem("userCoords", JSON.stringify(userCoords));
}

async function fetchWithRetry(url, options = {}, retries = 3, delay = 1000) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetchWithTimeout(url, options, 10000);
    } catch (err) {
      if (attempt === retries) throw err;

      console.warn(`Request failed (attempt ${attempt + 1}/${retries + 1}), retrying...`);
      await sleep(delay);
    }
  }
}


// === Search by Name ===
async function searchRestaurantByName() {
    const rawQuery = document.getElementById("search").value.trim();
    const locationInput = document.getElementById("location").value.trim();
    if (!rawQuery) {
        alert("Please enter a restaurant name to search.");
        return;
    }
    if (!locationInput) {
        alert("Please enter your location first.");
        return;
    }

    const coords = await geocodeAddress(locationInput);
    if (!coords) {
        alert("Could not determine coordinates from your location.");
        return;
    }

    const radius = 4000; // 4 km radius
    const amenityTypes = ["restaurant","cafe","fast_food","bakery","pub","ice_cream"];
    const queryNormalized = rawQuery.replace(/[\s\p{P}]/gu, "").toLowerCase();

    let places = [];

    document.getElementById("store-result").innerHTML =`<span class="inline-spinner"></span> Loading... Please wait.`;

    // fetch all amenity types and filter
    for (const type of amenityTypes) {

      // Send a single request for this type
      const overpassUrl = `https://overpass-api.de/api/interpreter?data=[out:json];node["amenity"="${type}"](around:${radius},${coords.lat},${coords.lng});out;`;

      try {
          const response = await fetchWithRetry(overpassUrl, {}, 3, 1200);
          const data = await response.json();

          const filtered = data.elements.filter(el => {
              if (!el.tags || !el.tags.name) return false;
              const nameNormalized = el.tags.name.replace(/[\s\p{P}]/gu, "").toLowerCase();
              return nameNormalized.includes(queryNormalized);
          });

          // Add matches
          places = places.concat(filtered);

          // ⭐ BREAK EARLY if a match was found
          if (places.length > 0) {
              break;
          }

      } catch (err) {
          console.error("Search error:", err);
          await sleep(1000);
          // If request fails, continue to next type
      }
    }


    if (!places.length) {
        document.getElementById("store-result").textContent = `No results found for "${rawQuery}".`;
        document.getElementById("store-address").textContent = "";
        return;
    }

    // pick first match
    const place = places[0];
    const name = place.tags.name || "Unnamed";

    const addressText = place.tags["addr:street"] && /\d/.test(place.tags["addr:street"])
        ? place.tags["addr:street"]
        : await reverseGeocode(place.lat, place.lon);

    const hours = place.tags["opening_hours"] || "";
    const cuisine = place.tags["cuisine"] || "";
    const rating = place.tags["rating"] || "";
    const phone = place.tags["phone"] || place.tags["contact:phone"] || "";
    const website = place.tags["website"] || place.tags["contact:website"] || "";

    document.getElementById("store-result").innerHTML = `
        <strong>${name}</strong><br>
        ${printField("🍴 Cuisine", cuisine)}
        ${printField("🕒 Hours", hours)}
        ${printField("⭐ Rating", rating)}
        ${printField("☎️ Phone", phone)}
        ${printField("🌐 Website", website ? `<a href="${website}" target="_blank">${website}</a>` : "")}
    `;
    document.getElementById("store-address").textContent = addressText;

    localStorage.setItem("selectedRestaurant", JSON.stringify({
        name,
        address: addressText,
        lat: place.lat,
        lon: place.lon,
    }));

    localStorage.setItem("navBlink", "true");
    const navLink = document.querySelector('a[href="navigation.html"]');
    if (navLink) navLink.classList.add("nav-blink");

    document.querySelector(".results").scrollIntoView({ behavior: "smooth", block: "start" });
}


// === DOM Loaded ===
window.addEventListener("DOMContentLoaded", () => {
  const searchInput = document.getElementById("search");
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        e.preventDefault();   // 🔥 stops the auto-submit cascade
        searchRestaurantByName();
    }
  });
  
  const useLocationBtn = document.getElementById("useLocationBtn");

  if (useLocationBtn) {
    useLocationBtn.addEventListener("click", async () => {
      if (!navigator.geolocation) {
        alert("Geolocation is not supported by your browser.");
        return;
      }

      // Permissions API
      if (navigator.permissions) {
        try {
          const status = await navigator.permissions.query({ name: "geolocation" });

          if (status.state === "granted") {
            navigator.geolocation.getCurrentPosition(async (position) => {
              const newCoords = {
                lat: position.coords.latitude,
                lon: position.coords.longitude,
              };

              const address = await reverseGeocode(newCoords.lat, newCoords.lon);
              document.getElementById("location").value = address;

              localStorage.setItem("lastCoords", JSON.stringify(newCoords));
              localStorage.setItem("lastAddress", address);
            });
            return;
          }
        } catch (err) {
          console.warn("Permissions API error:", err);
        }
      }

      navigator.geolocation.getCurrentPosition(async (position) => {
        const newCoords = { lat: position.coords.latitude, lon: position.coords.longitude };
        const lastCoords = JSON.parse(localStorage.getItem("lastCoords"));
        const cachedAddress = localStorage.getItem("lastAddress");

        if (coordsChanged(lastCoords, newCoords)) {
          const address = await reverseGeocode(newCoords.lat, newCoords.lon);
          document.getElementById("location").value = address;
          localStorage.setItem("lastCoords", JSON.stringify(newCoords));
          localStorage.setItem("lastAddress", address);
        } else {
          if (cachedAddress) {
            document.getElementById("location").value = cachedAddress;
            console.log("Location unchanged; using cached address.");
          } else {
            console.log("Location unchanged but no cached address found; fetching again...");
            const address = await reverseGeocode(newCoords.lat, newCoords.lon);
            document.getElementById("location").value = address;
            localStorage.setItem("lastAddress", address);
          }
        }
      }, (error) => {
        console.error("Geolocation error:", error);
        alert("Unable to retrieve your location.");
      });

      // IP fallback
      try {
        const ipRes = await fetch("https://ipapi.co/json/");
        const ipData = await ipRes.json();

        if (ipData.latitude && ipData.longitude) {
          const address = await reverseGeocode(ipData.latitude, ipData.longitude);
          document.getElementById("location").value = address;

          localStorage.setItem("lastCoords", JSON.stringify({
            lat: ipData.latitude,
            lon: ipData.longitude
          }));
          localStorage.setItem("lastAddress", address);
        }
      } catch (e) {
        console.warn("IP geolocation failed:", e);
      }
    });
  }
});

// === Pick Button Logic ===
window.addEventListener("load", () => {
  const pickButton = document.getElementById("pick-button");
  pickButton.addEventListener("click", showRandomRestaurant);
});
