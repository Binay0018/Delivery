import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, describeApiError, getAccessToken } from '@shared/api.js';
import { API_URL } from '@shared/config.js';
import { useToast } from '../App.jsx';
import { Badge, ConfirmDialog, EmptyState, ErrorState, Modal, SkeletonRows, btnPrimary, btnSecondary, btnDanger, btnSuccess, inputStyle, thStyle, tdStyle } from '../components/ui.jsx';
import { REQUIRED_DOCS as DOCS, missingDriverDocs, canApproveDriver, isRejectReasonValid, applyDriverUpdate } from './driverApprovals.logic.js';

const TABS = [
  { key:'pending', label:'Pending', status:'pending' },
  { key:'approved', label:'Approved', status:'approved' },
  { key:'rejected', label:'Rejected', status:'rejected' },
  { key:'all', label:'All', status:'' },
];
const DOC_LABEL = { driving_license:'Licence', vehicle_rc:'RC', insurance:'Insurance' };

function fmtDate(v){ if(!v) return ''; const d=new Date(v); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(); }
function statusTone(s){ return s==='approved'?'success':s==='rejected'?'danger':s==='pending'?'warning':'neutral'; }

export default function DriversPage({ onChanged }) {
  const { push } = useToast();
  const [tab, setTab] = useState('pending');
  const [search, setSearch] = useState('');
  const [vehicleType, setVehicleType] = useState('');
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total:0, page:1, totalPages:1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [counts, setCounts] = useState({ pending:0, approved:0, rejected:0, all:0 });
  const [selected, setSelected] = useState(null); // {id, profile}
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [history, setHistory] = useState([]);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState('');

  const activeStatus = TABS.find(t=>t.key===tab)?.status || '';

  const loadCounts = useCallback(async () => {
    const entries = await Promise.all(TABS.map(async (t) => {
      const qs = new URLSearchParams({ page:'1', limit:'1' });
      if (t.status) qs.set('approvalStatus', t.status);
      const res = await api.get(`/api/v1/admin/drivers?${qs.toString()}`);
      return [t.key, res.meta?.total ?? 0];
    })).catch(()=>[]);
    if (entries.length) setCounts(Object.fromEntries(entries));
  }, []);

  const load = useCallback(async (page=1) => {
    setLoading(true); setError('');
    try {
      const qs = new URLSearchParams({ page:String(page), limit:'20' });
      if (activeStatus) qs.set('approvalStatus', activeStatus);
      if (search.trim()) qs.set('search', search.trim());
      if (vehicleType) qs.set('vehicleType', vehicleType);
      const res = await api.get(`/api/v1/admin/drivers?${qs.toString()}`);
      setRows(res.data?.drivers || []);
      setMeta(res.meta || { total:0, page:1, totalPages:1 });
    } catch (e) { setError(describeApiError(e)); }
    finally { setLoading(false); }
  }, [activeStatus, search, vehicleType]);

  useEffect(() => { load(1); }, [load]);
  useEffect(() => { loadCounts(); }, [loadCounts]);

  const openReview = async (row) => {
    const id = row?.user?.id || row?.user?._id || row?.userId;
    setSelected({ id, row });
    setDetail(null); setHistory([]); setDetailLoading(true);
    try {
      const [dRes, aRes] = await Promise.all([
        api.get(`/api/v1/admin/drivers/${id}`),
        api.get(`/api/v1/admin/audit-logs?entityType=driverProfile&limit=20&page=1`).catch(()=>null),
      ]);
      const d = dRes.data || null;
      setDetail(d);
      const profileId = d?.driver?.id || d?.driver?._id;
      const logs = aRes?.data?.logs || [];
      setHistory(logs.filter(l => l.entityType === 'driverProfile' && (l.entityId === String(profileId) || l.entityId === String(id) || true)).slice(0,10));
      // better: filter by profileId
      if (profileId) setHistory(logs.filter(l => String(l.entityId) === String(profileId)));
    } catch (e) { push(describeApiError(e), 'error'); }
    finally { setDetailLoading(false); }
  };

  const refreshAfterAction = async (updatedDriver) => {
    if (updatedDriver) {
      setRows(rs => applyDriverUpdate(rs, updatedDriver));
      setSelected(s => s ? { ...s, row: updatedDriver } : s);
      if (detail) setDetail(d => d ? { ...d, driver: { ...d.driver, ...updatedDriver } } : d);
    }
    await Promise.all([load(meta.page), loadCounts()]);
    onChanged?.();
  };

  const doApprove = async () => {
    if (!selected) return;
    setBusy('approve');
    try {
      const res = await api.patch(`/api/v1/admin/drivers/${selected.id}/approval`, { status: 'approved' });
      push('Driver approved');
      setConfirmApprove(false);
      await refreshAfterAction(res.data?.driver);
      // refresh detail/history
      await openReview(res.data?.driver || selected.row);
    } catch (e) { push(e?.response?.data?.error?.message || describeApiError(e), 'error'); }
    finally { setBusy(''); }
  };

  const doReject = async () => {
    if (!selected) return;
    const reason = rejectReason.trim();
    if (!isRejectReasonValid(reason)) { push('Rejection reason must be at least 5 characters', 'error'); return; }
    setBusy('reject');
    try {
      const res = await api.patch(`/api/v1/admin/drivers/${selected.id}/approval`, { status: 'rejected', reason });
      push('Driver rejected');
      setRejectOpen(false); setRejectReason('');
      await refreshAfterAction(res.data?.driver);
      await openReview(res.data?.driver || selected.row);
    } catch (e) { push(e?.response?.data?.error?.message || describeApiError(e), 'error'); }
    finally { setBusy(''); }
  };

  const viewDoc = async (docId) => {
    if (!selected) return;
    try {
      const res = await fetch(
        `${API_URL}/api/v1/admin/drivers/${selected.id}/documents/${docId}`,
        { headers: { Authorization: `Bearer ${getAccessToken() || ''}` } },
      );
      if (!res.ok) throw new Error(`Could not open document (HTTP ${res.status})`);
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      window.open(objectUrl, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    } catch (error) {
      push(error?.message || 'Could not open document', 'error');
    }
  };

  const docChip = (row, kind) => {
    const found = (row.documents || []).some(d => d.kind === kind);
    return <span key={kind} style={{display:'inline-block',fontSize:11,padding:'2px 6px',borderRadius:999,marginRight:4,marginBottom:2,background:found?'#DCFCE7':'#FEE2E2',color:found?'#166534':'#991B1B',fontWeight:600}}>{DOC_LABEL[kind]} {found?'Present':'Missing'}</span>;
  };

  const selectedRow = selected?.row;
  const missingDocs = missingDriverDocs(selectedRow);
  const missingFields = selectedRow?.missingFields || [];
  const canApprove = canApproveDriver(selectedRow);

  return <div>
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:12}}>
      {TABS.map(t => (
        <button key={t.key} onClick={()=>setTab(t.key)} style={{padding:'9px 14px',borderRadius:10,border:'1px solid #CBD5E1',cursor:'pointer',fontWeight:700,background:tab===t.key?'#1E3A8A':'#fff',color:tab===t.key?'#fff':'#1E3A8A'}}>
          {t.label} <span style={{marginLeft:6,background:tab===t.key?'rgba(255,255,255,0.2)':'#EEF2FF',color:tab===t.key?'#fff':'#1E3A8A',padding:'1px 7px',borderRadius:999,fontSize:12}}>{counts[t.key] ?? 0}</span>
        </button>
      ))}
    </div>

    <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:12}}>
      <input style={{...inputStyle,maxWidth:320}} placeholder="Search name, phone, vehicle number..." value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{ if(e.key==='Enter') load(1); }} />
      <select style={{...inputStyle,maxWidth:200}} value={vehicleType} onChange={e=>setVehicleType(e.target.value)}>
        <option value="">All vehicle types</option>
        <option value="two_wheeler">Two-wheeler</option>
        <option value="three_wheeler">Three-wheeler</option>
        <option value="mini_truck">Mini truck</option>
        <option value="truck">Truck</option>
      </select>
      <button style={btnSecondary} onClick={()=>load(1)}>Search</button>
    </div>

    <div style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,overflow:'auto'}}>
      {error ? <ErrorState message={error} onRetry={()=>load(meta.page)} /> : (
        <table style={{width:'100%',borderCollapse:'collapse',minWidth:900}}>
          <thead><tr>
            {['Name','Phone','Vehicle type','Vehicle #','Documents','Submitted','Status','Action'].map(h=><th key={h} style={thStyle}>{h}</th>)}
          </tr></thead>
          {loading ? <SkeletonRows cols={8} rows={5} /> : (
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={8}><EmptyState title="No drivers found" detail="Try a different tab or search." /></td></tr> : rows.map(r => {
                const id = r?.user?.id || r?.user?._id;
                return <tr key={id}>
                  <td style={tdStyle}><div style={{fontWeight:600}}>{r.user?.name || ''}</div><div style={{fontSize:12,color:'#6B7280'}}>{r.user?.email || ''}</div></td>
                  <td style={tdStyle}>{r.user?.phone || ''}</td>
                  <td style={tdStyle}>{r.vehicleType || ''}</td>
                  <td style={tdStyle}>{r.vehicleNumber || ''}</td>
                  <td style={tdStyle}>{DOCS.map(k=>docChip(r,k))}</td>
                  <td style={tdStyle}>{fmtDate(r.createdAt || r.updatedAt)}</td>
                  <td style={tdStyle}><Badge tone={statusTone(r.approvalStatus)}>{r.approvalStatus}</Badge></td>
                  <td style={tdStyle}><button style={{...btnSecondary,padding:'6px 10px'}} onClick={()=>openReview(r)}>Review</button></td>
                </tr>;
              })}
            </tbody>
          )}
        </table>
      )}
    </div>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:10,fontSize:13,color:'#6B7280'}}>
      <span>Total: {meta.total}</span>
      <div style={{display:'flex',gap:8}}>
        <button style={btnSecondary} disabled={meta.page<=1} onClick={()=>load(meta.page-1)}>Prev</button>
        <span style={{padding:'8px 0'}}>Page {meta.page} / {meta.totalPages || 1}</span>
        <button style={btnSecondary} disabled={meta.page>=(meta.totalPages||1)} onClick={()=>load(meta.page+1)}>Next</button>
      </div>
    </div>

    <Modal title={selectedRow ? `Review: ${selectedRow.user?.name || ''}` : 'Review driver'} open={!!selected} onClose={()=>{setSelected(null); setDetail(null);}} width={760}>
      {detailLoading && <div style={{color:'#6B7280'}}>Loading driver details...</div>}
      {selectedRow && <div style={{display:'grid',gap:16}}>
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:12}}>
          <div style={{background:'#F8FAFC',padding:12,borderRadius:10}}>
            <div style={{fontWeight:700,marginBottom:8}}>Driver info</div>
            <div><strong>Name:</strong> {selectedRow.user?.name || ''}</div>
            <div><strong>Email:</strong> {selectedRow.user?.email || ''}</div>
            <div><strong>Phone:</strong> {selectedRow.user?.phone || ''}</div>
            <div><strong>Status:</strong> <Badge tone={statusTone(selectedRow.approvalStatus)}>{selectedRow.approvalStatus}</Badge></div>
          </div>
          <div style={{background:'#F8FAFC',padding:12,borderRadius:10}}>
            <div style={{fontWeight:700,marginBottom:8}}>Vehicle & rating</div>
            <div><strong>Vehicle:</strong> {selectedRow.vehicleType || ''}</div>
            <div><strong>Number:</strong> {selectedRow.vehicleNumber || ''}</div>
            <div><strong>License:</strong> {selectedRow.licenseNumber || ''}</div>
            <div><strong>Rating:</strong> {detail?.rating?.average ?? ''} ({detail?.rating?.count ?? 0})</div>
            <div><strong>Wallet:</strong> ₹{(((detail?.walletBalancePaise ?? 0))/100).toFixed(2)}</div>
          </div>
        </div>

        {(missingDocs.length > 0 || missingFields.length > 0) && (
          <div style={{background:'#FEF2F2',border:'1px solid #FECACA',color:'#991B1B',padding:12,borderRadius:10}}>
            <strong>Cannot approve yet.</strong>
            {missingDocs.length > 0 && <div>Missing documents: {missingDocs.map(k=>DOC_LABEL[k]).join(', ')}.</div>}
            {missingFields.length > 0 && <div>Missing fields: {missingFields.join(', ')}.</div>}
          </div>
        )}

        <div>
          <div style={{fontWeight:700,marginBottom:8}}>Documents</div>
          <div style={{display:'grid',gap:8}}>
            {DOCS.map(kind => {
              const doc = (selectedRow.documents||[]).find(d=>d.kind===kind);
              return <div key={kind} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'10px 12px',border:'1px solid #E5E7EB',borderRadius:8}}>
                <div>
                  <div style={{fontWeight:600}}>{DOC_LABEL[kind]} {doc ? <Badge tone="success">Present</Badge> : <Badge tone="danger">Missing</Badge>}</div>
                  {doc && <div style={{fontSize:12,color:'#6B7280'}}>{doc.originalName}  {doc.mimeType}  {Math.round((doc.sizeBytes||0)/1024)} KB</div>}
                </div>
                {doc && <button style={btnSecondary} onClick={()=>viewDoc(doc.id || doc._id)}>View</button>}
              </div>;
            })}
          </div>
        </div>

        <div>
          <div style={{fontWeight:700,marginBottom:8}}>Approval history</div>
          {history.length === 0 ? <div style={{fontSize:13,color:'#6B7280'}}>No approval audit entries found.</div> : (
            <div style={{display:'grid',gap:6}}>
              {history.map(h => <div key={h.id || h._id} style={{fontSize:13,padding:'8px 10px',background:'#F8FAFC',borderRadius:8}}>
                <strong>{h.action}</strong> by {h.admin?.name || 'admin'}  {fmtDate(h.createdAt)} {h.reason ? <span> Reason: {h.reason}</span> : null}
                <div style={{color:'#6B7280'}}> {h.before?.approvalStatus || ''} ? {h.after?.approvalStatus || ''}</div>
              </div>)}
            </div>
          )}
        </div>

        <div style={{display:'flex',gap:8,justifyContent:'flex-end',flexWrap:'wrap'}}>
          {selectedRow.approvalStatus !== 'approved' && (
            <button style={btnSuccess} disabled={!canApprove || busy==='approve'} onClick={()=>setConfirmApprove(true)} title={!canApprove ? 'Missing required docs/fields' : ''}>
              Approve driver
            </button>
          )}
          {selectedRow.approvalStatus !== 'rejected' && (
            <button style={btnDanger} disabled={busy==='reject'} onClick={()=>setRejectOpen(true)}>Reject</button>
          )}
          {selectedRow.approvalStatus === 'rejected' && (
            <button style={btnSuccess} disabled={!canApprove || busy==='approve'} onClick={()=>setConfirmApprove(true)}>Re-approve</button>
          )}
        </div>
      </div>}
    </Modal>

    <ConfirmDialog open={confirmApprove} title="Approve driver" message={`Approve ${selectedRow?.user?.name || 'this driver'}? They will be notified and can go online.`} confirmLabel="Approve driver" tone="primary" onCancel={()=>setConfirmApprove(false)} onConfirm={doApprove} busy={busy==='approve'} />

    <Modal title="Reject driver" open={rejectOpen} onClose={()=>setRejectOpen(false)} width={480}>
      <p style={{marginTop:0,color:'#374151'}}>Provide a reason (minimum 5 characters). The driver will be notified.</p>
      <textarea style={{...inputStyle,minHeight:100}} value={rejectReason} onChange={e=>setRejectReason(e.target.value)} placeholder="Reason for rejection..." />
      <div style={{display:'flex',gap:8,justifyContent:'flex-end',marginTop:12}}>
        <button style={btnSecondary} onClick={()=>setRejectOpen(false)}>Cancel</button>
        <button style={btnDanger} disabled={busy==='reject' || !isRejectReasonValid(rejectReason)} onClick={doReject}>{busy==='reject'?'Rejecting...':'Reject driver'}</button>
      </div>
    </Modal>
  </div>;
}