import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, describeApiError } from '@shared/api.js';
import { useToast } from '../App.jsx';
import { Badge, EmptyState, ErrorState, Modal, SkeletonRows, btnSecondary, btnPrimary, inputStyle, thStyle, tdStyle } from '../components/ui.jsx';

const fmtDate = (v) => { if(!v) return ''; const d=new Date(v); return Number.isNaN(d.getTime())?'':d.toLocaleString(); };

export default function IssuesPage({ onChanged }) {
  const { push } = useToast();
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState('open');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [selected, setSelected] = useState(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const qs = new URLSearchParams({ page:'1', limit:'100' });
      if (status !== 'all') qs.set('status', status);
      const res = await api.get(`/api/v1/admin/issues?${qs.toString()}`);
      const items = res.data?.data?.issues || [];
      // SOS first, then newest
      items.sort((a,b) => (a.type === 'sos' ? -1 : 0) - (b.type === 'sos' ? -1 : 0) || new Date(b.createdAt) - new Date(a.createdAt));
      setRows(items);
    } catch (e) { setError(describeApiError(e)); }
    finally { setLoading(false); }
  }, [status]);

  useEffect(() => { load(); }, [load]);

  const resolve = async () => {
    const resolutionNote = note.trim();
    if (resolutionNote.length < 5) { push('Resolution note must be at least 5 characters', 'error'); return; }
    if (!selected) return;
    setBusy('resolve');
    try {
      await api.patch(`/api/v1/admin/issues/${selected._id}/resolve`, { resolutionNote });
      push('Issue resolved');
      setSelected(null); setNote('');
      await load();
      onChanged?.();
    } catch (e) { push(e?.response?.data?.error?.message || describeApiError(e), 'error'); }
    finally { setBusy(''); }
  };

  return <div>
    <div style={{display:'flex',gap:8,marginBottom:12,flexWrap:'wrap'}}>
      {['open','resolved','all'].map(s => (
        <button key={s} onClick={()=>setStatus(s)} style={{padding:'9px 14px',borderRadius:10,border:'1px solid #CBD5E1',cursor:'pointer',fontWeight:700,background:status===s?'#1E3A8A':'#fff',color:status===s?'#fff':'#1E3A8A'}}>{s[0].toUpperCase()+s.slice(1)}</button>
      ))}
    </div>

    <div style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,overflow:'auto'}}>
      {error ? <ErrorState message={error} onRetry={load} /> : (
        <table style={{width:'100%',borderCollapse:'collapse',minWidth:900}}>
          <thead><tr>{['Type','Order','Reporter','Message','Time','Status','Action'].map(h=><th key={h} style={thStyle}>{h}</th>)}</tr></thead>
          {loading ? <SkeletonRows cols={7} rows={5} /> : (
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={7}><EmptyState title="No issues" detail="No issues match this filter." /></td></tr> : rows.map(issue => {
                const sos = issue.type === 'sos';
                return <tr key={issue._id} style={{background: sos ? '#FEF2F2' : undefined}}>
                  <td style={tdStyle}><Badge tone={sos ? 'danger' : 'warning'}>{issue.type}</Badge></td>
                  <td style={tdStyle}>{issue.order ? <Link to={`/orders/${issue.order}`} style={{color:'#1E3A8A',fontWeight:600}}>{String(issue.order).slice(-8)}</Link> : ''}</td>
                  <td style={tdStyle}>{issue.reporterRole || ''}</td>
                  <td style={tdStyle}><div style={{maxWidth:420,whiteSpace:'normal'}}>{issue.message}</div></td>
                  <td style={tdStyle}>{fmtDate(issue.createdAt)}</td>
                  <td style={tdStyle}><Badge tone={issue.status==='open'?'danger':'success'}>{issue.status}</Badge></td>
                  <td style={tdStyle}>{issue.status==='open' ? <button style={btnSecondary} onClick={()=>{ setSelected(issue); setNote(''); }}>Resolve</button> : <span style={{fontSize:12,color:'#6B7280'}}>{issue.resolutionNote || 'Resolved'}</span>}</td>
                </tr>;
              })}
            </tbody>
          )}
        </table>
      )}
    </div>

    <Modal title="Resolve issue" open={!!selected} onClose={()=>setSelected(null)} width={520}>
      <p style={{marginTop:0,color:'#6B7280'}}>Add a resolution note (minimum 5 characters).</p>
      {selected && <div style={{marginBottom:10,fontSize:13,color:'#374151'}}><strong>{selected.type}</strong>: {selected.message}</div>}
      <textarea style={{...inputStyle,minHeight:100}} value={note} onChange={e=>setNote(e.target.value)} placeholder="Resolution note..." />
      <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:12}}>
        <button style={btnSecondary} onClick={()=>setSelected(null)}>Cancel</button>
        <button style={btnPrimary} disabled={busy==='resolve' || note.trim().length < 5} onClick={resolve}>{busy==='resolve'?'Resolving...':'Resolve issue'}</button>
      </div>
    </Modal>
  </div>;
}