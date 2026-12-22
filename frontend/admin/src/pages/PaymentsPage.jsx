import React, { useCallback, useEffect, useState } from 'react';
import { api, describeApiError } from '@shared/api.js';
import { useToast } from '../App.jsx';
import { Badge, ConfirmDialog, EmptyState, ErrorState, Modal, SkeletonRows, btnPrimary, btnSecondary, inputStyle, thStyle, tdStyle } from '../components/ui.jsx';

const money = (paise) => `₹${((Number(paise)||0)/100).toFixed(2)}`;
const fmt = (v) => { if(!v) return ''; const d=new Date(v); return Number.isNaN(d.getTime())?'':d.toLocaleString(); };

export function refundableAmount(p) {
  return Math.max(0, (Number(p?.amountPaise)||0) - (Number(p?.refundedPaise)||0));
}
export function validateRefund(amountRupees, p) {
  const amountPaise = Math.round(Number(amountRupees) * 100);
  const max = refundableAmount(p);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) return { ok:false, message:'Enter a valid refund amount' };
  if (amountPaise > max) return { ok:false, message:`Amount cannot exceed refundable ${money(max)}` };
  return { ok:true, amountPaise };
}

export default function PaymentsPage() {
  const { push } = useToast();
  const [tab, setTab] = useState('payments');
  return <div>
    <div style={{display:'flex',gap:8,marginBottom:12}}>
      {['payments','payouts'].map(t => <button key={t} onClick={()=>setTab(t)} style={{padding:'9px 14px',borderRadius:10,border:'1px solid #CBD5E1',cursor:'pointer',fontWeight:700,background:tab===t?'#1E3A8A':'#fff',color:tab===t?'#fff':'#1E3A8A'}}>{t==='payments'?'Payments':'Payouts'}</button>)}
    </div>
    {tab==='payments' ? <PaymentsTab push={push} /> : <PayoutsTab push={push} />}
  </div>;
}

function PaymentsTab({ push }) {
  const [rows,setRows]=useState([]); const [meta,setMeta]=useState({total:0,page:1,totalPages:1});
  const [loading,setLoading]=useState(true); const [error,setError]=useState('');
  const [filters,setFilters]=useState({status:'',from:'',to:''});
  const [draft,setDraft]=useState({status:'',from:'',to:''});
  const [refund,setRefund]=useState(null); const [amount,setAmount]=useState(''); const [reason,setReason]=useState(''); const [busy,setBusy]=useState(false);

  const load = useCallback(async (page=1, f=filters) => {
    setLoading(true); setError('');
    try {
      const qs = new URLSearchParams({ page:String(page), limit:'20' });
      if (f.status) qs.set('status', f.status);
      if (f.from) qs.set('from', new Date(f.from).toISOString());
      if (f.to) { const d=new Date(f.to); d.setHours(23,59,59,999); qs.set('to', d.toISOString()); }
      const res = await api.get(`/api/v1/admin/payments?${qs.toString()}`);
      setRows(res.data?.payments || []);
      setMeta(res.meta || {total:0,page:1,totalPages:1});
    } catch(e){ setError(describeApiError(e)); } finally { setLoading(false); }
  }, [filters]);
  useEffect(()=>{ load(1, filters); }, [filters, load]);

  const doRefund = async () => {
    const check = validateRefund(amount, refund);
    if (!check.ok) { push(check.message,'error'); return; }
    if (String(reason||'').trim().length < 5) { push('Refund reason must be at least 5 characters','error'); return; }
    setBusy(true);
    try {
      await api.post(`/api/v1/admin/payments/${refund._id}/refund`, { amountPaise: check.amountPaise, reason: reason.trim() });
      push('Refund processed');
      setRefund(null); setAmount(''); setReason('');
      await load(meta.page, filters);
    } catch(e){ push(e?.response?.data?.error?.message || describeApiError(e), 'error'); }
    finally { setBusy(false); }
  };

  return <div>
    <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:12,alignItems:'end'}}>
      <label style={{fontSize:12,color:'#6B7280'}}>Status<select style={{...inputStyle,width:170}} value={draft.status} onChange={e=>setDraft(d=>({...d,status:e.target.value}))}><option value="">All</option>{['pending','paid','failed','refunded','partially_refunded'].map(s=><option key={s} value={s}>{s}</option>)}</select></label>
      <label style={{fontSize:12,color:'#6B7280'}}>From<input type="date" style={{...inputStyle,width:160}} value={draft.from} onChange={e=>setDraft(d=>({...d,from:e.target.value}))} /></label>
      <label style={{fontSize:12,color:'#6B7280'}}>To<input type="date" style={{...inputStyle,width:160}} value={draft.to} onChange={e=>setDraft(d=>({...d,to:e.target.value}))} /></label>
      <button style={btnSecondary} onClick={()=>setFilters({...draft})}>Apply</button>
      <button style={btnSecondary} onClick={()=>{ const e={status:'',from:'',to:''}; setDraft(e); setFilters(e); }}>Reset</button>
    </div>
    <div style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,overflow:'auto'}}>
      {error ? <ErrorState message={error} onRetry={()=>load(meta.page, filters)} /> : (
        <table style={{width:'100%',borderCollapse:'collapse',minWidth:900}}>
          <thead><tr>{['Order','Status','Method','Amount','Refunded','Date','Action'].map(h=><th key={h} style={thStyle}>{h}</th>)}</tr></thead>
          {loading ? <SkeletonRows cols={7} rows={5} /> : <tbody>
            {rows.length===0 ? <tr><td colSpan={7}><EmptyState title="No payments found" detail="Adjust filters." /></td></tr> : rows.map(p => {
              const max = refundableAmount(p);
              const canRefund = ['paid','partially_refunded'].includes(p.status) && max > 0;
              return <tr key={p._id}>
                <td style={tdStyle}>{p.order?.orderNumber || String(p.order?._id||p.order||'').slice(-8)}</td>
                <td style={tdStyle}><Badge tone={p.status==='paid'?'success':p.status==='failed'?'danger':p.status?.includes('refund')?'warning':'neutral'}>{p.status}</Badge></td>
                <td style={tdStyle}>{p.method || ''}</td>
                <td style={tdStyle}>{money(p.amountPaise)}</td>
                <td style={tdStyle}>{money(p.refundedPaise)}</td>
                <td style={tdStyle}>{fmt(p.createdAt)}</td>
                <td style={tdStyle}>{canRefund ? <button style={btnSecondary} onClick={()=>{ setRefund(p); setAmount((max/100).toFixed(2)); setReason(''); }}>Refund</button> : <span style={{color:'#9CA3AF'}}></span>}</td>
              </tr>;
            })}
          </tbody>}
        </table>
      )}
    </div>
    <Pager meta={meta} onPage={(p)=>load(p, filters)} />
    <Modal title="Refund payment" open={!!refund} onClose={()=>setRefund(null)} width={520}>
      {refund && <p style={{marginTop:0,color:'#6B7280'}}>Refundable: <strong>{money(refundableAmount(refund))}</strong> of {money(refund.amountPaise)}</p>}
      <label style={{fontSize:12,color:'#6B7280'}}>Amount (INR)<input style={{...inputStyle}} value={amount} onChange={e=>setAmount(e.target.value)} /></label>
      <label style={{fontSize:12,color:'#6B7280',display:'block',marginTop:10}}>Reason<textarea style={{...inputStyle,minHeight:90}} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Reason (min 5 chars)..." /></label>
      <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:12}}>
        <button style={btnSecondary} onClick={()=>setRefund(null)}>Cancel</button>
        <button style={btnPrimary} disabled={busy || reason.trim().length < 5} onClick={doRefund}>{busy?'Refunding...':'Refund'}</button>
      </div>
    </Modal>
  </div>;
}

