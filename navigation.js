const OPENROUTESERVICE_API_KEY = "eyJvcmciOiI1YjNjZTM1OTc4NTExMTAwMDFjZjYyNDgiLCJpZCI6IjFhYmI5ZTAwZDMwMjQwNzM4NTQ2NjIxNTgyMWVjYTM2IiwiaCI6Im11cm11cjY0In0=";

let transportMode = "car"; // default
let routingMode = "local"; // will be set based on distance

// Map of transport mode → emoji
const userEmoji = {
    walk: "🚶",
    bike: "🏍️",
    car: "🚗",
};

const ROUTE_END_THRESHOLD = 10; // meters


/* --- Haversine --- */
function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371e3;
    const toRad = x => x * Math.PI / 180;
    const φ1 = toRad(lat1), φ2 = toRad(lat2);
    const Δφ = toRad(lat2 - lat1), Δλ = toRad(lon2 - lon1);
    const a = Math.sin(Δφ/2)**2 + Math.cos(φ1)*Math.cos(φ2)*Math.sin(Δλ/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

/* --- Dijkstra --- */
function dijkstra(graph, startId, endId) {
    const distances = {}, prev = {};
    const queue = new Set(Object.keys(graph));
    for (const node of queue) {
        distances[node] = node === startId ? 0 : Infinity;
        prev[node] = null;
    }
    while (queue.size) {
        const current = [...queue].reduce((a,b)=>distances[a]<distances[b]?a:b);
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
    while (curr) { path.unshift(curr); curr = prev[curr]; }
    return path;
}

/* --- Fetch Overpass road network --- */
async function getRoadNetwork(lat, lon, radius = 2000, timeout = 20000) {
    let highwayFilter = "";
    if (transportMode === "walk") highwayFilter = 'footway|path|living_street|pedestrian|steps|track|residential|service';
    else if (transportMode === "bike") highwayFilter = 'residential|tertiary|secondary|primary|trunk|service';
    else highwayFilter = 'residential|tertiary|secondary|primary|trunk|motorway';

    const query = `[out:json];way[highway~"${highwayFilter}"](around:${radius},${lat},${lon});(._;>;);out;`;
    const response = await fetchWithTimeout("https://overpass-api.de/api/interpreter?data="+encodeURIComponent(query), {}, timeout);
    const data = await response.json();

    const nodes = {}, graph = {};
    for (const el of data.elements) {
        if (el.type==="node") nodes[el.id] = {lat: el.lat, lon: el.lon};
    }
    for (const el of data.elements) {
        if (el.type==="way" && el.nodes.length>1) {
            const name = el.tags?.name || "unnamed road";
            for (let i=0;i<el.nodes.length-1;i++){
                const n1 = el.nodes[i], n2 = el.nodes[i+1];
                if(nodes[n1]&&nodes[n2]){
                    const dist = haversine(nodes[n1].lat,nodes[n1].lon,nodes[n2].lat,nodes[n2].lon);
                    graph[n1] = graph[n1]||{};
                    graph[n2] = graph[n2]||{};
                    graph[n1][n2] = {dist, name};
                    graph[n2][n1] = {dist, name};
                }
            }
        }
    }
    return {nodes, graph};
}

async function getRoadNetworkCorridor(points, radius=2000, timeout=20000){
    const queryParts = points.map((p,i)=>{
        const filter = (i===0||i===points.length-1)?"residential|tertiary|secondary|primary|trunk|motorway":"primary|trunk|motorway|secondary";
        return `way[highway~"${filter}"][name](around:${radius},${p.lat},${p.lon});`;
    });
    const query = `[out:json];(${queryParts.join("")})(._;>;);out;`;
    const response = await fetchWithTimeout("https://overpass-api.de/api/interpreter?data="+encodeURIComponent(query), {}, timeout);
    const data = await response.json();

    const nodes={}, graph={};
    for(const el of data.elements){ if(el.type==="node") nodes[el.id]={lat:el.lat, lon:el.lon}; }
    for(const el of data.elements){ 
        if(el.type==="way" && el.nodes.length>1){
            const name = el.tags?.name||"unnamed road";
            for(let i=0;i<el.nodes.length-1;i++){
                const n1 = el.nodes[i], n2 = el.nodes[i+1];
                if(nodes[n1]&&nodes[n2]){
                    const dist = haversine(nodes[n1].lat,nodes[n1].lon,nodes[n2].lat,nodes[n2].lon);
                    graph[n1] = graph[n1]||{};
                    graph[n2] = graph[n2]||{};
                    graph[n1][n2]={dist,name};
                    graph[n2][n1]={dist,name};
                }
            }
        }
    }
    return {nodes, graph};
}

/* --- Find nearest node --- */
function findNearestNode(lat, lon, nodes){
    let nearest=null, minDist=Infinity;
    for(const id in nodes){
        const d = haversine(lat, lon, nodes[id].lat, nodes[id].lon);
        if(d<minDist){ minDist=d; nearest=id;}
    }
    return nearest;
}

/* --- Fetch with timeout --- */
async function fetchWithTimeout(url, options={}, timeout=20000){
    const controller = new AbortController();
    const id = setTimeout(()=>controller.abort(), timeout);
    try{
        const response = await fetch(url, {...options, signal: controller.signal});
        clearTimeout(id);
        return response;
    }catch(err){ clearTimeout(id); throw err; }
}

/* --- Interpolate points --- */
function interpolatePoints(start,end,numPoints){
    const points = [];
    for(let i=0;i<=numPoints;i++){
        const t = i/numPoints;
        points.push({lat:start.lat+t*(end.lat-start.lat), lon:start.lon+t*(end.lon-start.lon)});
    }
    return points;
}

/* --- Get route from API --- */
async function getRouteFromAPI(start,end){
    const url = `https://api.openrouteservice.org/v2/directions/driving-car?api_key=${OPENROUTESERVICE_API_KEY}&start=${start.lon},${start.lat}&end=${end.lon},${end.lat}`;
    const res = await fetch(url);
    const data = await res.json();
    return data.features[0].geometry.coordinates.map(([lon,lat])=>[lat,lon]);
}

/* --- Directions helper --- */
function getDirections(path, graph, nodes, routeKey){
    const cached = localStorage.getItem(routeKey+"_directions");
    if(cached) return JSON.parse(cached);
    const directions = [];
    if(!path||path.length<2) return directions;

    let currentStreet = graph[path[0]][path[1]]?.name||"unnamed road";
    let segmentDistance=0;

    const bearing = (lat1,lon1,lat2,lon2)=>{
        const toRad = x=>x*Math.PI/180, toDeg = x=>x*180/Math.PI;
        const φ1=toRad(lat1), φ2=toRad(lat2);
        const Δλ=toRad(lon2-lon1);
        const y=Math.sin(Δλ)*Math.cos(φ2);
        const x=Math.cos(φ1)*Math.sin(φ2)-Math.sin(φ1)*Math.cos(φ2)*Math.cos(Δλ);
        return (toDeg(Math.atan2(y,x))+360)%360;
    };

    const classifyTurn = angle=>{
        if(angle>135) return "U-turn";
        if(angle>45) return "right";
        if(angle>15) return "slight right";
        if(angle<-135) return "U-turn";
        if(angle<-45) return "left";
        if(angle<-15) return "slight left";
        return "straight";
    };

    let prevBearing=null;
    for(let i=0;i<path.length-1;i++){
        const from=path[i], to=path[i+1], edge=graph[from][to];
        if(!edge) continue;
        const name=edge.name||"unnamed road";
        const dist=edge.dist;
        segmentDistance+=dist;

        if(name!==currentStreet||i===path.length-2){
            if(prevBearing!==null){
                const lat1=nodes[path[i-1]].lat, lon1=nodes[path[i-1]].lon;
                const lat2=nodes[from].lat, lon2=nodes[from].lon;
                const lat3=nodes[to].lat, lon3=nodes[to].lon;
                const b1=bearing(lat1,lon1,lat2,lon2);
                const b2=bearing(lat2,lon2,lat3,lon3);
                let angle=b2-b1;
                if(angle>180) angle-=360;
                if(angle<-180) angle+=360;
                const turn = classifyTurn(angle);
                directions.push(`→ ${turn.charAt(0).toUpperCase()+turn.slice(1)} onto ${name} for ${formatDistance(segmentDistance)}`);
            }else{
                directions.push(`→ Follow ${name} for ${formatDistance(segmentDistance)}`);
            }
            currentStreet=name;
            segmentDistance=dist;
            if(i<path.length-2){
                const lat1=nodes[from].lat, lon1=nodes[from].lon;
                const lat2=nodes[to].lat, lon2=nodes[to].lon;
                prevBearing=bearing(lat1,lon1,lat2,lon2);
            }
        }
    }
    directions.push("🏁 Destination reached.");
    localStorage.setItem(routeKey+"_directions", JSON.stringify(directions));
    return directions;
}

function formatDistance(m){
    if(m<1000) return `${Math.round(m)} m`;
    return `${(m/1000).toFixed(2)} km`;
}

function computeTotalDistance(routeCoords){
    let total=0;
    for(let i=0;i<routeCoords.length-1;i++){
        const [lat1, lon1]=routeCoords[i];
        const [lat2, lon2]=routeCoords[i+1];
        total+=haversine(lat1,lon1,lat2,lon2);
    }
    return total;
}

function computeEstimatedTime(distanceMeters, mode){
    if(mode==="walk") return distanceMeters/1.35;
    if(mode==="car") return distanceMeters/11;
    if(mode==="bike") return distanceMeters/13.8;
    return null;
}

function getRouteKey(user, restaurant){
    return `route_${user.lat}_${user.lon}_${restaurant.lat}_${restaurant.lon}`;
}

function createWarningMarker(lat, lon) {
    return L.marker([lat, lon], {
        icon: L.divIcon({
            html: `
              <div style="
                background:#ffcc00;
                color:#000;
                border-radius:50%;
                width:26px;
                height:26px;
                display:flex;
                align-items:center;
                justify-content:center;
                font-weight:bold;
                box-shadow:0 2px 6px rgba(0,0,0,0.3);
              ">!</div>
            `,
            className: "",
            iconSize: [26, 26],
            iconAnchor: [13, 13],
        })
    }).bindTooltip(
        "⚠️ This is the nearest path we could calculate.<br>Please continue manually from here.",
        { direction: "top", offset: [0, -10], opacity: 0.95 }
    );
}

function routeEndsFarFromRestaurant(routeCoords, restaurant) {
    if (!routeCoords || routeCoords.length === 0) return false;
    const last = routeCoords[routeCoords.length - 1];
    return haversine(last[0], last[1], restaurant.lat, restaurant.lon) > ROUTE_END_THRESHOLD;
}

/* --- Main --- */
window.addEventListener("DOMContentLoaded", async ()=>{
    let warningMarker;
    const restaurantData = localStorage.getItem("selectedRestaurant");
    const userData = localStorage.getItem("userCoords");
    if(!restaurantData||!userData) return alert("Missing location data.");
    const restaurant = JSON.parse(restaurantData);
    const userCoords = JSON.parse(userData);

    const map = L.map("map").setView([(restaurant.lat+userCoords.lat)/2, (restaurant.lon+userCoords.lon)/2], 14);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19, attribution:"© OpenStreetMap contributors"}).addTo(map);

    const userMarker = L.marker([userCoords.lat, userCoords.lon],{
        icon:L.divIcon({html:`<div style="font-size:28px;text-align:center;">${userEmoji[transportMode]}</div>`, className:"", iconSize:[32,32], iconAnchor:[16,32], popupAnchor:[0,-32]})
    }).addTo(map).bindPopup("📍 You are here");

    const restaurantMarker = L.marker([restaurant.lat, restaurant.lon]).addTo(map).bindPopup(`🍴 ${restaurant.name}<br>${restaurant.address}`);

    const walkBtn = document.querySelector(".route-btn[data-mode='walk']");
    const bikeBtn = document.querySelector(".route-btn[data-mode='bike']");
    const carBtn = document.querySelector(".route-btn[data-mode='car']");

    const directDistance = haversine(userCoords.lat,userCoords.lon,restaurant.lat,restaurant.lon);

    routingMode = directDistance>5000?"api":(directDistance>2000?"hybrid":"local");

    if(routingMode==="api"){
        transportMode="car"; // force car for API
        if(walkBtn) walkBtn.disabled=true; walkBtn.style.opacity=0.5;
    }

    let routeLine;

    async function calculateAndDrawRoute(){
        if(routingMode==="api") transportMode="car"; // force car again

        const routeKey = getRouteKey(userCoords, restaurant);
        let routeCoords=[], directions=[];

        const savedRoute = localStorage.getItem(routeKey);
        if(savedRoute){ 
            const parsed = JSON.parse(savedRoute);
            routeCoords = parsed.coords;
            directions = parsed.directions;
            console.log("Loaded route from localStorage.");
        }else{
            if(routingMode==="local"||routingMode==="hybrid"){
                const points = routingMode==="hybrid"?interpolatePoints(userCoords,restaurant,5):null;
                let roadData = routingMode==="local"?await getRoadNetwork(userCoords.lat,userCoords.lon,directDistance+500):await getRoadNetworkCorridor(points,2000);
                let start=findNearestNode(userCoords.lat,userCoords.lon,roadData.nodes);
                let end=findNearestNode(restaurant.lat,restaurant.lon,roadData.nodes);
                if(!start||!end){
                    const biggerRadius = routingMode==="local"?directDistance+1500:3000;
                    roadData = await getRoadNetwork(userCoords.lat,userCoords.lon,biggerRadius);
                    start=findNearestNode(userCoords.lat,userCoords.lon,roadData.nodes);
                    end=findNearestNode(restaurant.lat,restaurant.lon,roadData.nodes);
                }
                const path = dijkstra(roadData.graph,start,end);
                if(!path||path.length<2){
                    routeCoords = await getRouteFromAPI(userCoords,restaurant);
                    directions=["Follow the route on the map."];
                }else{
                    routeCoords = path.map(id=>[roadData.nodes[id].lat,roadData.nodes[id].lon]);
                    directions = getDirections(path,roadData.graph,roadData.nodes,routeKey);
                    const startNode = roadData.nodes[start];
                    L.polyline([[userCoords.lat,userCoords.lon],[startNode.lat,startNode.lon]],{color:"gray",dashArray:"4 4",weight:2}).addTo(map);
                }
            }else{
                routeCoords = await getRouteFromAPI(userCoords,restaurant);
                directions=["Follow the route on the map."];
            }
            localStorage.setItem(routeKey, JSON.stringify({coords:routeCoords,directions}));
        }

        if(routeLine) map.removeLayer(routeLine);
        routeLine = L.polyline(routeCoords,{color:"blue",weight:4}).addTo(map);
        map.fitBounds(routeCoords,{padding:[50,50]});
        document.getElementById("directions").innerHTML=directions.join("<br>");

        // Remove old warning marker if present
        if (warningMarker) {
            map.removeLayer(warningMarker);
            warningMarker = null;
        }

        // Check if route ends too far from restaurant
        if (routeEndsFarFromRestaurant(routeCoords, restaurant)) {
            const last = routeCoords[routeCoords.length - 1];
            warningMarker = createWarningMarker(last[0], last[1]);
            warningMarker.addTo(map);
        }

        const totalDist = computeTotalDistance(routeCoords);
        const totalTime = computeEstimatedTime(totalDist, transportMode);
        const minutes = Math.round(totalTime/60);
        const etaBox = document.getElementById("eta");
        if(etaBox) etaBox.innerHTML=`<strong>Distance:</strong> ${formatDistance(totalDist)}<br><strong>Estimated time:</strong> ${minutes} min (${transportMode})`;

        updateUserMarkerIcon();
    }

    function updateUserMarkerIcon(){
        const emoji = userEmoji[transportMode] || "🚶";
        userMarker.setIcon(L.divIcon({html:`<div style="font-size:28px;text-align:center;">${emoji}</div>`,className:"",iconSize:[32,32],iconAnchor:[16,32],popupAnchor:[0,-32]}));
    }

    document.querySelectorAll(".route-btn").forEach(btn=>{
        btn.addEventListener("click", async ()=>{
            transportMode = btn.dataset.mode;
            if(routingMode==="api") transportMode="car"; // ignore mode
            updateUserMarkerIcon();
            await calculateAndDrawRoute();
        });
    });

    document.getElementById("btn-zoom-in").addEventListener("click", ()=>map.zoomIn());
    document.getElementById("btn-zoom-out").addEventListener("click", ()=>map.zoomOut());
    document.getElementById("btn-zoom-marker").addEventListener("click", ()=>map.setView(userMarker.getLatLng(),15));
    document.getElementById("btn-show-route").addEventListener("click", ()=>{
        if(routeLine){ if(map.hasLayer(routeLine)) map.removeLayer(routeLine); else routeLine.addTo(map);}
    });
});
