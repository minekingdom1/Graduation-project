// Default values for latitude, longitude, and search radius in meters
const lat = 25.177633;
const lon = 121.443352;

const button = document.getElementById("pick-button");
const result = document.getElementById("store-result");
const resultAddress = document.getElementById("store-address");

// This will hold all the food-related places we fetch from the API
let foodPlaces = {};

// Wait until the page is fully loaded before attaching event handlers
document.addEventListener("DOMContentLoaded", () => {

  // When the button is clicked, pick a random place of the selected type
  button.addEventListener("click", () => {
    const rangeSelect = document.getElementById("range");
    const radius = parseInt(rangeSelect.value) * 1000;

    // Define Overpass QL query for types of food places around the location
    const query = `
    [out:json];
    (
        node["amenity"~"restaurant|cafe|fast_food|ice_cream|pub|bar"](around:${radius},${lat},${lon});
        node["shop"="bakery"](around:${radius},${lat},${lon});
    );
    out;
    `;

    // Call the Overpass API using fetch()
    fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: {
        "Content-Type": "application/x-www-form-urlencoded",
    },
    body: query
    })

    // Parse the response as JSON
    .then((res) => res.json())

    // Process the data after it has been fetched
    .then((data) => {
    // Clear foodPlaces dictionary
    foodPlaces = {};

    // Loop through each element returned by the API
    data.elements.forEach((place) => {
        const tags = place.tags || {};

        // Determine the type of place (e.g., restaurant, cafe, bakery)
        const type = tags.amenity || tags.shop || "unknown";

        // Build an object with useful info about the place
        const placeInfo = {
        name: tags.name || "Unnamed",
        type: type,
        lat: place.lat,
        lon: place.lon,
        address: `${tags["addr:housenumber"] || ""} ${tags["addr:street"] || ""}`,
        city: tags["addr:city"] || "",
        };

        // If this is the first place of this type, initialize an array
        if (!foodPlaces[type]) {
        foodPlaces[type] = [];
        }

        // Add the place to the appropriate category
        foodPlaces[type].push(placeInfo);
    });

    result.textContent = "Locations loaded! Please click the button again to reveal your choice.";
    })

    // Catch and report errors if the API call fails
    .catch((err) => console.error("Overpass API error:", err));

    // Later this can be dynamic — for now it's hardcoded
    const userStoreTypeChoice = "restaurant";
    const options = foodPlaces[userStoreTypeChoice] || [];

    // If we don't have options, tell user to wait. Else if there are options, randomly pick one.
    if (!options || options.length == 0){
        result.textContent = "Please wait while the system loads food places (about 10-15 seconds)...";
    } else if (options.length > 0) {
      const randomIndex = Math.floor(Math.random() * options.length);
      const randomStore = options[randomIndex];

      // Show result in the HTML
      result.textContent = `You got: ${randomStore.name}`;
      resultAddress.textContent = randomStore.address.trim()
        ? `The address is ${randomStore.address}`
        : "Address not available.";

        console.log("Radius:", radius);

    } else if (err) {
        result.textContent = "An error has occured: ", err;
    } else {
      // No places of that type found
      result.textContent = "No stores of this type were found.";
    }
  });
});