function PayoutsTab({ push }) {
  const [rows,setRows]=useState([]); const [meta,setMeta]=useState({total:0,page:1,totalPages:1});
  const [loading,setLoading]=useState(true); const [error,setError]=useState('');
  const [confirm,setConfirm]=useState(null); const [busy,setBusy]=useState(false);
  const load = useCallback(async (page=1) => {
    setLoading(true); setError('');
    try {
      const res = await api.get(`/api/v1/admin/payouts?page=${page}&limit=20`);
      setRows(res.data?.payouts || []);
      setMeta(res.meta || {total:0,page:1,totalPages:1});
    } catch(e){ setError(describeApiError(e)); } finally { setLoading(false); }
  }, []);
  useEffect(()=>{ load(1); }, [load]);
  const markPaid = async () => {
    if(!confirm) return; setBusy(true);
    try {
      await api.post(`/api/v1/admin/payouts/${confirm._id}/mark-paid`, {});
      push('Payout marked as paid');
      setConfirm(null); await load(meta.page);
    } catch(e){ push(e?.response?.data?.error?.message || describeApiError(e), 'error'); }
    finally { setBusy(false); }
  };
  return <div>
    <div style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,overflow:'auto'}}>
      {error ? <ErrorState message={error} onRetry={()=>load(meta.page)} /> : (
        <table style={{width:'100%',borderCollapse:'collapse',minWidth:760}}>
          <thead><tr>{['Driver','Amount','Status','Requested','Action'].map(h=><th key={h} style={thStyle}>{h}</th>)}</tr></thead>
          {loading ? <SkeletonRows cols={5} rows={5} /> : <tbody>
            {rows.length===0 ? <tr><td colSpan={5}><EmptyState title="No payouts" detail="No payout requests yet." /></td></tr> : rows.map(p => (
              <tr key={p._id}>
                <td style={tdStyle}>{p.driver?.name || p.driver?.email || ''}</td>
                <td style={tdStyle}>{money(p.amountPaise)}</td>
                <td style={tdStyle}><Badge tone={(p.meta?.status||p.status)==='paid'?'success':'warning'}>{p.meta?.status || p.status || 'pending'}</Badge></td>
                <td style={tdStyle}>{fmt(p.createdAt)}</td>
                <td style={tdStyle}>{(p.meta?.status||p.status) !== 'paid' ? <button style={btnPrimary} onClick={()=>setConfirm(p)}>Mark paid</button> : <span style={{color:'#6B7280'}}>Paid</span>}</td>
              </tr>
            ))}
          </tbody>}
        </table>
      )}
    </div>
    <Pager meta={meta} onPage={load} />
    <ConfirmDialog open={!!confirm} title="Mark payout as paid" message={confirm ? `Mark ${money(confirm.amountPaise)} payout for ${confirm.driver?.name || 'driver'} as paid?` : ''} confirmLabel={busy?'Saving...':'Mark paid'} onConfirm={markPaid} onCancel={()=>setConfirm(null)} />
  </div>;
}

function Pager({ meta, onPage }) {
  return <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:10,fontSize:13,color:'#6B7280'}}>
    <span>Total: {meta.total}</span>
    <div style={{display:'flex',gap:8}}>
      <button style={btnSecondary} disabled={meta.page<=1} onClick={()=>onPage(meta.page-1)}>Prev</button>
      <span style={{padding:'8px 0'}}>Page {meta.page} / {meta.totalPages || 1}</span>
      <button style={btnSecondary} disabled={meta.page>=(meta.totalPages||1)} onClick={()=>onPage(meta.page+1)}>Next</button>
    </div>
  </div>;
}