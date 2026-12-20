import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { api, describeApiError } from '@shared/api.js';
import { getAccessToken } from '@shared/api.js';
import { createRealtimeSocket } from '@shared/socket.js';
import { useToast } from '../App.jsx';
import { ErrorState } from '../components/ui.jsx';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({ iconRetinaUrl: markerIcon2x, iconUrl: markerIcon, shadowUrl: markerShadow });

const VEHICLE_COLORS = { two_wheeler: '#2563EB', three_wheeler: '#7C3AED', mini_truck: '#059669', truck: '#DC2626' };
function colorForVehicle(type) { return VEHICLE_COLORS[type] || '#6B7280'; }
function dotIcon(color) {
  return L.divIcon({
    className: '',
    html: `<div style="width:14px;height:14px;border-radius:999px;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)"></div>`,
    iconSize: [14, 14], iconAnchor: [7, 7],
  });
}

export default function LiveMapPage() {
  const { push } = useToast();
  const mapRef = useRef(null);
  const markersRef = useRef({ drivers: new Map(), pickups: new Map(), dropoffs: new Map() });
  const [data, setData] = useState({ drivers: [], orders: [] });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [mapReady, setMapReady] = useState(false);

  async function load() {
    setError('');
    try {
      const res = await api.get('/api/v1/admin/live');
      setData(res.data?.data || { drivers: [], orders: [] });
    } catch (e) { setError(describeApiError(e)); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, []);

  useEffect(() => {
    if (mapRef.current) return;
    const map = L.map('admin-live-map', { center: [12.9716, 77.5946], zoom: 13 });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
    mapRef.current = map;
    setMapReady(true);
    return () => { map.remove(); mapRef.current = null; setMapReady(false); };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const { drivers, pickups, dropoffs } = markersRef.current;
    const seenDrivers = new Set();
    (data.drivers || []).forEach((d) => {
      const id = String(d._id || d.user?._id || d.user?.id);
      const coords = d.location?.coordinates;
      if (!coords) return;
      const [lng, lat] = coords;
      seenDrivers.add(id);
      const popup = `<div style="font-size:13px"><strong>${d.user?.name || 'Driver'}</strong><br/>${d.vehicleType || ''}<br/><a href="/drivers">View drivers</a></div>`;
      if (drivers.has(id)) { drivers.get(id).setLatLng([lat,lng]).setPopupContent(popup); }
      else { drivers.set(id, L.marker([lat,lng], { icon: dotIcon(colorForVehicle(d.vehicleType)) }).addTo(map).bindPopup(popup)); }
    });
    for (const [id, m] of drivers) { if (!seenDrivers.has(id)) { map.removeLayer(m); drivers.delete(id); } }

    const seenOrders = new Set();
    (data.orders || []).forEach((o) => {
      const id = String(o._id || o.id);
      seenOrders.add(id);
      const link = `/orders/${id}`;
      if (o.pickup?.lat != null && o.pickup?.lng != null) {
        const popup = `<div style="font-size:13px"><strong>${o.orderNumber || id.slice(-6)}</strong><br/>Status: ${o.status}<br/>Pickup<br/><a href="${link}">Open order</a></div>`;
        if (pickups.has(id)) pickups.get(id).setLatLng([o.pickup.lat,o.pickup.lng]).setPopupContent(popup);
        else pickups.set(id, L.marker([o.pickup.lat,o.pickup.lng]).addTo(map).bindPopup(popup));
      }
      if (o.dropoff?.lat != null && o.dropoff?.lng != null) {
        const popup = `<div style="font-size:13px"><strong>${o.orderNumber || id.slice(-6)}</strong><br/>Status: ${o.status}<br/>Dropoff<br/><a href="${link}">Open order</a></div>`;
        if (dropoffs.has(id)) dropoffs.get(id).setLatLng([o.dropoff.lat,o.dropoff.lng]).setPopupContent(popup);
        else dropoffs.set(id, L.marker([o.dropoff.lat,o.dropoff.lng]).addTo(map).bindPopup(popup));
      }
    });
    for (const [id,m] of pickups) { if (!seenOrders.has(id)) { map.removeLayer(m); pickups.delete(id); } }
    for (const [id,m] of dropoffs) { if (!seenOrders.has(id)) { map.removeLayer(m); dropoffs.delete(id); } }
  }, [data, mapReady]);

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return;
    const socket = createRealtimeSocket(token);
    const refresh = () => { load(); };
    socket.on('order:updated', refresh);
    socket.on('order:location', refresh);
    socket.on('issue:created', (payload) => {
      push(`New issue: ${payload?.issue?.type || 'issue'} reported`, 'error', { href: '/issues', label: 'Open issues' });
      refresh();
    });
    return () => { socket.off('order:updated', refresh); socket.off('order:location', refresh); socket.disconnect(); };
  }, [push]);

  const driverCount = (data.drivers || []).length;
  const orderCount = (data.orders || []).length;

  return <div>
    {error && <ErrorState message={error} onRetry={load} />}
    <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap',marginBottom:10}}>
      <div style={{fontSize:14,color:'#374151'}}><strong>{driverCount}</strong> online drivers  <strong>{orderCount}</strong> active orders</div>
      <div style={{display:'flex',gap:10,flexWrap:'wrap',fontSize:12,color:'#6B7280',alignItems:'center'}}>
        <span style={{fontWeight:600,color:'#374151'}}>Legend:</span>
        {Object.entries(VEHICLE_COLORS).map(([k,c]) => <span key={k} style={{display:'inline-flex',alignItems:'center',gap:4}}><span style={{width:10,height:10,borderRadius:999,background:c,display:'inline-block'}}></span>{k.replace('_',' ')}</span>)}
        <span style={{display:'inline-flex',alignItems:'center',gap:4}}><span style={{width:10,height:10,borderRadius:999,background:'#9CA3AF',display:'inline-block'}}></span>pickup/drop markers</span>
      </div>
    </div>
    {loading && <div style={{color:'#6B7280',marginBottom:8}}>Loading live data...</div>}
    <div id="admin-live-map" style={{height:'min(70vh,680px)',minHeight:360,borderRadius:12,border:'1px solid #E5E7EB',overflow:'hidden'}} />
    <div style={{marginTop:8,fontSize:12,color:'#6B7280'}}>Auto-refreshes every 15s and on realtime order/issue events.</div>
  </div>;
}