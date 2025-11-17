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
  localStorage.setItem(key, JSON.stringify({ data, timestamp: Date.now() }));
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

// === Utility: Check if coords changed ===
function coordsChanged(oldCoords, newCoords) {
  if (!oldCoords) return true;
  const latDiff = Math.abs(oldCoords.lat - newCoords.lat);
  const lonDiff = Math.abs(oldCoords.lon - newCoords.lon);
  return latDiff > LOCATION_THRESHOLD || lonDiff > LOCATION_THRESHOLD;
}

// === Show a Random Restaurant ===
async function showRandomRestaurant() {
  document.getElementById("store-result").textContent = "Loading... Please wait.";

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

  // 🕒 Extra details — default to N/A if missing
  const hours = randomPlace.tags["opening_hours"] || "N/A";
  const cuisine = randomPlace.tags["cuisine"] || "N/A";
  const rating = randomPlace.tags["rating"] || "N/A";
  const phone = randomPlace.tags["phone"] || randomPlace.tags["contact:phone"] || "N/A";
  const website = randomPlace.tags["website"] || randomPlace.tags["contact:website"] || "N/A";

  // 🖨️ Display results in HTML
  document.getElementById("store-result").innerHTML = `
    🎲 <strong>${name}</strong><br>
    🍴 Cuisine: ${cuisine}<br>
    🕒 Hours: ${hours}<br>
    ⭐ Rating: ${rating}<br>
    ☎️ Phone: ${phone}<br>
    🌐 Website: ${website !== "N/A" ? `<a href="${website}" target="_blank">${website}</a>` : "N/A"}
  `;
  document.getElementById("store-address").textContent = addressText;

  // 💾 Save restaurant info for navigation page
  localStorage.setItem("selectedRestaurant", JSON.stringify({
    name,
    address: addressText,
    lat: randomPlace.lat,
    lon: randomPlace.lon,
  }));

  localStorage.setItem("navBlink", "true");

  // 💾 Save user coordinates if available
  const userCoords = JSON.parse(localStorage.getItem("lastCoords"));
  if (userCoords) {
    localStorage.setItem("userCoords", JSON.stringify(userCoords));
  }
}

// === DOM Loaded ===
window.addEventListener("DOMContentLoaded", () => {
  const useLocationBtn = document.getElementById("useLocationBtn");

  if (useLocationBtn) {
    useLocationBtn.addEventListener("click", async () => {
      if (!navigator.geolocation) {
        alert("Geolocation is not supported by your browser.");
        return;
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
    });
  }
});

// === Pick Button Logic ===
window.addEventListener("load", () => {
  const pickButton = document.getElementById("pick-button");
  pickButton.addEventListener("click", showRandomRestaurant);
});
