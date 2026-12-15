// node tests/hands-report.cjs [file|-]
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const names={leftW:'左手位移',rightW:'右手位移',leftR:'左手转动',rightR:'右手转动',leftF:'左手指弯',rightF:'右手指弯'};
const pos=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)?'('+p.join(',')+')':'—';
const pct=n=>Math.round(n*100)+'%';
const safe=s=>String(s||'').replace(/[\x00-\x1f]/g,'').slice(0,50);
const reasons={path:'偏离路径',end:'未到终点',jump:'进度突跳',lag:'落后'};

function describe(r,event) {
   const parts=[(r.ms/1000).toFixed(2)+' 秒',event];
   if (r.tally) parts.push(safe(r.tally));
   if (Number.isInteger(r.part)) parts.push('第'+(r.part+1)+'段');
   if (Number.isFinite(r.guideAlpha)) parts.push('蓝手不透明度 '+pct(r.guideAlpha));
   if (r.hintHand==='left' || r.hintHand==='right') parts.push(r.hintHand==='left'?'左手标红':'右手标红');
   if (Number.isFinite(r.head?.yaw)) parts.push('转头 '+r.head.yaw+'°  头显位移'+pos(r.head.mm));
   if (Number.isFinite(r.head?.bodyYaw)) parts.push('练习朝向 '+r.head.bodyYaw+'°');
   if (r.head?.bodyMM) parts.push('练习原点'+pos(r.head.bodyMM));
   for(const [h,label] of [['right','右腕'],['left','左腕']]){
      const wrist=r.hands?.[h];
      if(!wrist?.target && !wrist?.blue)continue;
      parts.push(label+pos(wrist.local)+' 目标'+pos(wrist.target)+' 蓝手'+pos(wrist.blue));
      if(wrist.tip)parts.push('起始坐标下的腕'+pos(wrist.fixed)+' 食指尖'+pos(wrist.fixedTip));
   }
   for(const [k,v] of Object.entries(r.axes||{})){
      if(Object.hasOwn(names,k)&&Number.isFinite(v?.travel))
         parts.push(names[k]+pct(v.travel)+(v.drives===false?' 仅纠错':v.pathRatio>1?' 偏离路径':v.endRatio>1?' 未到终点':''));
   }
   return parts.join('  ');
}

function summarize(text) {
   const sessions=new Map(), lines=[];
   let connected=false;
   for(const line of text.split('\n')){
      if(!line.startsWith('hands '))continue;
      let p;
      try {p=JSON.parse(line.slice(6));}catch{continue;}
      if(!/^\d+-\d+$/.test(p?.session)||!Number.isSafeInteger(p.seq)||!Array.isArray(p.rows))continue;
      if(p.seq===-1 && !p.rows.length)connected=true;
      if(p.seq<0)continue;
      if(!sessions.has(p.session))sessions.set(p.session,new Map());
      sessions.get(p.session).set(p.seq,p.rows);
   }
   for(const [id,packets] of sessions){
      const keys=[...packets.keys()].sort((a,b)=>a-b);
      const rows=keys.flatMap(k=>packets.get(k)).filter(r=>Number.isFinite(r?.ms));
      if(!rows.length)continue;
      let peak=0, turn, previous={}, last=-Infinity;
      for(const r of rows)if(Math.abs(r.head?.yaw)>peak){peak=Math.abs(r.head.yaw);turn=r;}
      lines.push('练习 '+id+'　'+rows.length+' 个采样　缺包 '+(keys.at(-1)+1-keys.length)+'　最大转头 '+peak+'°');
      for(const r of rows){
         const events=[];
         if(r===turn)events.push('转头最大');
         if(r.phase==='demo' && r.phase!==previous.phase)events.push('完整示范');
         if(r.phase==='follow' && r.phase!==previous.phase)events.push(r.solo?'开始独立练习':'开始跟练');
         if(r.phase==='follow' && previous.solo && !r.solo)events.push('恢复引导');
         if(r.after>r.part || r.part>r.from)events.push('换段');
         if(r.done && !previous.done)events.push('到达终点');
         if(!r.done && previous.done && r.phase==='follow' && !r.missing)events.push('离开终点');
         if(r.interpolated && !previous.interpolated)events.push('连续转腕插值');
         if(Number.isFinite(r.hold) && !Number.isFinite(previous.hold))events.push('示范中的停顿');
         if(!Number.isFinite(r.hold) && Number.isFinite(previous.hold))events.push(r.skipped?'提前移动':'停顿结束');
         if(r.waiting && !previous.waiting)events.push('等你继续 '+safe(r.title));
         if(r.blocked && (r.blocked.k!==previous.blocked?.k || r.title!==previous.title) &&
            Object.hasOwn(names,r.blocked.k) && Object.hasOwn(reasons,r.blocked.reason))
            events.push(names[r.blocked.k]+reasons[r.blocked.reason]+' '+safe(r.title));
         if(r.accepted===false && r.onPath && !r.restart && previous.accepted!==false)events.push('进度突跳');
         if(r.onPath===false && previous.onPath!==false)events.push('偏离路径');
         if(r.replay && !previous.replay)events.push('开始重播');
         if(!r.replay && previous.replay && r.phase==='follow' && !r.missing)events.push('退出重播');
         if(r.hint && (r.title!==previous.title || !previous.hint))events.push('提示 '+safe(r.title));
         if(r.phase!=='shelf' && (r.restart || (r.missing && !previous.missing) || (r.head===null && previous.head)))events.push('追踪中断');
         if(r.phase==='finish' && previous.phase!=='finish') {
            const result=r.cue==='review'?'需复习':r.cue==='success'?'已掌握':r.cue==='round'?'通过':safe(r.title);
            events.push('本轮结束 '+result+' '+safe(r.detail));
         }
         if(!events.length && (r.replay || r.hint) && r.ms-last>=500)events.push(r.replay?'重播中':'提示中');
         if(events.length){lines.push(describe(r,events.join('、')));last=r.ms;}
         previous=r;
      }
   }
   if(!lines.length)return connected?'日志已连接，尚未收到练习采样':'没有找到练习日志';
   return ['坐标单位为毫米，依次为右、上、后。手腕、目标和蓝手按当前练习坐标计算，另列固定在起始位置的坐标。进度为沿示范方向走过的比例。',...lines].join('\n');
}
module.exports={summarize};
if(require.main===module){
   const file=process.argv[2] || path.join(os.homedir(),'.local','state','vr-hands','practice.log');
   if(!process.argv[2] && !fs.existsSync(file)) console.log('尚未收到练习日志');
   else console.log(summarize(fs.readFileSync(file==='-'?0:file,'utf8')));
}
