import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { validCoordinates } from '../format.js';

function createMarkerIcon(label, variant) {
  return L.divIcon({
    className: `map-marker map-marker-${variant}`,
    html: `<span>${label}</span>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -18],
  });
}

export default function MapView({
  pickup,
  dropoff,
  driverLocation,
  height = 340,
  ariaLabel = 'Live delivery map',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const orderLayerRef = useRef(null);
  const driverMarkerRef = useRef(null);

  const pickupLat = pickup?.lat ?? null;
  const pickupLng = pickup?.lng ?? null;
  const dropoffLat = dropoff?.lat ?? null;
  const dropoffLng = dropoff?.lng ?? null;
  const driverLat = driverLocation?.lat ?? null;
  const driverLng = driverLocation?.lng ?? null;

  useEffect(() => {
    if (!containerRef.current) return undefined;

    const map = L.map(containerRef.current, {
      center: [20, 0],
      zoom: 2,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    mapRef.current = map;
    orderLayerRef.current = L.layerGroup().addTo(map);

    // Recompute size after layout settles (cards, fonts, responsive grids).
    const resizeTimer = setTimeout(() => map.invalidateSize(), 0);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      orderLayerRef.current = null;
      driverMarkerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = orderLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const bounds = [];
    const pickupPoint = { lat: pickupLat, lng: pickupLng };
    const dropoffPoint = { lat: dropoffLat, lng: dropoffLng };

    if (validCoordinates(pickupPoint)) {
      const point = [Number(pickupLat), Number(pickupLng)];
      bounds.push(point);
      L.marker(point, { icon: createMarkerIcon('P', 'pickup'), title: 'Pickup' })
        .bindPopup(`<strong>Pickup</strong><br />${escapeHtml(pickup?.address || '')}`)
        .addTo(layer);
    }

    if (validCoordinates(dropoffPoint)) {
      const point = [Number(dropoffLat), Number(dropoffLng)];
      bounds.push(point);
      L.marker(point, { icon: createMarkerIcon('D', 'dropoff'), title: 'Dropoff' })
        .bindPopup(`<strong>Dropoff</strong><br />${escapeHtml(dropoff?.address || '')}`)
        .addTo(layer);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
    }
  }, [
    pickupLat,
    pickupLng,
    pickup?.address,
    dropoffLat,
    dropoffLng,
    dropoff?.address,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (driverMarkerRef.current) {
      map.removeLayer(driverMarkerRef.current);
      driverMarkerRef.current = null;
    }

    const point = { lat: driverLat, lng: driverLng };
    if (!validCoordinates(point)) return;

    const coords = [Number(driverLat), Number(driverLng)];
    driverMarkerRef.current = L.marker(coords, {
      icon: createMarkerIcon('●', 'driver'),
      title: 'Driver location',
      zIndexOffset: 1000,
    })
      .bindPopup('<strong>Driver location</strong>')
      .addTo(map);

    const orderPoints = [pickup, dropoff].filter((item) => validCoordinates(item));
    if (orderPoints.length === 0) {
      map.setView(coords, 14);
    }
  }, [driverLat, driverLng, pickup, dropoff]);

  return (
    <div
      className="map-shell"
      ref={containerRef}
      style={{ height }}
      role="application"
      aria-label={ariaLabel}
    />
  );
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
