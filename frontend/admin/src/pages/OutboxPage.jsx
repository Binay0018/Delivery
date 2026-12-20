import React, { useCallback, useEffect, useState } from 'react';
import { api, describeApiError } from '@shared/api.js';
import { useToast } from '../App.jsx';
import { Badge, EmptyState, ErrorState, SkeletonRows, btnSecondary, inputStyle, thStyle, tdStyle } from '../components/ui.jsx';

const fmt = (v) => { if(!v) return ''; const d=new Date(v); return Number.isNaN(d.getTime())?'':d.toLocaleString(); };

export default function OutboxPage() {
  const { push } = useToast();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total:0, page:1, totalPages:1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [type, setType] = useState('');

  const load = useCallback(async (page=1, t=type) => {
    setLoading(true); setError('');
    try {
      const qs = new URLSearchParams({ page:String(page), limit:'20' });
      if (t) qs.set('type', t);
      const res = await api.get(`/api/v1/admin/outbox?${qs.toString()}`);
      setRows(res.data?.data?.messages || []);
      setMeta(res.data?.meta || { total:0, page:1, totalPages:1 });
    } catch (e) { setError(describeApiError(e)); }
    finally { setLoading(false); }
  }, [type]);
  useEffect(()=>{ load(1, type); }, [type, load]);

  const copy = async (msg) => {
    const text = `Channel: ${msg.channel}\nTo: ${msg.to || ''}\nSubject: ${msg.subject || ''}\nBody: ${msg.body || ''}`;
    try { await navigator.clipboard.writeText(text); push('Copied message'); }
    catch { push('Copy failed', 'error'); }
  };

  return <div>
    <div style={{display:'flex',gap:10,marginBottom:12,alignItems:'end',flexWrap:'wrap'}}>
      <label style={{fontSize:12,color:'#6B7280'}}>Type
        <select style={{...inputStyle,width:180}} value={type} onChange={e=>setType(e.target.value)}>
          <option value="">All</option>
          <option value="sms">SMS</option>
          <option value="email">Email</option>
        </select>
      </label>
    </div>
    <div style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,overflow:'auto'}}>
      {error ? <ErrorState message={error} onRetry={()=>load(meta.page, type)} /> : (
        <table style={{width:'100%',borderCollapse:'collapse',minWidth:900}}>
          <thead><tr>{['Type','To','Subject / Body','Created','Action'].map(h=><th key={h} style={thStyle}>{h}</th>)}</tr></thead>
          {loading ? <SkeletonRows cols={5} rows={5} /> : <tbody>
            {rows.length===0 ? <tr><td colSpan={5}><EmptyState title="No outbox messages" detail="Messages sent by mock providers will appear here." /></td></tr> : rows.map(m => (
              <tr key={m._id || m.id}>
                <td style={tdStyle}><Badge tone={m.channel==='sms'?'info':m.channel==='email'?'warning':'neutral'}>{m.channel}</Badge></td>
                <td style={tdStyle}>{m.to || ''}</td>
                <td style={tdStyle}><div style={{fontWeight:600}}>{m.subject || '(no subject)'}</div><div style={{fontSize:12,color:'#6B7280',whiteSpace:'pre-wrap',maxWidth:520}}>{m.body}</div></td>
                <td style={tdStyle}>{fmt(m.createdAt)}</td>
                <td style={tdStyle}><button style={btnSecondary} onClick={()=>copy(m)}>Copy</button></td>
              </tr>
            ))}
          </tbody>}
        </table>
      )}
    </div>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:10,fontSize:13,color:'#6B7280'}}>
      <span>Total: {meta.total}</span>
      <div style={{display:'flex',gap:8}}>
        <button style={btnSecondary} disabled={meta.page<=1} onClick={()=>load(meta.page-1, type)}>Prev</button>
        <span style={{padding:'8px 0'}}>Page {meta.page} / {meta.totalPages || 1}</span>
        <button style={btnSecondary} disabled={meta.page>=(meta.totalPages||1)} onClick={()=>load(meta.page+1, type)}>Next</button>
      </div>
    </div>
  </div>;
}