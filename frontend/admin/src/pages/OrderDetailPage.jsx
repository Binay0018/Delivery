import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, describeApiError } from '@shared/api.js';
import { useToast } from '../App.jsx';
import { Badge, EmptyState, ErrorState, Modal, btnPrimary, btnSecondary, btnDanger, inputStyle, thStyle, tdStyle } from '../components/ui.jsx';
import { isReasonValid, validateRefundAmount } from './orderActions.logic.js';

const STATUS_TONE = { pending:'warning', assigned:'info', picked_up:'info', in_transit:'info', delivered:'success', cancelled:'danger', no_driver_found:'danger' };
const money = (paise) => `₹${((Number(paise)||0)/100).toFixed(2)}`;
const fmtDate = (v) => { if(!v) return ''; const d=new Date(v); return Number.isNaN(d.getTime())?'':d.toLocaleString(); };

function Card({ title, children }) { return <section aria-label={title} style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,padding:16}}><h3 style={{marginTop:0,marginBottom:10,color:'#111827'}}>{title}</h3>{children}</section>; }
function Row({ label, value }) { return <div style={{display:'flex',justifyContent:'space-between',gap:12,padding:'4px 0',fontSize:14}}><span style={{color:'#6B7280'}}>{label}</span><span style={{color:'#111827',textAlign:'right'}}>{value ?? ''}</span></div>; }

