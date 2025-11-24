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

  // 💾 Save navBlink
  localStorage.setItem("navBlink", "true");

  // ⚡ Add blinking class immediately
  const navLink = document.querySelector('a[href="navigation.html"]'); // your navbar link
  if (navLink) {
    navLink.classList.add("nav-blink");
  }

  // 💾 Save user coordinates if available
  const userCoords = JSON.parse(localStorage.getItem("lastCoords"));
  if (userCoords) {
    localStorage.setItem("userCoords", JSON.stringify(userCoords));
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

  // Normalize query: remove spaces and punctuation
  const query = rawQuery.replace(/[\s\p{P}]/gu, "");

  const coords = await geocodeAddress(locationInput);
  if (!coords) {
      alert("Could not determine coordinates from your location.");
      return;
  }

  const radius = 4000; // fixed 4 km radius
  const overpassUrl = `https://overpass-api.de/api/interpreter?data=[out:json];node(around:${radius},${coords.lat},${coords.lng})["name"];out;`;

  let places = [];
  try {
      const response = await fetchWithTimeout(overpassUrl, {}, 10000);
      const data = await response.json();
      places = data.elements.filter(el => {
          if (!el.tags || !el.tags.name) return false;
          const normalizedName = el.tags.name.replace(/[\s\p{P}]/gu, "");
          return normalizedName.includes(query);
      });
  } catch (err) {
      console.error("Search error:", err);
      alert("Error fetching search results. Try again.");
      return;
  }

  if (!places.length) {
      document.getElementById("store-result").textContent = `No results found for "${rawQuery}".`;
      document.getElementById("store-address").textContent = "";
      return;
  }

  const place = places[0]; // show first match
  const name = place.tags.name || "Unnamed";

  const addressText = place.tags["addr:street"] && /\d/.test(place.tags["addr:street"])
      ? place.tags["addr:street"]
      : await reverseGeocode(place.lat, place.lon);

  const hours = place.tags["opening_hours"] || "N/A";
  const cuisine = place.tags["cuisine"] || "N/A";
  const rating = place.tags["rating"] || "N/A";
  const phone = place.tags["phone"] || place.tags["contact:phone"] || "N/A";
  const website = place.tags["website"] || place.tags["contact:website"] || "N/A";

  document.getElementById("store-result").innerHTML = `
      🔍 <strong>${name}</strong><br>
      🍴 Cuisine: ${cuisine}<br>
      🕒 Hours: ${hours}<br>
      ⭐ Rating: ${rating}<br>
      ☎️ Phone: ${phone}<br>
      🌐 Website: ${website !== "N/A" ? `<a href="${website}" target="_blank">${website}</a>` : "N/A"}
  `;
  document.getElementById("store-address").textContent = addressText;

  // Save for navigation page
  localStorage.setItem("selectedRestaurant", JSON.stringify({
      name,
      address: addressText,
      lat: place.lat,
      lon: place.lon,
  }));

  // 💾 Save navBlink
  localStorage.setItem("navBlink", "true");

  // ⚡ Add blinking class immediately
  const navLink = document.querySelector('a[href="navigation.html"]'); // your navbar link
  if (navLink) {
    navLink.classList.add("nav-blink");
  }

  // Scroll to results smoothly
  const resultSection = document.querySelector(".results");
  resultSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

// === DOM Loaded ===
window.addEventListener("DOMContentLoaded", () => {
  const searchInput = document.getElementById("search");
  searchInput.addEventListener("keypress", (e) => {
      if (e.key === "Enter") {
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

      // === Try Permissions API first (won't prompt user) ===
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
            return; // ⬅️ DONE. Do not run the normal prompt.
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
      // === IP-based fallback (no permission required) ===
      try {
        const ipRes = await fetch("https://ipapi.co/json/");
        const ipData = await ipRes.json();

        if (ipData.latitude && ipData.longitude) {
          const address = await reverseGeocode(ipData.latitude, ipData.longitude);
          document.getElementById("location").value = address;
          console.log("Using IP-based location fallback.");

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

