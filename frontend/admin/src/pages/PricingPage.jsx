import React, { useEffect, useState } from 'react';
import { api, describeApiError } from '@shared/api.js';
import { useToast } from '../App.jsx';
import { ErrorState, SkeletonRows, btnPrimary, inputStyle, thStyle, tdStyle } from '../components/ui.jsx';

const NUM_FIELDS = ['baseFare','includedKm','perKm','perMinute','minimumFare','platformFee','gstRate','capacityKg'];

export function validatePricingRow(row) {
  const errors = {};
  for (const f of NUM_FIELDS) {
    const n = Number(row[f]);
    if (!Number.isFinite(n) || n < 0) errors[f] = 'Must be >= 0';
    if (f === 'capacityKg' && !(Number.isFinite(n) && n > 0)) errors[f] = 'Capacity must be > 0';
  }
  return errors;
}

export default function PricingPage() {
  const { push } = useToast();
  const [rows, setRows] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');
  const [lastChanged, setLastChanged] = useState({});

  async function load() {
    setLoading(true); setError('');
    try {
      const [vtRes, auditRes] = await Promise.all([
        api.get('/api/v1/admin/vehicle-types'),
        api.get('/api/v1/admin/audit-logs?entityType=vehicleType&limit=50&page=1'),
      ]);
      const items = vtRes.data?.data?.vehicleTypes || [];
      setRows(items);
      const next = {};
      items.forEach((v) => { next[v.key || v.id] = { ...v }; });
      setDrafts(next);
      const logs = auditRes.data?.data?.logs || [];
      const map = {};
      for (const log of logs) {
        if (!map[log.entityId]) map[log.entityId] = log; // newest first
      }
      setLastChanged(map);
    } catch (e) { setError(describeApiError(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  const setField = (key, field, value) => {
    setDrafts(d => ({ ...d, [key]: { ...d[key], [field]: value } }));
  };

  const save = async (key) => {
    const row = drafts[key];
    const errs = validatePricingRow(row);
    if (Object.keys(errs).length) { push(Object.values(errs)[0], 'error'); return; }
    setSaving(key);
    try {
      const body = {};
      for (const f of NUM_FIELDS) body[f] = Number(row[f]);
      body.name = row.name;
      body.description = row.description;
      body.active = !!row.active;
      const res = await api.patch(`/api/v1/admin/vehicle-types/${key}`, body);
      const updated = res.data?.data?.vehicleType || { ...row, ...body, key };
      setRows(rs => rs.map(r => ((r.key||r.id) === key ? { ...r, ...updated } : r)));
      setDrafts(d => ({ ...d, [key]: { ...d[key], ...updated } }));
      push(`${updated.name || key} pricing saved`);
      // refresh audit line
      const auditRes = await api.get('/api/v1/admin/audit-logs?entityType=vehicleType&limit=50&page=1');
      const logs = auditRes.data?.data?.logs || [];
      const map = {};
      for (const log of logs) { if (!map[log.entityId]) map[log.entityId] = log; }
      setLastChanged(map);
    } catch (e) { push(e?.response?.data?.error?.message || describeApiError(e), 'error'); }
    finally { setSaving(''); }
  };

  if (loading) return <div style={{color:'#6B7280'}}>Loading pricing...</div>;
  if (error) return <ErrorState message={error} onRetry={load} />;

  return <div>
    <p style={{color:'#6B7280',marginTop:0}}>Edit fares per vehicle type. Values are in INR / km / minute as defined by the pricing catalog.</p>
    <div style={{display:'grid',gap:12}}>
      {rows.map((r) => {
        const key = r.key || r.id;
        const d = drafts[key] || r;
        const errs = validatePricingRow(d);
        const last = lastChanged[key];
        return <div key={key} style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,padding:16}}>
          <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap',alignItems:'center',marginBottom:10}}>
            <div>
              <h3 style={{margin:0,color:'#111827'}}>{d.name || key} <span style={{fontSize:12,color:'#6B7280'}}>({key})</span></h3>
              <div style={{fontSize:12,color:'#6B7280'}}>{last ? `Last changed by ${last.admin?.name || 'admin'} at ${new Date(last.createdAt).toLocaleString()}` : 'No admin changes recorded yet.'}</div>
            </div>
            <button style={btnPrimary} disabled={saving===key} onClick={()=>save(key)}>{saving===key?'Saving...':'Save'}</button>
          </div>
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:10}}>
            {NUM_FIELDS.map((f) => (
              <label key={f} style={{fontSize:12,color:'#6B7280'}}>
                {f}
                <input style={{...inputStyle,borderColor:errs[f]?'#DC2626':'#CBD5E1'}} type="number" min={f==='capacityKg'?1:0} step="any" value={d[f] ?? ''} onChange={e=>setField(key,f,e.target.value)} />
                {errs[f] && <div style={{color:'#DC2626',marginTop:4}}>{errs[f]}</div>}
              </label>
            ))}
          </div>
          <div style={{marginTop:10,display:'flex',gap:10,alignItems:'center'}}>
            <label style={{fontSize:13,color:'#374151'}}><input type="checkbox" checked={!!d.active} onChange={e=>setField(key,'active',e.target.checked)} /> Active</label>
          </div>
        </div>;
      })}
    </div>
  </div>;
}