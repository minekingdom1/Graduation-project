const OPENCAGE_API_KEY = "30ff2abd60fb4e1f9769c5d208ce0b8c";
const searchRadius = 2000; // meters (2 km)
const categories = [
  { type: "restaurant", sectionTitle: "🍽️ Restaurant" },
  { type: "cafe", sectionTitle: "☕ Cafe" },
  { type: "fast_food", sectionTitle: "🍔 Fast Food" },
  { type: "bakery", sectionTitle: "🥐 Bakery" },
  { type: "pub", sectionTitle: "🍺 Pub / Bar" },
  { type: "ice_cream", sectionTitle: "🍦 Ice Cream" },
];
const pageCategory = document.body.dataset.category || null;


// Haversine distance (in meters)
function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) ** 2 +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

// Reverse geocode address (optional)
async function reverseGeocode(lat, lon) {
  const url = `https://api.opencagedata.com/geocode/v1/json?q=${lat}+${lon}&key=${OPENCAGE_API_KEY}&language=en`;
  try {
    const res = await fetch(url);
    const data = await res.json();
    if (data.results.length > 0) {
      const comp = data.results[0].components;
      return comp.road && comp.city
        ? `${comp.road}, ${comp.city}`
        : comp.city || "Unknown address";
    }
  } catch {
    return "Unknown address";
  }
  return "Unknown address";
}

// Fetch nearby places of a given type
async function getNearbyPlaces(lat, lon, type) {
  const query = `[out:json];
    node["amenity"="${type}"](around:${searchRadius},${lat},${lon});
    out;`;
  const url = "https://overpass-api.de/api/interpreter?data=" + encodeURIComponent(query);

  const res = await fetch(url);
  const data = await res.json();
  return data.elements || [];
}

// Fill store cards for a category
async function fillCategoryCards(lat, lon, type, sectionElement) {
  const places = await getNearbyPlaces(lat, lon, type);

  if (places.length === 0) {
    sectionElement.querySelectorAll(".store-card").forEach((card) => {
      card.innerHTML = `<p>No nearby ${type} found.</p>`;
    });
    return;
  }

  // Compute distances
  places.forEach((p) => {
    p.distance = getDistance(lat, lon, p.lat, p.lon);
  });

  // Sort and pick top 3
  const top3 = places.sort((a, b) => a.distance - b.distance).slice(0, 3);

  const cards = sectionElement.querySelectorAll(".store-card");

  for (let i = 0; i < cards.length; i++) {
    const place = top3[i];
    if (!place) {
      cards[i].innerHTML = `<p>No more ${type} found nearby.</p>`;
      continue;
    }

    const name = place.tags.name || "Unnamed";
    const cuisine = place.tags.cuisine || "N/A";
    const phone = place.tags.phone || place.tags["contact:phone"] || "N/A";
    const website = place.tags.website || place.tags["contact:website"] || "N/A";
    const hours = place.tags["opening_hours"] || "N/A";
    const distance = (place.distance / 1000).toFixed(2);

    // Use OSM address data if available, otherwise fallback to reverse geocode
    let address = "Unknown address";
    if (place.tags["addr:street"] || place.tags["addr:city"]) {
    const street = place.tags["addr:street"] || "";
    const city = place.tags["addr:city"] || "";
    address = `${street}${street && city ? ", " : ""}${city}`;
    } else {
    // Only call reverseGeocode if no address tags exist
    address = await reverseGeocode(place.lat, place.lon);
    }

    cards[i].innerHTML = `
      <div class="store-info">
        <h3>${name}</h3>
        <p>📍 ${address}</p>
        <p>🍴 Cuisine: ${cuisine}</p>
        <p>🕒 Hours: ${hours}</p>
        <p>☎️ Phone: ${phone}</p>
        <p>🌐 Website: ${
          website !== "N/A" ? `<a href="${website}" target="_blank">${website}</a>` : "N/A"
        }</p>
        <p>📏 ${distance} km away</p>
        <button class="btn-gradient navigate-btn">Navigate</button>
      </div>
    `;
    cards[i].querySelector(".navigate-btn").addEventListener("click", () => {
    // Save the selected restaurant/store to localStorage
    const storeData = {
        name,
        address,
        lat: place.lat,
        lon: place.lon,
    };
    localStorage.setItem("selectedRestaurant", JSON.stringify(storeData));

    // Optionally, also save user location if not already stored
    localStorage.setItem("userCoords", JSON.stringify({ lat, lon }));

    // Redirect to navigation page
    window.location.href = "navigation.html";
    });
  }
}

// Main initialization
async function initNearby() {
  if (!navigator.geolocation) {
    alert("Geolocation not supported.");
    return;
  }
  // === Permissions API check (no prompt if already granted) ===
    if (navigator.permissions) {
    try {
        const status = await navigator.permissions.query({ name: "geolocation" });

        if (status.state === "granted") {
        navigator.geolocation.getCurrentPosition(async (pos) => {
            const { latitude: lat, longitude: lon } = pos.coords;

            // === Existing logic reused ===
            if (pageCategory) {
            const category = categories.find(c => c.type === pageCategory);
            if (!category) return console.error("Invalid page category.");

            const section = document.querySelector(".category-section");
            await fillCategoryCards(lat, lon, category.type, section);
            return;
            }

            const sections = document.querySelectorAll(".category-section");
            for (let i = 0; i < categories.length; i++) {
            await fillCategoryCards(lat, lon, categories[i].type, sections[i]);
            }
        });

        return; // ← IMPORTANT: prevents normal geolocation prompt
        }
    } catch (err) {
        console.warn("Permissions API error:", err);
    }
    }

  navigator.geolocation.getCurrentPosition(async (pos) => {
    const { latitude: lat, longitude: lon } = pos.coords;

    // If pageCategory is set, ONLY load that category
    if (pageCategory) {
      const category = categories.find(c => c.type === pageCategory);
      if (!category) return console.error("Invalid page category.");

      const section = document.querySelector(".category-section");
      await fillCategoryCards(lat, lon, category.type, section);
      return;
    }

    // Otherwise, load ALL categories (original nearby.html)
    const sections = document.querySelectorAll(".category-section");
    for (let i = 0; i < categories.length; i++) {
      await fillCategoryCards(lat, lon, categories[i].type, sections[i]);
    }

  }, async (err) => {
  console.error(err);
  alert("Could not get your location. Attempting IP-based location…");
  // === IP-based fallback (works even if permission denied) ===
    try {
    const res = await fetch("https://ipapi.co/json/");
    const ip = await res.json();

    if (ip.latitude && ip.longitude) {
        const lat = ip.latitude;
        const lon = ip.longitude;

        console.log("Using IP-based fallback:", lat, lon);

        // === Existing logic reused ===
        if (pageCategory) {
        const category = categories.find(c => c.type === pageCategory);
        const section = document.querySelector(".category-section");
        await fillCategoryCards(lat, lon, category.type, section);
        return;
        }

        const sections = document.querySelectorAll(".category-section");
        for (let i = 0; i < categories.length; i++) {
        await fillCategoryCards(lat, lon, categories[i].type, sections[i]);
        }

        return; // ← done
    }
    } catch (e) {
    console.warn("IP geolocation failed:", e);
    }

  });
}

window.addEventListener("DOMContentLoaded", initNearby);
