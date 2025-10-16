// Default values for latitude, longitude, and search radius in meters
const lat = 25.177633;
const lon = 121.443352;

const button = document.getElementById("pick-button");
const result = document.getElementById("store-result");
const resultAddress = document.getElementById("store-address");

// This will hold all the food-related places we fetch from the API
let foodPlaces = {};
let lastRadius = null; // cache the last used radius
let dataLoaded = false; // track if data is ready

// Wait until the page is fully loaded before attaching event handlers
document.addEventListener("DOMContentLoaded", () => {

  // When the button is clicked, pick a random place of the selected type
  button.addEventListener("click", () => {
    const rangeSelect = document.getElementById("range");
    const radius = parseInt(rangeSelect.value) * 1000;

    // If radius changed OR we have no data yet, fetch again
    if (radius !== lastRadius || !dataLoaded) {
      result.textContent = `Loading restaurants within ${radius / 1000} km...`;
      resultAddress.textContent = ``;
      lastRadius = radius; // remember this radius
      dataLoaded = false; // reset flag

      const query = `
        [out:json];
        (
            node["amenity"~"restaurant|cafe|fast_food|ice_cream|pub|bar"](around:${radius},${lat},${lon});
            node["shop"="bakery"](around:${radius},${lat},${lon});
        );
        out;
      `;

      fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: query,
      })
        .then((res) => res.json())
        .then((data) => {
          // Process the results
          foodPlaces = {};
          data.elements.forEach((place) => {
            const tags = place.tags || {};
            const type = tags.amenity || tags.shop || "unknown";

            const placeInfo = {
              name: tags.name || "Unnamed",
              type,
              lat: place.lat,
              lon: place.lon,
              address: `${tags["addr:housenumber"] || ""} ${tags["addr:street"] || ""}`,
              city: tags["addr:city"] || "",
            };

            if (!foodPlaces[type]) foodPlaces[type] = [];
            foodPlaces[type].push(placeInfo);
          });

          dataLoaded = true; // mark as ready
          result.textContent = "Locations loaded! Click again to reveal your random pick.";
        })
        .catch((err) => {
          console.error("Overpass API error:", err);
          result.textContent = "An error occurred while loading data.";
        });

      return; // stop here so the random pick waits until data is loaded
    }

    // If data is already loaded, just pick a random store immediately
    if (dataLoaded) {
      const userStoreTypeChoice = "restaurant";
      const options = foodPlaces[userStoreTypeChoice] || [];

      if (options.length === 0) {
        result.textContent = "No stores found in this range.";
        resultAddress.textContent = "";
        return;
      }

      const randomIndex = Math.floor(Math.random() * options.length);
      const randomStore = options[randomIndex];

      result.textContent = `You got: ${randomStore.name}`;
      resultAddress.textContent = randomStore.address.trim()
        ? `The address is ${randomStore.address}`
        : "Address not available.";
    }
  });
});
