import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, describeApiError } from '@shared/api.js';
import { Badge, EmptyState, ErrorState, SkeletonRows, btnSecondary, inputStyle, thStyle, tdStyle } from '../components/ui.jsx';

const STATUS_TONE = { pending:'warning', assigned:'info', picked_up:'info', in_transit:'info', delivered:'success', cancelled:'danger', no_driver_found:'danger' };
function fmtDate(v){ if(!v) return ''; const d=new Date(v); return Number.isNaN(d.getTime())?'':d.toLocaleString(); }
function money(paise){ return `?${((Number(paise)||0)/100).toFixed(2)}`; }

export default function OrdersPage() {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total:0, page:1, totalPages:1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ status:'', from:'', to:'', vehicleType:'', search:'' });
  const [draft, setDraft] = useState({ status:'', from:'', to:'', vehicleType:'', search:'' });

  const load = useCallback(async (page=1, f=filters) => {
    setLoading(true); setError('');
    try {
      const qs = new URLSearchParams({ page:String(page), limit:'20' });
      if (f.status) qs.set('status', f.status);
      if (f.from) qs.set('from', new Date(f.from).toISOString());
      if (f.to) { const t=new Date(f.to); t.setHours(23,59,59,999); qs.set('to', t.toISOString()); }
      if (f.vehicleType) qs.set('vehicleType', f.vehicleType);
      if (f.search.trim()) qs.set('search', f.search.trim());
      const res = await api.get(`/api/v1/admin/orders?${qs.toString()}`);
      setRows(res.data?.data?.orders || []);
      setMeta(res.data?.meta || { total:0, page:1, totalPages:1 });
    } catch (e) { setError(describeApiError(e)); }
    finally { setLoading(false); }
  }, [filters]);

  useEffect(() => { load(1, filters); }, [filters, load]);

  const apply = () => setFilters({ ...draft });
  const reset = () => { const empty={status:'',from:'',to:'',vehicleType:'',search:''}; setDraft(empty); setFilters(empty); };

  return <div>
    <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:12,alignItems:'end'}}>
      <label style={{fontSize:12,color:'#6B7280'}}>Status<select style={{...inputStyle,width:170}} value={draft.status} onChange={e=>setDraft(d=>({...d,status:e.target.value}))}>
        <option value="">All statuses</option>
        {['pending','assigned','picked_up','in_transit','delivered','cancelled','no_driver_found'].map(s=><option key={s} value={s}>{s}</option>)}
      </select></label>
      <label style={{fontSize:12,color:'#6B7280'}}>From<input type="date" style={{...inputStyle,width:160}} value={draft.from} onChange={e=>setDraft(d=>({...d,from:e.target.value}))} /></label>
      <label style={{fontSize:12,color:'#6B7280'}}>To<input type="date" style={{...inputStyle,width:160}} value={draft.to} onChange={e=>setDraft(d=>({...d,to:e.target.value}))} /></label>
      <label style={{fontSize:12,color:'#6B7280'}}>Vehicle<select style={{...inputStyle,width:160}} value={draft.vehicleType} onChange={e=>setDraft(d=>({...d,vehicleType:e.target.value}))}>
        <option value="">All types</option>
        {['two_wheeler','three_wheeler','mini_truck','truck'].map(s=><option key={s} value={s}>{s}</option>)}
      </select></label>
      <label style={{fontSize:12,color:'#6B7280',flex:'1 1 220px'}}>Search<input style={{...inputStyle}} placeholder="Order # or phone..." value={draft.search} onChange={e=>setDraft(d=>({...d,search:e.target.value}))} onKeyDown={e=>{if(e.key==='Enter') apply();}} /></label>
      <button style={btnSecondary} onClick={apply}>Apply</button>
      <button style={btnSecondary} onClick={reset}>Reset</button>
    </div>

    <div style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,overflow:'auto'}}>
      {error ? <ErrorState message={error} onRetry={()=>load(meta.page, filters)} /> : (
        <table style={{width:'100%',borderCollapse:'collapse',minWidth:980}}>
          <thead><tr>{['Order','Status','Customer','Driver','Vehicle','Amount','Created'].map(h=><th key={h} style={thStyle}>{h}</th>)}</tr></thead>
          {loading ? <SkeletonRows cols={7} rows={5} /> : (
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={7}><EmptyState title="No orders found" detail="Adjust filters or create/seed orders." /></td></tr> : rows.map(o => (
                <tr key={o._id} style={{cursor:'pointer'}} onClick={()=>window.location.assign(`/orders/${o._id}`)}>
                  <td style={tdStyle}><Link to={`/orders/${o._id}`} style={{color:'#1E3A8A',fontWeight:700}}>{o.orderNumber || o._id.slice(-8)}</Link><div style={{fontSize:12,color:'#6B7280'}}>{o.recipient?.phone || ''}</div></td>
                  <td style={tdStyle}><Badge tone={STATUS_TONE[o.status] || 'neutral'}>{o.status}</Badge></td>
                  <td style={tdStyle}>{o.customer?.name || ''}</td>
                  <td style={tdStyle}>{o.driver?.name || <span style={{color:'#9CA3AF'}}>Unassigned</span>}</td>
                  <td style={tdStyle}>{o.serviceType || ''}</td>
                  <td style={tdStyle}>{money(o.pricing?.totalPaise ?? o.payment?.amountPaise ?? 0)}</td>
                  <td style={tdStyle}>{fmtDate(o.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      )}
    </div>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:10,fontSize:13,color:'#6B7280'}}>
      <span>Total: {meta.total}</span>
      <div style={{display:'flex',gap:8}}>
        <button style={btnSecondary} disabled={meta.page<=1} onClick={()=>load(meta.page-1, filters)}>Prev</button>
        <span style={{padding:'8px 0'}}>Page {meta.page} / {meta.totalPages || 1}</span>
        <button style={btnSecondary} disabled={meta.page>=(meta.totalPages||1)} onClick={()=>load(meta.page+1, filters)}>Next</button>
      </div>
    </div>
  </div>;
}