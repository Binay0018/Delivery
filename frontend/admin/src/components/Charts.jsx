import React, { useState } from 'react';

function Empty({ label }) {
  return <div style={{height:220,display:'flex',alignItems:'center',justifyContent:'center',color:'#6B7280',fontSize:14,border:'1px dashed #D1D5DB',borderRadius:8}}>{label}</div>;
}

export function BarChart({ data = [], valueKey='count', label='value', color='#1E3A8A', valueFormat=(v)=>v }) {
  const [hover, setHover] = useState(null);
  if (!data.length) return <Empty label="No data for this range" />;
  const w = 640, h = 260, pad = { l: 44, r: 16, t: 16, b: 42 };
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  const max = Math.max(...data.map(d => Number(d[valueKey]) || 0), 1);
  const bw = iw / data.length;
  return (
    <div style={{position:'relative'}}>
      <svg viewBox={`0 0 ${w} ${h}`} style={{width:'100%',height:'auto',display:'block'}} role="img" aria-label={label}>
        <line x1={pad.l} y1={pad.t} x2={pad.l} y2={h-pad.b} stroke="#CBD5E1" />
        <line x1={pad.l} y1={h-pad.b} x2={w-pad.r} y2={h-pad.b} stroke="#CBD5E1" />
        {[0,0.25,0.5,0.75,1].map(t => {
          const y = pad.t + ih - t*ih; const v = Math.round(max*t);
          return <g key={t}>
            <line x1={pad.l} y1={y} x2={w-pad.r} y2={y} stroke="#EEF2F7" />
            <text x={pad.l-6} y={y+4} textAnchor="end" fontSize="10" fill="#6B7280">{valueFormat(v)}</text>
          </g>;
        })}
        {data.map((d, i) => {
          const val = Number(d[valueKey]) || 0;
          const bh = (val/max) * ih;
          const x = pad.l + i*bw + bw*0.15;
          const y = pad.t + ih - bh;
          const barW = bw*0.7;
          return <g key={d.date || i}
            onMouseEnter={()=>setHover({x:x+barW/2,y,d})}
            onMouseLeave={()=>setHover(null)}>
            <rect x={x} y={y} width={Math.max(1,barW)} height={Math.max(0,bh)} rx="3" fill={color} opacity={hover?.d===d?1:0.85} />
            {data.length <= 15 && <text x={x+barW/2} y={h-8} textAnchor="middle" fontSize="9" fill="#6B7280">{String(d.date||'').slice(5)}</text>}
          </g>;
        })}
        <text x={pad.l-30} y={pad.t+ih/2} transform={`rotate(-90 ${pad.l-30} ${pad.t+ih/2})`} textAnchor="middle" fontSize="10" fill="#6B7280">{label}</text>
      </svg>
      {hover && <div style={{position:'absolute',left:`${(hover.x/w)*100}%`,top:0,transform:'translate(-50%,-100%)',background:'#111827',color:'#fff',padding:'6px 8px',borderRadius:6,fontSize:12,pointerEvents:'none',whiteSpace:'nowrap'}}>
        <div>{hover.d.date}</div><div style={{fontWeight:700}}>{valueFormat(hover.d[valueKey])}</div>
      </div>}
    </div>
  );
}

export function LineChart({ data = [], valueKey='amountRupees', label='INR', color='#059669', valueFormat=(v)=>v }) {
  const [hover, setHover] = useState(null);
  if (!data.length) return <Empty label="No data for this range" />;
  const w = 640, h = 260, pad = { l: 52, r: 16, t: 16, b: 42 };
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  const max = Math.max(...data.map(d => Number(d[valueKey]) || 0), 1);
  const pts = data.map((d,i) => {
    const x = pad.l + (data.length===1 ? iw/2 : (i/(data.length-1))*iw);
    const y = pad.t + ih - ((Number(d[valueKey])||0)/max)*ih;
    return {x,y,d};
  });
  const line = pts.map((p,i)=>`${i===0?'M':'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  return (
    <div style={{position:'relative'}}>
      <svg viewBox={`0 0 ${w} ${h}`} style={{width:'100%',height:'auto',display:'block'}} role="img" aria-label={label}>
        <line x1={pad.l} y1={pad.t} x2={pad.l} y2={h-pad.b} stroke="#CBD5E1" />
        <line x1={pad.l} y1={h-pad.b} x2={w-pad.r} y2={h-pad.b} stroke="#CBD5E1" />
        {[0,0.25,0.5,0.75,1].map(t => {
          const y = pad.t + ih - t*ih; const v = max*t;
          return <g key={t}>
            <line x1={pad.l} y1={y} x2={w-pad.r} y2={y} stroke="#EEF2F7" />
            <text x={pad.l-6} y={y+4} textAnchor="end" fontSize="10" fill="#6B7280">{valueFormat(v)}</text>
          </g>;
        })}
        <path d={line} fill="none" stroke={color} strokeWidth="2.5" />
        {pts.map((p,i)=>(<g key={i} onMouseEnter={()=>setHover(p)} onMouseLeave={()=>setHover(null)}>
          <circle cx={p.x} cy={p.y} r={hover?.d===p.d?5:3.5} fill={color} />
          {data.length <= 15 && <text x={p.x} y={h-8} textAnchor="middle" fontSize="9" fill="#6B7280">{String(p.d.date||'').slice(5)}</text>}
        </g>))}
        <text x={14} y={pad.t+ih/2} transform={`rotate(-90 14 ${pad.t+ih/2})`} textAnchor="middle" fontSize="10" fill="#6B7280">{label}</text>
      </svg>
      {hover && <div style={{position:'absolute',left:`${(hover.x/w)*100}%`,top:0,transform:'translate(-50%,-100%)',background:'#111827',color:'#fff',padding:'6px 8px',borderRadius:6,fontSize:12,pointerEvents:'none',whiteSpace:'nowrap'}}>
        <div>{hover.d.date}</div><div style={{fontWeight:700}}>{valueFormat(hover.d[valueKey])}</div>
      </div>}
    </div>
  );
}