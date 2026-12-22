export function Badge({ tone='neutral', children }) {
  const tones = {
    neutral:{background:'#E5E7EB',color:'#374151'}, success:{background:'#DCFCE7',color:'#166534'},
    warning:{background:'#FEF3C7',color:'#92400E'}, danger:{background:'#FEE2E2',color:'#991B1B'},
    info:{background:'#DBEAFE',color:'#1E40AF'}, brand:{background:'#E0E7FF',color:'#1E3A8A'}
  };
  const s = tones[tone] || tones.neutral;
  return <span style={{display:'inline-flex',alignItems:'center',padding:'2px 8px',borderRadius:999,fontSize:12,fontWeight:600,...s}}>{children}</span>;
}

export function SkeletonRows({ cols=5, rows=4 }) {
  return <tbody>{Array.from({length:rows}).map((_,i)=>(<tr key={i}>{Array.from({length:cols}).map((__,j)=>(<td key={j} style={{padding:'10px 8px'}}><div style={{height:12,background:'#E5E7EB',borderRadius:6,width:j===0?'60%':'90%'}} /></td>))}</tr>))}</tbody>;
}

export function EmptyState({ title='Nothing here yet', detail }) {
  return <div style={{padding:32,textAlign:'center',color:'#6B7280'}}><div style={{fontWeight:600,color:'#374151'}}>{title}</div>{detail && <div style={{marginTop:6,fontSize:13}}>{detail}</div>}</div>;
}

export function ErrorState({ message, onRetry }) {
  return <div style={{padding:24,textAlign:'center',color:'#991B1B',background:'#FEF2F2',borderRadius:8}}>
    <div style={{fontWeight:600}}>Could not load data</div>
    <div style={{fontSize:13,marginTop:4,color:'#7F1D1D'}}>{message}</div>
    {onRetry && <button onClick={onRetry} style={btnSecondary}>Retry</button>}
  </div>;
}

export function Modal({ title, open, onClose, children, width=560 }) {
  if (!open) return null;
  return <div style={{position:'fixed',inset:0,background:'rgba(15,23,42,0.45)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:1000}} onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label={title} style={{background:'#fff',borderRadius:12,width:'min(92vw,'+width+'px)',maxHeight:'85vh',overflow:'auto',boxShadow:'0 20px 60px rgba(0,0,0,.2)'}} onClick={e=>e.stopPropagation()}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'16px 20px',borderBottom:'1px solid #E5E7EB'}}>
        <h3 style={{margin:0,fontSize:18,color:'#111827'}}>{title}</h3>
        <button onClick={onClose} aria-label="Close dialog" style={{...btnSecondary,padding:'4px 10px'}}>Close</button>
      </div>
      <div style={{padding:20}}>{children}</div>
    </div>
  </div>;
}

export function ConfirmDialog({ open, title, message, confirmLabel='Confirm', tone='danger', onConfirm, onCancel, busy }) {
  return <Modal title={title} open={open} onClose={onCancel} width={460}>
    <p style={{marginTop:0,color:'#374151'}}>{message}</p>
    <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
      <button onClick={onCancel} style={btnSecondary} disabled={busy}>Cancel</button>
      <button onClick={onConfirm} style={tone==='danger'?btnDanger:btnPrimary} disabled={busy}>{busy?'Working...':confirmLabel}</button>
    </div>
  </Modal>;
}

export function Toasts({ toasts }) {
  return <div style={{position:'fixed',top:16,right:16,display:'flex',flexDirection:'column',gap:8,zIndex:2000}}>
    {toasts.map(t => <div key={t.id} style={{padding:'10px 14px',borderRadius:10,color:'#fff',minWidth:260,boxShadow:'0 8px 24px rgba(0,0,0,.15)',background:t.tone==='error'?'#DC2626':t.tone==='warn'?'#D97706':'#16A34A'}}>
      <div>{t.message}</div>
      {t.link && <a href={t.link.href} style={{color:'#fff',fontWeight:700,textDecoration:'underline',display:'inline-block',marginTop:4}}>{t.link.label}</a>}
    </div>)}
  </div>;
}

export const btnPrimary = { background:'#1E3A8A', color:'#fff', border:'none', padding:'9px 14px', borderRadius:8, fontWeight:600, cursor:'pointer' };
export const btnSecondary = { background:'#fff', color:'#1E3A8A', border:'1px solid #CBD5E1', padding:'9px 14px', borderRadius:8, fontWeight:600, cursor:'pointer' };
export const btnDanger = { background:'#DC2626', color:'#fff', border:'none', padding:'9px 14px', borderRadius:8, fontWeight:600, cursor:'pointer' };
export const btnSuccess = { background:'#16A34A', color:'#fff', border:'none', padding:'9px 14px', borderRadius:8, fontWeight:600, cursor:'pointer' };
export const inputStyle = { padding:'9px 10px', border:'1px solid #CBD5E1', borderRadius:8, fontSize:14, width:'100%', boxSizing:'border-box' };
export const thStyle = { textAlign:'left', padding:'10px 8px', fontSize:12, color:'#6B7280', borderBottom:'1px solid #E5E7EB', textTransform:'uppercase', letterSpacing:'.04em' };
export const tdStyle = { padding:'10px 8px', borderBottom:'1px solid #F1F5F9', fontSize:14, color:'#111827', verticalAlign:'top' };