import React, { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@shared/auth.jsx';

const nav = [
  { to: '/', label: 'Dashboard', icon: '?', end: true },
  { to: '/drivers', label: 'Drivers', icon: '?', badgeKey: 'pendingDrivers' },
  { to: '/orders', label: 'Orders', icon: '?' },
  { to: '/issues', label: 'Issues', icon: '?', badgeKey: 'openIssues' },
  { to: '/live', label: 'Live map', icon: '?' },
  { to: '/payments', label: 'Payments', icon: '?' },
  { to: '/pricing', label: 'Pricing', icon: '=' },
  { to: '/outbox', label: 'Outbox', icon: '?' },
];

export function Layout({ pendingDrivers = 0, openIssues = 0 }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const title = nav.find(n => n.end ? loc.pathname === n.to : loc.pathname.startsWith(n.to))?.label || 'Admin';

  const linkStyle = (active) => ({
    display:'flex', alignItems:'center', gap:10, padding:'10px 12px', borderRadius:10, textDecoration:'none',
    color: active ? '#fff' : '#CBD5E1', background: active ? 'rgba(249,115,22,0.18)' : 'transparent',
    borderLeft: active ? '3px solid #F97316' : '3px solid transparent', fontWeight: active ? 700 : 500,
  });

  const sidebar = (
    <aside style={{width:240,background:'#1E3A8A',color:'#fff',display:'flex',flexDirection:'column',padding:'16px 12px',minHeight:'100vh',boxSizing:'border-box'}}>
      <div style={{padding:'8px 10px 20px',borderBottom:'1px solid rgba(255,255,255,0.12)',marginBottom:12}}>
        <div style={{fontSize:12,letterSpacing:'.08em',color:'#93C5FD',textTransform:'uppercase'}}>BhejoDost</div>
        <div style={{fontSize:20,fontWeight:800,color:'#fff'}}>Admin</div>
      </div>
      <nav style={{display:'flex',flexDirection:'column',gap:4,flex:1}}>
        {nav.map(item => (
          <NavLink key={item.to} to={item.to} end={item.end} onClick={()=>setOpen(false)} style={({isActive})=>linkStyle(isActive)}>
            <span style={{width:20,textAlign:'center',fontSize:14}}>{item.icon}</span>
            <span style={{flex:1}}>{item.label}</span>
            {item.badgeKey==='pendingDrivers' && pendingDrivers > 0 && (
              <span style={{minWidth:18,height:18,borderRadius:999,background:'#F97316',color:'#fff',fontSize:11,display:'inline-flex',alignItems:'center',justifyContent:'center',padding:'0 5px',fontWeight:700}}>{pendingDrivers}</span>
            )}
            {item.badgeKey==='openIssues' && openIssues > 0 && (
              <span style={{minWidth:18,height:18,borderRadius:999,background:'#DC2626',color:'#fff',fontSize:11,display:'inline-flex',alignItems:'center',justifyContent:'center',padding:'0 5px',fontWeight:700}}>{openIssues}</span>
            )}
          </NavLink>
        ))}
      </nav>
      <div style={{borderTop:'1px solid rgba(255,255,255,0.12)',paddingTop:12,marginTop:12}}>
        <div style={{padding:'0 10px',fontSize:13,color:'#BFDBFE'}}>{user?.name || 'Admin'}</div>
        <div style={{padding:'2px 10px 10px',fontSize:12,color:'#93C5FD'}}>{user?.email || ''}</div>
        <button onClick={logout} style={{width:'100%',background:'rgba(255,255,255,0.1)',color:'#fff',border:'1px solid rgba(255,255,255,0.2)',padding:'9px 12px',borderRadius:8,cursor:'pointer',fontWeight:600}}>Logout</button>
      </div>
    </aside>
  );

  return (
    <div style={{display:'flex',minHeight:'100vh',background:'#F8FAFC',fontFamily:'Inter,system-ui,-apple-system,sans-serif'}}>
      <div className="admin-sidebar-desktop" style={{display:'flex'}}>{sidebar}</div>
      {open && <div style={{position:'fixed',inset:0,zIndex:500,display:'flex'}}>
        <div style={{position:'absolute',inset:0,background:'rgba(0,0,0,0.35)'}} onClick={()=>setOpen(false)} />
        <div style={{position:'relative',zIndex:1}}>{sidebar}</div>
      </div>}
      <div style={{flex:1,minWidth:0}}>
        <header style={{height:60,background:'#fff',borderBottom:'1px solid #E5E7EB',display:'flex',alignItems:'center',padding:'0 20px',gap:12,position:'sticky',top:0,zIndex:10}}>
          <button onClick={()=>setOpen(true)} className="admin-menu-btn" style={{display:'none',background:'#fff',border:'1px solid #CBD5E1',borderRadius:8,padding:'8px 10px',cursor:'pointer'}}>?</button>
          <h1 style={{margin:0,fontSize:20,color:'#111827'}}>{title}</h1>
          <div style={{marginLeft:'auto',fontSize:13,color:'#6B7280'}}>BhejoDost Operations</div>
        </header>
        <main style={{padding:20}}><Outlet /></main>
      </div>
      <style>{`@media (max-width: 900px){ .admin-sidebar-desktop{display:none !important;} .admin-menu-btn{display:inline-flex !important;} }`}</style>
    </div>
  );
}