export default function OrderDetailPage() {
  const { id } = useParams();
  const { push } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  // dialogs
  const [assignOpen, setAssignOpen] = useState(false);
  const [drivers, setDrivers] = useState([]);
  const [driverId, setDriverId] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [otpOpen, setOtpOpen] = useState(false);
  const [otpPurpose, setOtpPurpose] = useState('pickup');
  const [otpReason, setOtpReason] = useState('');
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await api.get(`/api/v1/admin/orders/${id}`);
      setData(res.data || null);
    } catch (e) { setError(describeApiError(e)); }
    finally { setLoading(false); }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const order = data?.order;
  const payment = data?.payments?.[0] || null; // latest
  const refundablePaise = payment ? Math.max(0, (payment.amountPaise || 0) - (payment.refundedPaise || 0)) : 0;

  const openAssign = async () => {
    if (!order) return;
    setAssignOpen(true); setDriverId(''); setDrivers([]);
    try {
      const qs = new URLSearchParams({ approvalStatus:'approved', online:'true', limit:'100', page:'1', vehicleType: order.serviceType || '' });
      const res = await api.get(`/api/v1/admin/drivers?${qs.toString()}`);
      setDrivers(res.data?.drivers || []);
    } catch (e) { push(describeApiError(e), 'error'); }
  };

  const doAssign = async () => {
    if (!driverId) { push('Select a driver', 'error'); return; }
    setBusy('assign');
    try {
      await api.post(`/api/v1/admin/orders/${id}/assign`, { driverId });
      push('Driver assigned');
      setAssignOpen(false);
      await load();
    } catch (e) { push(e?.response?.data?.error?.message || describeApiError(e), 'error'); }
    finally { setBusy(''); }
  };

  const doCancel = async () => {
    const reason = cancelReason.trim();
    if (!isReasonValid(reason)) { push('Cancel reason must be at least 5 characters', 'error'); return; }
    setBusy('cancel');
    try {
      await api.patch(`/api/v1/orders/${id}/cancel`, { reason });
      push('Order cancelled');
      setCancelOpen(false); setCancelReason('');
      await load();
    } catch (e) { push(e?.response?.data?.error?.message || describeApiError(e), 'error'); }
    finally { setBusy(''); }
  };

  const doOtpOverride = async () => {
    const reason = otpReason.trim();
    if (!isReasonValid(reason)) { push('OTP override reason must be at least 5 characters', 'error'); return; }
    setBusy('otp');
    try {
      await api.post(`/api/v1/admin/orders/${id}/otp/override`, { purpose: otpPurpose, reason });
      push('OTP override applied');
      setOtpOpen(false); setOtpReason('');
      await load();
    } catch (e) { push(e?.response?.data?.error?.message || describeApiError(e), 'error'); }
    finally { setBusy(''); }
  };

  const doRefund = async () => {
    const reason = refundReason.trim();
    if (!isReasonValid(reason)) { push('Refund reason must be at least 5 characters', 'error'); return; }
    const amountCheck = validateRefundAmount(refundAmount, refundablePaise);
    if (!amountCheck.ok) { push(amountCheck.message === 'Refund cannot exceed refundable amount' ? `Refund cannot exceed refundable amount (${money(refundablePaise)})` : amountCheck.message, 'error'); return; }
    const amountPaise = amountCheck.amountPaise;
    if (!payment?._id) { push('No payment found', 'error'); return; }
    setBusy('refund');
    try {
      await api.post(`/api/v1/admin/payments/${payment._id}/refund`, { amountPaise, reason });
      push('Refund processed');
      setRefundOpen(false); setRefundReason(''); setRefundAmount('');
      await load();
    } catch (e) { push(e?.response?.data?.error?.message || describeApiError(e), 'error'); }
    finally { setBusy(''); }
  };

  if (loading) return <div style={{color:'#6B7280'}}>Loading order...</div>;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!order) return <EmptyState title="Order not found" />;

  const canAssign = ['pending','no_driver_found','assigned'].includes(order.status);
  const canCancel = !['delivered','cancelled'].includes(order.status);
  const canOtp = ['assigned','picked_up','in_transit'].includes(order.status);
  const canRefund = payment && ['paid','partially_refunded'].includes(payment.status) && refundablePaise > 0;

  return <div style={{display:'grid',gap:16}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap',alignItems:'center'}}>
      <div>
        <div style={{fontSize:13,color:'#6B7280'}}><Link to="/orders" style={{color:'#1E3A8A'}}>Orders</Link> / Detail</div>
        <h2 style={{margin:'4px 0',color:'#111827'}}>{order.orderNumber || order._id} <Badge tone={STATUS_TONE[order.status]||'neutral'}>{order.status}</Badge></h2>
        <div style={{fontSize:13,color:'#6B7280'}}>Created {fmtDate(order.createdAt)}</div>
      </div>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        {canAssign && <button style={btnSecondary} onClick={openAssign}>{order.driver ? 'Reassign driver' : 'Assign driver'}</button>}
        {canCancel && <button style={btnDanger} onClick={()=>setCancelOpen(true)}>Cancel order</button>}
        {canOtp && <button style={btnSecondary} onClick={()=>setOtpOpen(true)}>OTP override</button>}
        {canRefund && <button style={btnPrimary} onClick={()=>{ setRefundAmount((refundablePaise/100).toFixed(2)); setRefundOpen(true); }}>Refund</button>}
      </div>
    </div>

    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))',gap:16}}>
      <Card title="Customer">
        <Row label="Name" value={order.customer?.name} />
        <Row label="Email" value={order.customer?.email} />
        <Row label="Recipient" value={order.recipient?.name} />
        <Row label="Recipient phone" value={order.recipient?.phone} />
      </Card>
      <Card title="Driver">
        <Row label="Name" value={order.driver?.name || 'Unassigned'} />
        <Row label="Email" value={order.driver?.email} />
        <Row label="Vehicle type" value={order.serviceType} />
      </Card>
      <Card title="Route">
        <Row label="Pickup" value={order.pickup?.address} />
        <Row label="Drop" value={order.dropoff?.address} />
        <Row label="Distance" value={order.route?.distanceMeters != null ? `${(order.route.distanceMeters / 1000).toFixed(2)} km` : (order.pricing?.distanceKm ? `${order.pricing.distanceKm} km` : '')} />
      </Card>
      <Card title="Payment">
        <Row label="Method" value={order.payment?.method || payment?.method} />
        <Row label="Status" value={order.payment?.status || payment?.status} />
        <Row label="Amount" value={money(order.payment?.amountPaise ?? (order.pricing?.total != null ? Math.round(order.pricing.total * 100) : order.pricing?.totalPaise))} />
        <Row label="Refunded" value={money(payment?.refundedPaise ?? order.payment?.refundPaise ?? 0)} />
        <Row label="Provider" value={payment?.provider || ''} />
      </Card>
    </div>

    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(320px,1fr))',gap:16}}>
      <Card title="Fare breakdown">
        <Row label="Base fare" value={money((order.pricing?.baseFare||0)*100)} />
        <Row label="Distance" value={order.route?.distanceMeters != null ? `${(order.route.distanceMeters / 1000).toFixed(2)} km` : (order.pricing?.distanceKm ? `${order.pricing.distanceKm} km` : '')} />
        <Row label="Distance charge" value={money(Math.round((order.pricing?.distanceCharge ?? 0) * 100))} />
        <Row label="Platform fee" value={money(Math.round((order.pricing?.platformFee ?? 0) * 100))} />
        <Row label="Subtotal" value={money(order.pricing?.fareSubtotal != null ? Math.round(order.pricing.fareSubtotal * 100) : (order.pricing?.subtotalPaise ?? order.pricing?.totalPaise ?? 0))} />
        <Row label="Tax (GST)" value={money(order.pricing?.gstAmount != null ? Math.round(order.pricing.gstAmount * 100) : (order.pricing?.taxPaise ?? 0))} />
        <Row label="Total" value={money(order.pricing?.total != null ? Math.round(order.pricing.total * 100) : (order.pricing?.totalPaise ?? order.payment?.amountPaise ?? 0))} />
      </Card>
      <Card title="Timeline">
        <div style={{display:'grid',gap:10}}>
          {(order.statusHistory || []).map((h, i) => (
            <div key={i} style={{display:'flex',gap:10}}>
              <div style={{width:10,height:10,borderRadius:999,background:'#1E3A8A',marginTop:6,flex:'0 0 auto'}} />
              <div>
                <div style={{fontWeight:600,color:'#111827'}}>{h.status}</div>
                <div style={{fontSize:12,color:'#6B7280'}}>{fmtDate(h.changedAt || h.createdAt)} {h.note ? ` ${h.note}` : ''}</div>
              </div>
            </div>
          ))}
          {(!order.statusHistory || order.statusHistory.length===0) && <div style={{color:'#6B7280'}}>No history.</div>}
        </div>
      </Card>
    </div>

    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))',gap:16}}>
      <Card title="Rating">
        {data?.rating ? (
          <>
            <Row label="Stars" value={`${data.rating.stars} / 5`} />
            <Row label="Comment" value={data.rating.comment || 'No comment'} />
            <Row label="Rated at" value={fmtDate(data.rating.createdAt)} />
          </>
        ) : (
          <div style={{color:'#6B7280'}}>No rating yet.</div>
        )}
      </Card>
    </div>

    <Card title="Offers history (by attempt)">
      {Object.keys(data?.offersByAttempt || {}).length === 0 ? <div style={{color:'#6B7280'}}>No offers.</div> : (
        Object.entries(data.offersByAttempt).map(([attempt, offers]) => (
          <div key={attempt} style={{marginBottom:12}}>
            <div style={{fontWeight:700,marginBottom:6}}>Attempt {attempt}</div>
            <table style={{width:'100%',borderCollapse:'collapse'}}>
              <thead><tr>{['Driver','Status','Created','Responded'].map(h=><th key={h} style={thStyle}>{h}</th>)}</tr></thead>
              <tbody>
                {offers.map(o => <tr key={o._id}><td style={tdStyle}>{o.driver?.name || o.driver?.email || ''}</td><td style={tdStyle}><Badge tone={o.status==='accepted'?'success':o.status==='declined'?'danger':o.status==='expired'?'warning':'neutral'}>{o.status}</Badge></td><td style={tdStyle}>{fmtDate(o.createdAt)}</td><td style={tdStyle}>{fmtDate(o.respondedAt)}</td></tr>)}
              </tbody>
            </table>
          </div>
        ))
      )}
    </Card>

    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(320px,1fr))',gap:16}}>
      <Card title="Issues">
        {(data?.issues || []).length === 0 ? <div style={{color:'#6B7280'}}>No issues.</div> : (
          <div style={{display:'grid',gap:8}}>{data.issues.map(i => <div key={i._id} style={{padding:10,background:i.status==='open'?'#FEF2F2':'#F8FAFC',borderRadius:8}}><div style={{display:'flex',justifyContent:'space-between'}}><strong>{i.type}</strong><Badge tone={i.status==='open'?'danger':'success'}>{i.status}</Badge></div><div style={{fontSize:13,color:'#374151'}}>{i.message}</div><div style={{fontSize:12,color:'#6B7280'}}>{fmtDate(i.createdAt)}</div></div>)}</div>
        )}
      </Card>
      <Card title="Ledger entries">
        {(data?.ledger || []).length === 0 ? <div style={{color:'#6B7280'}}>No ledger entries.</div> : (
          <table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr>{['Type','Amount','Note'].map(h=><th key={h} style={thStyle}>{h}</th>)}</tr></thead>
          <tbody>{data.ledger.map(l => <tr key={l._id}><td style={tdStyle}>{l.type}</td><td style={tdStyle}>{money(l.amountPaise)}</td><td style={tdStyle}>{l.note || ''}</td></tr>)}</tbody></table>
        )}
      </Card>
    </div>

    <Modal title={order.driver ? 'Reassign driver' : 'Assign driver'} open={assignOpen} onClose={()=>setAssignOpen(false)} width={640}>
      <p style={{marginTop:0,color:'#6B7280'}}>Approved, online drivers matching vehicle type <strong>{order.serviceType}</strong>.</p>
      {drivers.length === 0 ? <div style={{color:'#6B7280'}}>No approved online drivers for this vehicle type.</div> : (
        <div style={{display:'grid',gap:8,maxHeight:320,overflow:'auto'}}>
          {drivers.map(d => { const did = d.user?.id || d.user?._id; return (
            <label key={did} style={{display:'flex',gap:10,alignItems:'center',padding:10,border:'1px solid #E5E7EB',borderRadius:8}}>
              <input type="radio" name="driver" checked={driverId===did} onChange={()=>setDriverId(did)} />
              <div><div style={{fontWeight:600}}>{d.user?.name}</div><div style={{fontSize:12,color:'#6B7280'}}>{d.user?.email}  {d.vehicleType}  {d.vehicleNumber}</div></div>
            </label>
          ); })}
        </div>
      )}
      <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:12}}>
        <button style={btnSecondary} onClick={()=>setAssignOpen(false)}>Cancel</button>
        <button style={btnPrimary} disabled={!driverId || busy==='assign'} onClick={doAssign}>{busy==='assign'?'Assigning...':'Assign driver'}</button>
      </div>
    </Modal>

    <Modal title="Cancel order" open={cancelOpen} onClose={()=>setCancelOpen(false)} width={520}>
      <p style={{marginTop:0,color:'#6B7280'}}>Cancellation may apply a fee depending on order/payment state (see backend fee rules). Reason is required.</p>
      <textarea style={{...inputStyle,minHeight:100}} value={cancelReason} onChange={e=>setCancelReason(e.target.value)} placeholder="Reason (min 5 chars)..." />
      <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:12}}>
        <button style={btnSecondary} onClick={()=>setCancelOpen(false)}>Back</button>
        <button style={btnDanger} disabled={busy==='cancel' || !isReasonValid(cancelReason)} onClick={doCancel}>{busy==='cancel'?'Cancelling...':'Cancel order'}</button>
      </div>
    </Modal>

    <Modal title="OTP override" open={otpOpen} onClose={()=>setOtpOpen(false)} width={520}>
      <p style={{marginTop:0,color:'#6B7280'}}>Use only when the customer cannot provide OTP. Reason is required and will be logged.</p>
      <label style={{fontSize:12,color:'#6B7280'}}>Purpose<select style={{...inputStyle}} value={otpPurpose} onChange={e=>setOtpPurpose(e.target.value)}><option value="pickup">Pickup</option><option value="delivery">Delivery</option></select></label>
      <label style={{fontSize:12,color:'#6B7280',display:'block',marginTop:10}}>Reason<textarea style={{...inputStyle,minHeight:90}} value={otpReason} onChange={e=>setOtpReason(e.target.value)} placeholder="Reason (min 5 chars)..." /></label>
      <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:12}}>
        <button style={btnSecondary} onClick={()=>setOtpOpen(false)}>Back</button>
        <button style={btnPrimary} disabled={busy==='otp' || !isReasonValid(otpReason)} onClick={doOtpOverride}>{busy==='otp'?'Applying...':'Apply override'}</button>
      </div>
    </Modal>

    <Modal title="Refund payment" open={refundOpen} onClose={()=>setRefundOpen(false)} width={520}>
      <p style={{marginTop:0,color:'#6B7280'}}>Refundable amount: <strong>{money(refundablePaise)}</strong>. Amount cannot exceed refundable balance.</p>
      <label style={{fontSize:12,color:'#6B7280'}}>Amount (INR)<input style={{...inputStyle}} value={refundAmount} onChange={e=>setRefundAmount(e.target.value)} /></label>
      <label style={{fontSize:12,color:'#6B7280',display:'block',marginTop:10}}>Reason<textarea style={{...inputStyle,minHeight:90}} value={refundReason} onChange={e=>setRefundReason(e.target.value)} placeholder="Reason (min 5 chars)..." /></label>
      <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:12}}>
        <button style={btnSecondary} onClick={()=>setRefundOpen(false)}>Back</button>
        <button style={btnDanger} disabled={busy==='refund' || !isReasonValid(refundReason)} onClick={doRefund}>{busy==='refund'?'Refunding...':'Refund'}</button>
      </div>
    </Modal>
  </div>;
}